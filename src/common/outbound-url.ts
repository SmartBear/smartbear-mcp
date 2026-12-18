/**
 * Server-side request forgery (SSRF) protection for outbound HTTP requests.
 *
 * In HTTP transport mode, client configuration such as base URLs can be
 * supplied by the caller (query string / headers), so a caller could point a
 * client at internal infrastructure, e.g. the cloud instance metadata service,
 * the Docker daemon, or other private services, and read the response back
 * through tool output or error messages.
 *
 * This module provides:
 *  - {@link assertSafeOutboundUrl}: validates a URL's scheme, credentials and
 *    destination address (literal IPs and, optionally, resolved DNS records).
 *  - {@link assertSafeBaseUrl}: stricter check for configured base URLs, which
 *    additionally rejects query strings and fragments (a trailing `?` would
 *    turn every appended API path into a query parameter).
 *  - {@link installOutboundFetchGuard}: wraps `globalThis.fetch` so every
 *    outbound request, and every redirect hop, is validated.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

export class OutboundUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OutboundUrlError";
  }
}

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);
// Same limit and redirect statuses as the Fetch standard, so the guard follows
// exactly the chains native fetch would.
const MAX_REDIRECTS = 20;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const blockedAddresses = new BlockList();
// IPv4 — "this" network, private, CGNAT, loopback, link-local (incl. cloud
// metadata 169.254.169.254), IETF protocol assignments, TEST-NETs, benchmarking,
// multicast and reserved ranges.
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockedAddresses.addSubnet(net, prefix, "ipv4");
}
// IPv6 — unspecified, loopback, NAT64, discard, documentation, unique local
// (incl. AWS IMDS fd00:ec2::254), link-local, site-local and multicast.
blockedAddresses.addAddress("::", "ipv6");
blockedAddresses.addAddress("::1", "ipv6");
for (const [net, prefix] of [
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const) {
  blockedAddresses.addSubnet(net, prefix, "ipv6");
}

const BLOCKED_HOSTNAMES = new Set(["localhost", "localhost.localdomain"]);

/**
 * Origins (scheme + host + port) the operator has explicitly configured.
 * On-premise deployments legitimately point at private networks, so these
 * exact origins skip the private-address check; the scheme and credential
 * checks still apply. Scoped to the origin, not the hostname, so trusting
 * http://10.0.0.5:8080 does not open other ports or schemes on 10.0.0.5.
 *
 *  - Exact MCP_ALLOWED_ENDPOINTS entries are trusted for every product.
 *  - A product's own environment URL (e.g. COLLABORATOR_BASE_URL) is trusted
 *    only while that product is running (see {@link runWithOutboundClientScope}),
 *    so a caller cannot use one product to reach another product's private
 *    server.
 */
const allowlistOrigins = new Set<string>();
const clientOrigins = new Map<string, Set<string>>();

/** The product (client name) on whose behalf outbound requests are made. */
const clientScope = new AsyncLocalStorage<string>();

/**
 * Run `fn` on behalf of `client`: outbound requests it makes may reach that
 * product's own operator-configured origins, but not other products'.
 */
export function runWithOutboundClientScope<T>(client: string, fn: () => T): T {
  return clientScope.run(client, fn);
}

function normalizeHostname(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, "").toLowerCase();
}

/**
 * Why `value` cannot be used as a base URL, or null if it can: it must be a
 * valid http(s) URL without credentials, a query string or a fragment (API
 * paths are appended to it, so a `?` or `#` would swallow them).
 */
export function baseUrlProblem(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "not a valid URL";
  }
  if (!ALLOWED_PROTOCOLS.has(url.protocol) || !url.hostname) {
    return `URL protocol "${url.protocol}" is not allowed; use http or https`;
  }
  if (url.username || url.password) {
    return "URLs containing credentials are not allowed";
  }
  if (url.search || url.hash || value.includes("?") || value.includes("#")) {
    return "Base URLs must not contain a query string or fragment";
  }
  return null;
}

/**
 * Trust the origin of an operator-configured URL so it may resolve to a
 * private network address: for one product when `client` is given, otherwise
 * for every product (exact MCP_ALLOWED_ENDPOINTS entries). Returns the trusted
 * origin, or null if `value` is not a valid base URL (see
 * {@link baseUrlProblem}); such values are never trusted.
 */
export function trustOutboundOrigin(
  value: string,
  client?: string,
): string | null {
  if (baseUrlProblem(value)) {
    return null;
  }
  const url = new URL(value);
  if (client === undefined) {
    allowlistOrigins.add(url.origin);
  } else {
    let origins = clientOrigins.get(client);
    if (!origins) {
      origins = new Set();
      clientOrigins.set(client, origins);
    }
    origins.add(url.origin);
  }
  return url.origin;
}

/**
 * Whether `value` is on an origin the operator trusted for `client`: an exact
 * MCP_ALLOWED_ENDPOINTS entry, or that product's own environment URL.
 */
export function isTrustedOrigin(value: string | URL, client: string): boolean {
  let origin: string;
  try {
    origin = new URL(value).origin;
  } catch {
    return false;
  }
  return (
    allowlistOrigins.has(origin) ||
    (clientOrigins.get(client)?.has(origin) ?? false)
  );
}

/**
 * Which trusted origins may skip the private-address check:
 *  - "scoped": exact allowlist entries plus the current product's own origins
 *    (any product's origins when no product scope is active)
 *  - "allowlist": exact allowlist entries only
 *  - "none": no exemption
 */
export type TrustMode = "scoped" | "allowlist" | "none";

function isTrustedForMode(origin: string, mode: TrustMode): boolean {
  if (mode === "none") {
    return false;
  }
  if (allowlistOrigins.has(origin)) {
    return true;
  }
  if (mode === "allowlist") {
    return false;
  }
  const client = clientScope.getStore();
  if (client === undefined) {
    for (const origins of clientOrigins.values()) {
      if (origins.has(origin)) {
        return true;
      }
    }
    return false;
  }
  return clientOrigins.get(client)?.has(origin) ?? false;
}

/**
 * The trust a redirect *from* `origin` passes on to its target:
 *  - from the current product's own trusted origin: "scoped"
 *  - from an exact allowlist entry only: "allowlist" (it cannot hand out the
 *    product's own trust)
 *  - from anywhere else, e.g. a public host: "none"
 */
function redirectTrustFrom(origin: string): TrustMode {
  const client = clientScope.getStore();
  const ownOrigin =
    client === undefined
      ? [...clientOrigins.values()].some((origins) => origins.has(origin))
      : (clientOrigins.get(client)?.has(origin) ?? false);
  if (ownOrigin) {
    return "scoped";
  }
  return allowlistOrigins.has(origin) ? "allowlist" : "none";
}

/**
 * Whether `value` matches an entry of the operator's MCP_ALLOWED_ENDPOINTS
 * list: an exact URL, or a regex pattern wrapped in slashes (e.g.
 * `/^https:\/\/.*\.example\.com$/`). Returns false when the list is not set.
 */
export function matchesAllowedEndpoints(
  value: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  for (const entry of env.MCP_ALLOWED_ENDPOINTS?.split(",") ?? []) {
    const trimmed = entry.trim();
    if (!trimmed) {
      continue;
    }
    if (
      trimmed.length > 1 &&
      trimmed.startsWith("/") &&
      trimmed.endsWith("/")
    ) {
      try {
        if (new RegExp(trimmed.slice(1, -1)).test(value)) {
          return true;
        }
      } catch (error) {
        console.warn(
          `Invalid regex pattern in MCP_ALLOWED_ENDPOINTS: ${trimmed}, error: ${error}`,
        );
      }
    } else if (value === trimmed) {
      return true;
    }
  }
  return false;
}

/** Remove all trusted origins (for tests). */
export function clearTrustedOutboundOrigins(): void {
  allowlistOrigins.clear();
  clientOrigins.clear();
}

/**
 * Returns true if the IP address (v4 or v6) is in a private, loopback,
 * link-local or otherwise non-public range.
 */
export function isBlockedAddress(address: string): boolean {
  const ip = address.replace(/^\[|\]$/g, "").split("%")[0]; // strip brackets / zone id
  const family = isIP(ip);
  if (family === 4) {
    return blockedAddresses.check(ip, "ipv4");
  }
  if (family === 6) {
    // IPv6 forms that embed an IPv4 address (mapped, translated, compatible;
    // e.g. ::ffff:169.254.169.254, ::ffff:0:a9fe:a9fe) — check that address.
    const embedded = extractEmbeddedIpv4(ip);
    if (embedded && blockedAddresses.check(embedded, "ipv4")) {
      return true;
    }
    return blockedAddresses.check(ip, "ipv6");
  }
  // Not an IP address — be conservative.
  return true;
}

/**
 * Expand an IPv6 address into its eight 16-bit groups, whatever its spelling
 * (compressed `::`, expanded, leading zeros, or a trailing dotted IPv4 quad).
 * Returns null if it is not a valid IPv6 address.
 */
function expandIpv6(ipv6: string): number[] | null {
  let addr = ipv6.toLowerCase();
  const dotted = addr.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dotted) {
    const octets = dotted[2].split(".").map(Number);
    if (octets.some((o) => o > 255)) {
      return null;
    }
    addr = `${dotted[1]}${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
  }
  const halves = addr.split("::");
  if (halves.length > 2) {
    return null;
  }
  const split = (part: string) => (part === "" ? [] : part.split(":"));
  const head = split(halves[0]);
  const tail = halves.length === 2 ? split(halves[1]) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) {
    return null;
  }
  const groups = [...head, ...Array(missing).fill("0"), ...tail];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) {
    return null;
  }
  return groups.map((g) => Number.parseInt(g, 16));
}

/**
 * The IPv4 address embedded in an IPv4-mapped (::ffff:0:0/96),
 * IPv4-translated (::ffff:0:0:0/96, RFC 2765) or IPv4-compatible (::/96)
 * IPv6 address, in any spelling; null for other addresses.
 */
function extractEmbeddedIpv4(ipv6: string): string | null {
  const g = expandIpv6(ipv6);
  if (!g) {
    return null;
  }
  const zero = (from: number, to: number) =>
    g.slice(from, to).every((x) => x === 0);
  const mapped = zero(0, 5) && g[5] === 0xffff;
  const translated = zero(0, 4) && g[4] === 0xffff && g[5] === 0;
  const compatible = zero(0, 6);
  if (!(mapped || translated || compatible)) {
    return null;
  }
  return `${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`;
}

function parseUrl(value: string | URL): URL {
  if (value instanceof URL) {
    return value;
  }
  try {
    return new URL(value);
  } catch {
    // Never echo the value: it may be an operator URL with credentials, and
    // this message can reach logs and unauthenticated HTTP responses.
    throw new OutboundUrlError("Invalid URL");
  }
}

export interface SafeUrlOptions {
  /** Resolve the hostname via DNS and check every resolved address. */
  resolveDns?: boolean;
  /** Which operator-trusted origins may skip the private-address check. */
  trust?: TrustMode;
}

/**
 * Validate that a URL is safe to send a server-side request to.
 * Throws {@link OutboundUrlError} if it is not.
 */
export async function assertSafeOutboundUrl(
  value: string | URL,
  options: SafeUrlOptions = {},
): Promise<URL> {
  const url = parseUrl(value);
  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    throw new OutboundUrlError(
      `URL protocol "${url.protocol}" is not allowed; use http or https`,
    );
  }
  if (url.username || url.password) {
    throw new OutboundUrlError("URLs containing credentials are not allowed");
  }
  if (isTrustedForMode(url.origin, options.trust ?? "scoped")) {
    return url;
  }
  const hostname = normalizeHostname(url.hostname);
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith(".localhost")
  ) {
    throw new OutboundUrlError(
      `Requests to ${url.hostname} are not allowed (private network address)`,
    );
  }
  if (isIP(hostname)) {
    if (isBlockedAddress(hostname)) {
      throw new OutboundUrlError(
        `Requests to ${url.hostname} are not allowed (private network address)`,
      );
    }
    return url;
  }

  if (options.resolveDns) {
    let addresses: { address: string }[];
    try {
      addresses = await lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new OutboundUrlError(`Unable to resolve host ${url.hostname}`);
    }
    if (addresses.some(({ address }) => isBlockedAddress(address))) {
      throw new OutboundUrlError(
        `Requests to ${url.hostname} are not allowed (resolves to a private network address)`,
      );
    }
  }
  return url;
}

/**
 * Validate a configured base URL. In addition to {@link assertSafeOutboundUrl},
 * rejects query strings and fragments, since API paths are appended to the base
 * URL and a trailing `?` or `#` would let the caller control the request target.
 */
export async function assertSafeBaseUrl(
  value: string,
  options: SafeUrlOptions = {},
): Promise<URL> {
  const url = parseUrl(value);
  if (url.search || url.hash || value.includes("?") || value.includes("#")) {
    throw new OutboundUrlError(
      "Base URLs must not contain a query string or fragment",
    );
  }
  return assertSafeOutboundUrl(url, options);
}

// ---------------------------------------------------------------------------
// Global fetch guard
// ---------------------------------------------------------------------------

const GUARD_MARKER = Symbol.for("smartbear-mcp.outboundFetchGuard");
const SENSITIVE_HEADERS = [
  "authorization",
  "cookie",
  "proxy-authorization",
  "x-api-key",
  "apikey",
  "api_token",
];

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/**
 * Wrap `globalThis.fetch` so every outbound request is validated with
 * {@link assertSafeOutboundUrl} (including DNS resolution), and redirects are
 * followed manually so each hop is validated too. Credentials headers are
 * dropped on cross-origin redirects.
 *
 * Note: this validates the resolved addresses immediately before the request;
 * it does not pin the connection to them. Infrastructure controls (IMDSv2 with
 * hop limit 1, egress network policies) remain necessary defence in depth.
 *
 * Idempotent: installing twice has no additional effect.
 */
export function installOutboundFetchGuard(): void {
  const current = globalThis.fetch as typeof fetch & {
    [GUARD_MARKER]?: boolean;
  };
  if (current[GUARD_MARKER]) {
    return;
  }
  const originalFetch = current;

  const guardedFetch = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    let url = requestUrl(input);
    await assertSafeOutboundUrl(url, { resolveDns: true });

    const callerRedirect =
      init?.redirect ??
      (input instanceof Request ? input.redirect : undefined) ??
      "follow";
    if (callerRedirect !== "follow") {
      return originalFetch(input, init);
    }

    let response = await originalFetch(input, { ...init, redirect: "manual" });
    let method = (
      init?.method ?? (input instanceof Request ? input.method : "GET")
    ).toUpperCase();
    let headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    let body = init?.body;

    for (let hops = 0; ; hops++) {
      const location = response.headers.get("location");
      if (!REDIRECT_STATUSES.has(response.status) || !location) {
        return response;
      }
      // Release the redirect response before rejecting it, so blocked
      // redirects and loops do not hold bodies or connections open.
      const discard = () => response.body?.cancel().catch(() => {});
      let next: URL;
      try {
        if (hops >= MAX_REDIRECTS) {
          throw new OutboundUrlError(
            `Too many redirects (more than ${MAX_REDIRECTS})`,
          );
        }
        next = new URL(location, url);
        // Trust is decided per hop by the URL issuing this redirect, so a
        // public host anywhere in the chain cannot redirect into a trusted
        // private origin.
        await assertSafeOutboundUrl(next, {
          resolveDns: true,
          trust: redirectTrustFrom(new URL(url).origin),
        });
      } catch (error) {
        await discard();
        throw error;
      }

      const crossOrigin = new URL(url).origin !== next.origin;
      if (crossOrigin) {
        for (const name of SENSITIVE_HEADERS) headers.delete(name);
      }
      if (
        response.status === 303 ||
        ((response.status === 301 || response.status === 302) &&
          method === "POST")
      ) {
        method = method === "HEAD" ? "HEAD" : "GET";
        body = undefined;
        headers.delete("content-type");
        headers.delete("content-length");
      } else if (
        body instanceof ReadableStream ||
        (body === undefined &&
          input instanceof Request &&
          method !== "GET" &&
          method !== "HEAD")
      ) {
        // Cannot replay a streamed / Request body; return the redirect as-is.
        return response;
      }
      // 307/308 keep the method and body. Request bodies can carry
      // credentials (e.g. Collaborator's login ticket), so never resend one
      // to another origin.
      if (crossOrigin && body !== undefined && body !== null) {
        await discard();
        throw new OutboundUrlError(
          "Cross-origin redirects that would resend the request body are not allowed",
        );
      }

      await discard();
      url = next.href;
      headers = new Headers(headers);
      response = await originalFetch(url, {
        ...init,
        method,
        headers,
        body,
        redirect: "manual",
      });
    }
  };

  Object.defineProperty(guardedFetch, GUARD_MARKER, { value: true });
  globalThis.fetch = guardedFetch as typeof fetch;
}

/**
 * Whether outbound URL protection is active (the fetch guard is installed).
 */
export function isOutboundGuardEnabled(): boolean {
  const current = globalThis.fetch as typeof fetch & {
    [GUARD_MARKER]?: boolean;
  };
  return Boolean(current[GUARD_MARKER]);
}
