import { ZodString, type ZodType, ZodURL } from "zod";
import { getEnvVarName } from "./config-names";
import {
  assertSafeBaseUrl,
  baseUrlProblem,
  isOutboundGuardEnabled,
  isTrustedOrigin,
  OutboundUrlError,
  runWithOutboundClientScope,
  trustOutboundOrigin,
} from "./outbound-url";
import type { SmartBearMcpServer } from "./server";
import type { Client } from "./types";
import { fullyUnwrapZodType, isOptionalType } from "./zod-utils";

/**
 * Create a fresh client instance for each configuration/session so that
 * per-session state (base-path URLs, auth tokens) stored on the instance
 * cannot leak between concurrent sessions.
 *
 * Lookup order:
 *  1. client.clone()  — explicit opt-in for clients with constructor args
 *  2. new ctor()      — zero-arg constructor (covers all current class clients)
 *  3. entry itself    — plain-object mocks used in tests
 */
function cloneClient(entry: Client): Client {
  const withClone = entry as unknown as { clone?: () => Client };
  if (typeof withClone.clone === "function") {
    return withClone.clone();
  }
  const ctor = (entry as unknown as { constructor?: new () => Client })
    .constructor;
  if (ctor && (ctor as any) !== Object && typeof ctor === "function") {
    return new ctor();
  }
  return entry;
}

/**
 * Whether a config option holds a URL. Covers both `z.url()` and the
 * `z.string().url()` form, which in zod v4 is a ZodString with format "url"
 * rather than a ZodURL instance.
 */
export function isUrlConfigType(zodType: ZodType): boolean {
  const unwrapped = fullyUnwrapZodType(zodType);
  return (
    unwrapped instanceof ZodURL ||
    (unwrapped instanceof ZodString && unwrapped.format === "url")
  );
}

/**
 * Central registry for all MCP clients
 * Add new clients here to make them automatically available
 */
class ClientRegistry {
  private entries: Client[] = [];
  private enabledClients: Set<string>;

  /**
   * Configure which clients should be enabled based on MCP_CLIENTS env var and MCP_TOOLSETS (to enable any referenced clients)
   * If not set or empty, all clients are enabled
   * If set, should be comma-separated list of client names (case-insensitive)
   */
  constructor() {
    let enabledClientsStr = "";
    if (process.env.MCP_CLIENTS) {
      enabledClientsStr = process.env.MCP_CLIENTS.trim();
    }
    enabledClientsStr += ",";
    if (process.env.MCP_TOOLSETS) {
      enabledClientsStr += process.env.MCP_TOOLSETS.trim();
    }

    // Parse comma-separated list and normalize to lowercase for comparison
    this.enabledClients = new Set(
      enabledClientsStr
        .trim()
        .split(",")
        .map((name) => {
          if (name.includes(":")) {
            return name.split(":")[0].trim().toLowerCase();
          }
          return name.trim().toLowerCase();
        })
        .filter((name) => name.length > 0),
    );
  }

  /**
   * Check if a client is enabled based on client filtering configuration
   */
  isClientEnabled(name: string): boolean {
    if (this.enabledClients.size === 0) {
      return true; // All clients enabled
    }
    return this.enabledClients.has(name.toLowerCase());
  }

  /**
   * Validate if a config option is an Allowed Endpoint URL
   * Supports both exact matches and regex patterns
   * Patterns starting with / and ending with / are treated as regex
   * @param zodType The Zod type definition for the config option
   * @param value The actual config value to validate
   */
  private validateAllowedEndpoint(zodType: ZodType, value: string): void {
    if (isUrlConfigType(zodType)) {
      const allowedEndpoints = process.env.MCP_ALLOWED_ENDPOINTS?.split(",");
      if (allowedEndpoints) {
        for (const endpoint of allowedEndpoints) {
          const trimmedEndpoint = endpoint.trim();

          // Check if this is a regex pattern (wrapped in /)
          if (
            trimmedEndpoint.startsWith("/") &&
            trimmedEndpoint.endsWith("/")
          ) {
            try {
              const pattern = trimmedEndpoint.slice(1, -1); // Remove leading/trailing /
              const regex = new RegExp(pattern);
              if (regex.test(value)) {
                return;
              }
            } catch (error) {
              console.warn(
                `Invalid regex pattern in MCP_ALLOWED_ENDPOINTS: ${trimmedEndpoint}, error: ${error}`,
              );
            }
          } else {
            // Exact match
            if (value === trimmedEndpoint) {
              return;
            }
          }
        }
        throw new OutboundUrlError(`URL ${value} is not allowed`);
      }
    }
  }

  /**
   * Trust the hosts of URLs configured by the operator, so on-premise
   * deployments can reach servers on private networks while URLs supplied by
   * callers (query string / headers) remain subject to SSRF protection.
   *
   * Trusted sources:
   *  - URL config options set via environment variables (e.g. COLLABORATOR_BASE_URL)
   *    and extra base-URL variables a client declares in `operatorUrlEnvVars`
   *    (e.g. ZEPHYR_CUSTOM_BASE_URL): trusted for that product only
   *  - exact (non-regex) entries in MCP_ALLOWED_ENDPOINTS: trusted for every
   *    product
   *
   * Trust is scoped to each URL's exact origin (scheme, host and port).
   * Regex entries are not trusted: they cannot be reduced to an origin, and an
   * unanchored pattern could match an attacker-chosen URL.
   *
   * @returns The origins now trusted
   */
  trustOperatorConfiguredEndpoints(
    env: NodeJS.ProcessEnv = process.env,
  ): string[] {
    const trusted = new Set<string>();
    // Only valid base URLs are trusted; others are reported by variable name
    // (not value, which may contain credentials) and stay untrusted.
    const trust = (url: string, source: string, client?: string) => {
      const problem = baseUrlProblem(url);
      if (problem) {
        console.warn(
          `[MCP] Ignoring ${source} for private-network access: ${problem}`,
        );
        return;
      }
      const origin = trustOutboundOrigin(url, client);
      if (origin) {
        trusted.add(origin);
      }
    };
    for (const entry of this.getAll()) {
      // A product's own URLs are trusted only for that product.
      for (const [configKey, zodType] of Object.entries(entry.config.shape)) {
        const envVar = getEnvVarName(entry.configPrefix, configKey);
        const value = env[envVar];
        if (value && isUrlConfigType(zodType as ZodType)) {
          trust(value, envVar, entry.name);
        }
      }
      for (const envVar of entry.operatorUrlEnvVars ?? []) {
        const value = env[envVar];
        if (value) {
          trust(value, envVar, entry.name);
        }
      }
    }
    // Exact allowlist entries are trusted for every product.
    for (const endpoint of env.MCP_ALLOWED_ENDPOINTS?.split(",") ?? []) {
      const trimmed = endpoint.trim();
      if (trimmed && !(trimmed.startsWith("/") && trimmed.endsWith("/"))) {
        trust(trimmed, "an MCP_ALLOWED_ENDPOINTS entry");
      }
    }
    return [...trusted];
  }

  /**
   * Whether a URL config value was approved by the operator rather than chosen
   * by the caller: it is the operator's own value, or it is on an origin the
   * operator configured for this product (its own env var or an exact
   * MCP_ALLOWED_ENDPOINTS entry, registered by trustOperatorConfiguredEndpoints).
   * Another product's env URL does not count. Regex allowlist
   * entries do not count: a broad pattern would let a caller pick any matching
   * host and receive the operator's credentials.
   */
  private isOperatorApprovedUrl(
    value: string,
    envValue: string | undefined,
    clientName: string,
  ): boolean {
    return value === envValue || isTrustedOrigin(value, clientName);
  }

  /**
   * Register a client class
   * @param name Display name for the client (for logging)
   */
  register(client: Client): void {
    this.entries.push(client);
  }

  /**
   * Get all registered clients (filtered by MCP_CLIENTS if configured)
   */
  getAll(): Client[] {
    return this.entries.filter((entry) => this.isClientEnabled(entry.name));
  }

  /**
   * Configures all enabled clients on the given MCP server
   * @param server The MCP server on which the client is registered
   * @param getConfigValue A function that obtains a configuration value for the given client and requirement name
   * @param onRejected When given, a client whose configuration breaks the
   *   outbound URL policy (an {@link OutboundUrlError}: a blocked or
   *   non-allowlisted URL, a DNS failure, or a credential conflict) is skipped
   *   and reported here, and the other clients are still configured. Without
   *   it, the error is thrown.
   * @returns The number of clients successfully configured
   */
  async configure(
    server: SmartBearMcpServer,
    getConfigValue: (client: Client, key: string) => string | null,
    ignoreMissingRequiredConfigs = false,
    onRejected?: (client: Client, error: OutboundUrlError) => void,
  ): Promise<number> {
    let configuredCount = 0;
    entryLoop: for (const entry of this.getAll()) {
      const client = cloneClient(entry);
      let configured = false;
      try {
        const config: Record<string, string> = {};
        const guarded = isOutboundGuardEnabled();
        const callerUrlKeys: string[] = [];
        let usesOperatorValues = false;
        for (const configKey of Object.keys(client.config.shape)) {
          const value = getConfigValue(client, configKey);
          if (value !== null) {
            const zodType = client.config.shape[configKey];
            const envValue =
              process.env[getEnvVarName(client.configPrefix, configKey)];
            // MCP_ALLOWED_ENDPOINTS restricts URLs supplied by callers; the
            // operator's own environment value is not checked against it.
            if (value !== envValue) {
              this.validateAllowedEndpoint(zodType, value);
            }
            if (guarded) {
              if (isUrlConfigType(zodType)) {
                const approved = this.isOperatorApprovedUrl(
                  value,
                  envValue,
                  client.name,
                );
                if (!approved) {
                  callerUrlKeys.push(configKey);
                }
                // reject URLs targeting private/internal networks (SSRF
                // protection); only operator-approved URLs may be private
                await runWithOutboundClientScope(client.name, () =>
                  assertSafeBaseUrl(value, {
                    resolveDns: true,
                    trust: approved ? "scoped" : "none",
                  }),
                );
              } else if (envValue && value === envValue) {
                usesOperatorValues = true;
              }
            }
            config[configKey] = value;
          } else if (
            !ignoreMissingRequiredConfigs &&
            !isOptionalType(client.config.shape[configKey])
          ) {
            continue entryLoop; // Skip configuring this client - missing required config
          }
        }
        // A caller-chosen URL combined with the operator's own configuration
        // (e.g. BUGSNAG_AUTH_TOKEN from the environment) would send the
        // operator's credentials to the caller's host.
        if (callerUrlKeys.length > 0 && usesOperatorValues) {
          throw new OutboundUrlError(
            `${callerUrlKeys.join(", ")} cannot be overridden by the request while the server uses its own configured credentials. Add the URL to MCP_ALLOWED_ENDPOINTS as an exact entry to allow it.`,
          );
        }
        // Configuration runs on behalf of this product, so it may reach only
        // its own private origins.
        configured = await runWithOutboundClientScope(client.name, async () => {
          await client.configure(server, config);
          return client.isConfigured();
        });
      } catch (error) {
        if (onRejected && error instanceof OutboundUrlError) {
          console.warn(
            `[MCP] Skipping ${client.name} for this session: ${error.message}`,
          );
          onRejected(client, error);
          continue;
        }
        throw error;
      }
      // Registration is outside the skip path: addClient adds the client and
      // its tools as it goes, so a failure part-way must fail the session
      // rather than leave a half-registered client behind. It still runs in
      // the product's scope (registerTools can make requests, e.g. PactFlow's
      // entitlement check).
      if (configured) {
        await runWithOutboundClientScope(client.name, () =>
          server.addClient(client),
        );
        configuredCount++;
      }
    }
    return configuredCount;
  }

  /**
   * Clear all registrations (useful for testing)
   */
  clear(): void {
    this.entries = [];
  }
}

// Create and export the singleton registry
export const clientRegistry = new ClientRegistry();
