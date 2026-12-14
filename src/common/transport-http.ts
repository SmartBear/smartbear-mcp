import { AsyncLocalStorage } from "node:async_hooks";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { createServer } from "node:http";
import querystring from "node:querystring";
import {
  NodeStreamableHTTPServerTransport,
  toNodeHandler,
  toWebRequest,
} from "@modelcontextprotocol/node";
import {
  createMcpHandler,
  isInitializeRequest,
  isLegacyRequest,
} from "@modelcontextprotocol/server";
import { SSEServerTransport } from "@modelcontextprotocol/server-legacy/sse";
import {
  createAnalyticsSession,
  flushAnalytics,
  initAnalytics,
  isToolsListRequest,
  type SessionTransport,
  trackToolsListed,
} from "./analytics";
import { clientRegistry } from "./client-registry";
import { getHeaderName } from "./config-names";
import { MCP_SERVER_VERSION } from "./info";
import { extractModernClientMeta, handleInitializeMessage } from "./initialize";
import { installOutboundFetchGuard } from "./outbound-url";
import {
  type ModernClientMeta,
  type ProtocolEra,
  setModernRequestClient,
  setRequestMcpClient,
  withRequestContext,
  withRequestHeaders,
} from "./request-context";
import { SmartBearMcpServer } from "./server";
import { isDraining, registerShutdownHandler } from "./shutdown";
import { attachSkills } from "./skills";
import { getEnvVarName } from "./transport-stdio";
import { getTypeDescription, isOptionalType } from "./zod-utils";

export { getHeaderName };

type SessionEntry = {
  server: SmartBearMcpServer;
  transport: NodeStreamableHTTPServerTransport | SSEServerTransport;
  /** Epoch ms of the last request seen on this session; drives idle reaping. */
  lastActivity?: number;
  /**
   * HTTP exchanges currently open on this session (in-flight requests, SSE
   * streams). A session with an open exchange is live, however long it has
   * been since the last request began, so it is never reaped.
   */
  inFlight?: number;
  /**
   * Identity the opening credential resolved to. Unset when no client resolves
   * a per-request credential, in which case there is nothing to bind.
   */
  identity?: string;
};

/**
 * Mark an HTTP exchange on `entry` as open until `res` closes, and restart the
 * idle clock when it ends. Keeps a long tool call or an open server-push
 * stream from being mistaken for an abandoned session.
 */
function trackExchange(entry: SessionEntry, res: ServerResponse): void {
  entry.inFlight = (entry.inFlight ?? 0) + 1;
  entry.lastActivity = Date.now();
  res.once("close", () => {
    entry.inFlight = Math.max(0, (entry.inFlight ?? 1) - 1);
    entry.lastActivity = Date.now();
  });
}

/** Default idle lifetime of a session before it is reaped: 4 hours. */
const DEFAULT_SESSION_IDLE_TIMEOUT_MS = 4 * 60 * 60 * 1000;

/**
 * Idle lifetime for HTTP sessions (SESSION_IDLE_TIMEOUT_MS, default 4 h,
 * 0 disables). Clients routinely vanish without sending DELETE / closing the
 * SSE stream, and each leftover session pins a full server instance with its
 * clients and registered tools, so sessions must be reaped when idle.
 */
export function getSessionIdleTimeoutMs(): number {
  // Trim first: Number("  ") is 0, which would silently disable the reaper.
  const raw = process.env.SESSION_IDLE_TIMEOUT_MS?.trim();
  if (!raw) return DEFAULT_SESSION_IDLE_TIMEOUT_MS;
  // Number(), not parseInt: "4h" must be rejected, not read as 4 ms.
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0
    ? parsed
    : DEFAULT_SESSION_IDLE_TIMEOUT_MS;
}

/**
 * Close every session idle for longer than `idleMs`. Each is removed from the
 * map before its transport is closed, then per-client cleanup runs.
 * @returns the number of sessions reaped
 */
export async function reapIdleSessions(
  transports: Map<string, SessionEntry>,
  idleMs: number,
  now: number = Date.now(),
): Promise<number> {
  const idle = [...transports.entries()].filter(
    ([, entry]) =>
      (entry.inFlight ?? 0) === 0 && now - (entry.lastActivity ?? now) > idleMs,
  );
  await Promise.all(
    idle.map(async ([sessionId, entry]) => {
      // Re-check: a request may have arrived while earlier closes were awaited.
      if ((entry.inFlight ?? 0) > 0) return;
      // Unregister first: new requests then get a clean 404 (client
      // re-initializes) instead of hitting a closing transport, and an
      // overlapping reaper run cannot pick the same session. Since the entry is
      // already gone, onclose skips its cleanup, so it is done here.
      if (!transports.delete(sessionId)) return;
      console.log(`[MCP] Reaping idle session: ${redactSessionId(sessionId)}`);
      try {
        await entry.transport.close();
      } catch (err) {
        console.error("[MCP] Error closing idle session:", err);
      }
      endSessionAnalytics(entry.server);
      // Await so a failed per-client cleanup (e.g. a Reflect disconnect) is
      // logged here instead of becoming an unhandled rejection.
      try {
        await entry.server.cleanupSession(sessionId);
      } catch (err) {
        console.error("[MCP] Error cleaning up idle session:", err);
      }
    }),
  );
  return idle.length;
}

const IDENTITY_KEY = randomBytes(32);

/**
 * Opaque identity the current request's credentials resolve to, or null when
 * none of the clients find a credential. Must run inside the request context.
 *
 * Bound to the exact token rather than to unverified JWT claims, which anyone
 * can forge. A refreshed OAuth token therefore no longer matches its session;
 * the mismatch is answered as an unknown session, so the client re-initializes.
 */
export function resolveCredentialIdentity(
  server: SmartBearMcpServer,
): string | null {
  const parts: string[] = [];
  for (const client of server.getClients()) {
    const token = client.getAuthToken?.();
    if (token) {
      // Clients differ on whether getAuthToken() keeps the `Bearer ` prefix.
      parts.push(
        `${client.capabilityPrefix}:${token.replace(/^Bearer\s+/i, "")}`,
      );
    }
  }
  if (parts.length === 0) {
    return null;
  }
  return createHmac("sha256", IDENTITY_KEY)
    .update(parts.join("\0"))
    .digest("hex");
}

function requestIdentity(
  req: IncomingMessage,
  server: SmartBearMcpServer,
): string | null {
  return withRequestContext(req, () => resolveCredentialIdentity(server));
}

/** Streamable HTTP's unknown-session response, which tells clients to re-initialize. */
function writeSessionNotFound(res: ServerResponse): void {
  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      jsonrpc: "2.0",
      error: {
        code: -32001,
        message: "Session not found",
      },
      id: null,
    }),
  );
}

/**
 * Require every request on an established session to carry a credential that
 * resolves to the identity that opened it. The session id only correlates
 * requests. Writes the response and returns false on failure.
 *
 * No credential gets a 401 with the OAuth challenge. A credential for another
 * identity gets the same 404 as an unknown session: the client re-initializes
 * on its own (e.g. after an OAuth token refresh), and a caller holding someone
 * else's session id learns nothing about whether it exists. The session itself
 * is left alone so a mismatched request cannot tear down the owner's session.
 */
export function authorizeSessionRequest(
  req: IncomingMessage,
  res: ServerResponse,
  entry: SessionEntry,
  notFound: (res: ServerResponse) => void = writeSessionNotFound,
): boolean {
  if (!entry.identity) {
    return true;
  }
  const current = requestIdentity(req, entry.server);
  if (current === entry.identity) {
    return true;
  }
  // Drain so keep-alive sockets aren't left half-read.
  req.resume();
  if (current === null) {
    res.writeHead(401, unauthorizedHeaders(req.headers, req.headers.host));
    res.end("Unauthorized: credentials are required on every request");
  } else {
    notFound(res);
  }
  return false;
}

/**
 * Common cache-control headers for probe endpoints.
 */
const PROBE_HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
} as const;

/**
 * Liveness probe handler. Returns 200 unconditionally as long as the HTTP
 * server is responsive.
 */
export function handleHealthRequest(res: ServerResponse): void {
  res.writeHead(200, PROBE_HEADERS);
  res.end(
    JSON.stringify({
      status: "ok",
      timestamp: new Date().toISOString(),
      version: MCP_SERVER_VERSION,
      // No regional deployments exist yet; hardcoded until that lands.
      region: null,
    }),
  );
}

/**
 * Readiness probe handler. Returns 200 normally, 503 once the process has
 * received SIGTERM and started draining.
 */
export function handleReadyRequest(
  res: ServerResponse,
  draining: () => boolean = isDraining,
): void {
  if (draining()) {
    res.writeHead(503, PROBE_HEADERS);
    res.end(
      JSON.stringify({
        status: "draining",
        timestamp: new Date().toISOString(),
      }),
    );
    return;
  }
  res.writeHead(200, PROBE_HEADERS);
  res.end(
    JSON.stringify({ status: "ready", timestamp: new Date().toISOString() }),
  );
}

/**
 * Lower-cased request headers, as exposed by both Node's `IncomingMessage`
 * and the web `Headers` API. Lets the base-URL helpers serve both HTTP eras.
 */
type HeaderRecord = Record<string, string | string[] | undefined>;

/**
 * Resolve the request scheme, normalised to http or https.
 * Proxy chains send a comma-separated list, where the first entry faces the client.
 */
function getForwardedProtocol(headers: HeaderRecord): string {
  const forwarded = (headers["x-forwarded-proto"] as string) || "";
  const protocol = forwarded.split(",")[0]?.trim().toLowerCase();
  return protocol === "https" ? "https" : "http";
}

/**
 * Construct the server's public base URL from request headers, respecting
 * proxy headers. This is critical for cloud deployments where SSL termination
 * happens at the load balancer.
 *
 * Resolution order:
 * 1. BASE_URL env var - always preferred, and the only source not derived from
 *    client input. Set this on any deployment that terminates TLS elsewhere.
 * 2. x-forwarded-host - only when TRUST_PROXY is enabled. Without a proxy in front
 *    to overwrite it, any client can forge this header.
 * 3. Host header.
 */
export function getBaseUrlFromHeaders(headers: HeaderRecord): string {
  const baseUrlOverride = process.env.BASE_URL;
  if (baseUrlOverride) {
    return baseUrlOverride;
  }
  const protocol = getForwardedProtocol(headers);
  const hostHeader = headers.host as string | undefined;
  const host =
    process.env.TRUST_PROXY === "true"
      ? (headers["x-forwarded-host"] as string) || hostHeader
      : hostHeader;
  return `${protocol}://${host}`;
}

/**
 * {@link getBaseUrlFromHeaders} for a Node `IncomingMessage`.
 */
export function getBaseUrl(req: IncomingMessage): string {
  return getBaseUrlFromHeaders(req.headers);
}

/**
 * True when the request carries a Bearer JWT whose `exp` claim has passed.
 * The signature is not verified here; the upstream API does that.
 */
export function hasExpiredBearerJwt(
  req: IncomingMessage,
  now: number = Date.now(),
): boolean {
  const header = req.headers.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  // The auth scheme is case-insensitive (RFC 9110 §11.1).
  const token = value?.match(/^Bearer\s+(\S+)/i)?.[1];
  if (!token) return false;

  const parts = token.split(".");
  if (parts.length !== 3) return false;

  try {
    const { exp } = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8"),
    );
    return typeof exp === "number" && exp * 1000 <= now;
  } catch {
    return false;
  }
}

/**
 * Responds 401 with an RFC 6750 challenge if the Bearer token has expired.
 * Without this, the expired token only fails inside the tool call, which reaches
 * the client as a tool error in an HTTP 200, so OAuth clients never refresh.
 * @returns true if a 401 response was sent
 */
export function rejectExpiredBearerToken(
  req: IncomingMessage,
  res: ServerResponse,
): boolean {
  if (!hasExpiredBearerJwt(req)) return false;

  req.resume();
  res.writeHead(401, {
    "Content-Type": "application/json",
    "WWW-Authenticate": `Bearer error="invalid_token", error_description="The access token expired", resource_metadata="${getBaseUrl(req)}/.well-known/oauth-protected-resource"`,
  });
  res.end(
    JSON.stringify({
      error: "invalid_token",
      error_description: "The access token expired",
    }),
  );
  return true;
}

/**
 * Run server in HTTP mode with Streamable HTTP transport
 * Supports both SSE (legacy) and StreamableHTTP transports for backwards compatibility
 */
export async function runHttpMode() {
  const PORT = process.env.PORT ? Number.parseInt(process.env.PORT, 10) : 3000;
  const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(",") || [
    "http://localhost:3000",
  ];

  // SSRF protection: in HTTP mode, client base URLs can be supplied by the
  // caller (headers / query string), so block outbound requests to private,
  // loopback, link-local (e.g. cloud metadata) and other internal addresses.
  installOutboundFetchGuard();
  // On-premise deployments: hosts the operator configured (env vars or exact
  // MCP_ALLOWED_ENDPOINTS entries) may be on private networks.
  const trustedOrigins = clientRegistry.trustOperatorConfiguredEndpoints();
  if (trustedOrigins.length > 0) {
    console.log(
      `[MCP HTTP Server] Private-network access allowed for operator-configured origins: ${trustedOrigins.join(", ")}`,
    );
  }

  // Store transports by session ID
  const transports = new Map<string, SessionEntry>();

  // Usage analytics (Amplitude). Silent no-op without an API key. Registered
  // before the transport handler so that, with LIFO drain ordering, the final
  // flush runs after every session has emitted its `Session Ended` event.
  if (initAnalytics()) {
    console.log("[MCP HTTP Server] Usage analytics enabled");
    registerShutdownHandler("analytics", flushAnalytics);
  }

  // Modern (2026-07-28) leg. Created once for the process; the per-request
  // server is injected via modernServerStorage. 2025-era traffic never reaches
  // it — see handleMcpEndpoint.
  const modernHandler = createModernHandler();
  const modernNodeHandler = toNodeHandler(modernHandler, {
    onerror: (error) => {
      console.error("[MCP][modern] Node adapter error:", error);
    },
  });

  // Get dynamic list of allowed headers from registered clients
  const allowedAuthHeaders = getHttpHeaders();
  const allowedHeaders = [
    "Content-Type",
    "Authorization",
    "MCP-Session-Id", // Required for StreamableHTTP
    "x-custom-auth-headers", // used by mcp-inspector
    "mcp-protocol-version",
    // Modern (2026-07-28) per-request routing headers. Browser-based modern
    // clients are blocked by CORS preflight without these.
    "mcp-method",
    "mcp-name",
    "Smartbear-Toolsets",
    ...allowedAuthHeaders,
  ].join(", ");

  const httpServer = createServer(
    async (req: IncomingMessage, res: ServerResponse) => {
      // Enable CORS
      const origin = req.headers.origin || "";
      if (allowedOrigins.includes(origin)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
      }
      res.setHeader(
        "Access-Control-Allow-Methods",
        "GET, POST, DELETE, OPTIONS",
      );
      res.setHeader("Access-Control-Allow-Headers", allowedHeaders);
      res.setHeader("Access-Control-Expose-Headers", "MCP-Session-Id");

      if (req.method === "OPTIONS") {
        res.writeHead(200);
        res.end();
        return;
      }

      // Determine the public URL of this server
      const baseUrl = getBaseUrl(req);
      const url = new URL(req.url || "/", baseUrl);

      // LIVENESS PROBE — always 200 if the process is responsive.
      if (req.method === "GET" && url.pathname === "/health") {
        handleHealthRequest(res);
        return;
      }

      // READINESS PROBE — 200 normally, 503 once draining has started.
      if (req.method === "GET" && url.pathname === "/ready") {
        handleReadyRequest(res);
        return;
      }

      // PROTECTED RESOURCE METADATA ENDPOINT (RFC 9293)
      // This endpoint tells the client where to find the Authorization Server.
      if (
        req.method === "GET" &&
        (url.pathname === "/.well-known/oauth-protected-resource" ||
          url.pathname === "/.well-known/oauth-protected-resource/mcp")
      ) {
        // Point the client to the Authorization Server so it can fetch the metadata document
        const authServerUrl =
          process.env.OAUTH_AUTHORIZATION_SERVER_URL || "http://localhost:7070";

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            resource: `${baseUrl}/mcp`,
            authorization_servers: [authServerUrl],
          }),
        );
        return;
      }

      // STREAMABLE HTTP ENDPOINT (modern, preferred)
      if (url.pathname === "/mcp") {
        await handleMcpEndpoint(req, res, transports, modernNodeHandler);
        return;
      }

      // LEGACY SSE ENDPOINT (for backwards compatibility)
      if (req.method === "GET" && url.pathname === "/sse") {
        await handleLegacySseRequest(req, res, transports);
        return;
      }

      if (req.method === "POST" && url.pathname === "/message") {
        await handleLegacyMessageRequest(req, res, url, transports);
        return;
      }

      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
    },
  );

  httpServer.listen(PORT, () => {
    console.log(`[MCP HTTP Server] Listening on http://localhost:${PORT}`);
    console.log(`[MCP HTTP Server] Liveness:  http://localhost:${PORT}/health`);
    console.log(`[MCP HTTP Server] Readiness: http://localhost:${PORT}/ready`);
    console.log(
      `[MCP HTTP Server] Modern endpoint: http://localhost:${PORT}/mcp (Streamable HTTP)`,
    );
    console.log(
      `[MCP HTTP Server] Legacy endpoint: http://localhost:${PORT}/sse (SSE)`,
    );

    const headerHelp = getHttpHeadersHelp();
    if (headerHelp.length > 0) {
      console.log(
        `[MCP HTTP Server] Send configuration headers:\n${headerHelp.join("\n")}`,
      );
    } else {
      console.warn(
        `[MCP HTTP Server] No clients support HTTP header configuration`,
      );
    }
  });

  // Reap sessions abandoned without a DELETE / SSE close. unref'd so it never
  // holds the process open; cleared on shutdown.
  const idleMs = getSessionIdleTimeoutMs();
  const reaper =
    idleMs > 0
      ? setInterval(
          () => {
            reapIdleSessions(transports, idleMs).catch((err) =>
              console.error("[MCP] Idle session reaper failed:", err),
            );
          },
          Math.min(60_000, Math.max(1_000, Math.floor(idleMs / 2))),
        )
      : undefined;
  reaper?.unref();

  // Register graceful shutdown. Tears down active
  // transports before any subsystem registered earlier (e.g. logging).
  registerShutdownHandler("http-transport", async () => {
    if (reaper) clearInterval(reaper);
    // Tear down the modern leg first: it aborts in-flight modern exchanges and
    // closes their per-request instances. The sessionful legacy transports are
    // drained separately below.
    try {
      await modernHandler.close();
    } catch (err) {
      console.error("[MCP][shutdown] Error closing modern handler:", err);
    }
    await drainHttpTransport(httpServer, transports);
  });
}

/**
 * Drain the HTTP transport. Called by the shutdown manager on SIGTERM.
 *
 * Sequence:
 *   1. Stop accepting new TCP connections (httpServer.close).
 *      This does NOT close existing keep-alive / SSE connections.
 *   2. Close idle keep-alive connections immediately.
 *   3. Close every active transport, which fires transport.onclose →
 *      cleanupSession(sessionId) → per-client cleanupSession (e.g. Reflect
 *      WebSockets).
 *   4. Wait for httpServer.close() to fully resolve, then force-close any
 *      remaining keep-alive connections as a backstop.
 */
export async function drainHttpTransport(
  httpServer: Server,
  transports: Map<string, SessionEntry>,
): Promise<void> {
  console.log(
    `[MCP][shutdown] Draining HTTP transport (${transports.size} active session(s))`,
  );

  // Stop accepting new connections.
  const serverClosed = new Promise<void>((resolve) => {
    httpServer.close(() => resolve());
  });

  // Close idle keep-alive sockets right away — no in-flight work to lose.
  httpServer.closeIdleConnections?.();

  // Close every active transport. transport.close() ends SSE streams and
  // triggers the existing onclose -> cleanupSession chain.
  const transportCloses = [...transports.values()].map(async (entry) => {
    try {
      await entry.transport.close();
    } catch (err) {
      console.error("[MCP][shutdown] Error closing transport:", err);
    }
  });

  await Promise.all(transportCloses);

  // Backstop: force-close any TCP connections still hanging around so
  // httpServer.close() can resolve. Safe to call after transport.close()
  // because all session-aware teardown has already run.
  httpServer.closeAllConnections?.();

  await serverClosed;
  console.log("[MCP][shutdown] HTTP transport drained");
}

/**
 * Parse request body for POST requests
 * Reads the request stream and parses it as JSON
 * @returns Parsed JSON object or undefined if not a POST request or parsing fails
 */
async function parseRequestBody(req: IncomingMessage): Promise<unknown> {
  if (req.method !== "POST") {
    return undefined;
  }

  let body = "";
  req.on("data", (chunk) => {
    body += chunk.toString();
  });

  return new Promise<unknown>((resolve) => {
    req.on("end", () => {
      try {
        resolve(JSON.parse(body));
      } catch (error) {
        console.error("Error parsing request body:", error);
        resolve(undefined);
      }
    });
  });
}

/**
 * Get existing transport for session or return error response
 * Validates that the session exists and uses StreamableHTTP transport
 * @returns StreamableHTTPServerTransport if valid, null otherwise (with error response sent)
 */
function getExistingTransport(
  sessionId: string,
  transports: Map<string, SessionEntry>,
  res: ServerResponse,
): NodeStreamableHTTPServerTransport | null {
  const existing = transports.get(sessionId);
  if (
    existing &&
    existing.transport instanceof NodeStreamableHTTPServerTransport
  ) {
    return existing.transport;
  }

  // Session doesn't exist or is using a different transport (e.g., SSE)
  res.writeHead(400, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message:
          "Bad Request: Session exists but uses a different transport protocol",
      },
      id: null,
    }),
  );
  return null;
}

/**
 * Create new transport for initialize request
 * Sets up a new MCP server instance with configuration from HTTP headers,
 * creates a StreamableHTTP transport, and registers session lifecycle handlers
 * @returns StreamableHTTPServerTransport if successful, null if server initialization fails
 */
async function createNewTransport(
  req: IncomingMessage,
  res: ServerResponse,
  transports: Map<string, SessionEntry>,
): Promise<NodeStreamableHTTPServerTransport | null> {
  // Create and configure server with headers from the request
  const server = await newServer(req, res);
  if (!server) {
    return null;
  }
  const identity = requestIdentity(req, server) ?? undefined;

  // Create transport with session management
  const transport = new NodeStreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
    onsessioninitialized: (newSessionId) => {
      console.log(
        `[MCP] New session initialized: ${redactSessionId(newSessionId)}`,
      );
      // Store session so subsequent requests can find it
      const entry: SessionEntry = {
        server,
        transport,
        lastActivity: Date.now(),
        identity,
      };
      transports.set(newSessionId, entry);
      // The initialize exchange is open until its response closes; count it so
      // a slow initialize is never mistaken for an idle session.
      trackExchange(entry, res);
      // The SDK awaits this callback before dispatching the `initialize`
      // message, so the analytics session exists by the time
      // handleInitializeMessage fires `Session Started`.
      attachSessionAnalytics(server, newSessionId, "streamable-http");
    },
  });
  transport.onmessage = (message) => handleSessionMessage(server, message);

  // Clean up session on close
  transport.onclose = () => {
    if (transport.sessionId) {
      console.log(
        `[MCP] Session closed: ${redactSessionId(transport.sessionId)}`,
      );
      // Only the closer that actually unregisters the session cleans up. The
      // idle reaper unregisters first and runs cleanup itself, so this must
      // not repeat it.
      if (transports.delete(transport.sessionId)) {
        endSessionAnalytics(server);
        server.cleanupSession(transport.sessionId);
      }
    }
  };

  // Connect server to transport to start handling messages
  await server.connect(transport);
  return transport;
}

/** Log-safe session reference: enough to correlate lines, not enough to replay. */
function redactSessionId(sessionId: string): string {
  return `${sessionId.slice(0, 8)}...`;
}

/**
 * Observe one inbound message on a legacy (sessionful) transport: apply the
 * `initialize` capture, and record `tools/list` for usage analytics. Runs
 * inside the request context, so the caller's credential is resolvable.
 */
export function handleSessionMessage(
  server: SmartBearMcpServer,
  message: unknown,
): void {
  handleInitializeMessage(server, message);
  if (isToolsListRequest(message)) {
    trackToolsListed(server);
  }
}

/**
 * Attach usage-analytics state to a freshly allocated HTTP session. No-op
 * (nothing attached) when analytics is disabled. `Session Started` and
 * `Server Initialized` are emitted later, from the `initialize` handshake,
 * once the client identity and the caller's credential are both available.
 */
export function attachSessionAnalytics(
  server: SmartBearMcpServer,
  sessionId: string,
  transport: SessionTransport,
): void {
  server.setAnalyticsSession(
    createAnalyticsSession({
      sessionId,
      transport,
      server,
      integrations: clientRegistry
        .getAll()
        .map((client) => client.capabilityPrefix),
    }),
  );
}

/**
 * Emit `Session Ended` for a closing HTTP session, attributing the close to
 * process shutdown when the server is draining. Also triggers a flush so the
 * event is not left in the SDK buffer once the transport is gone.
 */
export function endSessionAnalytics(server: SmartBearMcpServer): void {
  server
    .getAnalyticsSession()
    ?.end(isDraining() ? "server_shutdown" : "client_disconnected");
}

/**
 * Carries the per-request, already-configured server into the
 * {@link createMcpHandler} factory.
 *
 * The factory itself cannot send an HTTP response, but configuration failure
 * must still produce the 401 + `WWW-Authenticate` OAuth-discovery response.
 * So the server is built (and any 401 written) in the route, then handed to
 * the factory through this store rather than being rebuilt inside it.
 */
const modernServerStorage = new AsyncLocalStorage<SmartBearMcpServer>();

/**
 * The modern (2026-07-28) request handler.
 *
 * `legacy: "reject"` is deliberate: 2025-era traffic is *not* served here. It
 * keeps going to the existing sessionful Streamable HTTP / SSE wiring below,
 * which supports session ids, resumable GET streams and DELETE teardown that
 * the SDK's stateless legacy fallback answers with `405`. The era router
 * ({@link handleMcpEndpoint}) decides which leg serves each request, using the
 * SDK's own classifier so the two can never disagree.
 */
function createModernHandler() {
  return createMcpHandler(
    () => {
      const server = modernServerStorage.getStore();
      if (!server) {
        // Unreachable via handleMcpEndpoint, which always runs the handler
        // inside modernServerStorage.run().
        throw new Error(
          "No configured server available for the modern MCP request",
        );
      }
      return server;
    },
    {
      legacy: "reject",
      onerror: (error) => {
        console.error("[MCP][modern] Handler error:", error);
      },
    },
  );
}

/**
 * Route one `/mcp` request to the era that should serve it.
 *
 * - Requests carrying `mcp-session-id` are 2025-era session operations by
 *   construction (the modern era is per-request and sessionless), so they go
 *   straight to the legacy handler. Routing on the header alone preserves that
 *   handler's unknown-session 404, which deliberately fires *before* the body
 *   is buffered so a junk session id cannot force JSON parsing of an arbitrary
 *   payload.
 * - Everything else is classified by the SDK's own {@link isLegacyRequest}
 *   predicate — the same code `createMcpHandler` runs internally — so a
 *   claim-less `initialize` still opens a legacy session, while envelope-
 *   carrying requests are served by the modern handler.
 *
 * An expired bearer token is rejected first, for both eras: the modern leg
 * never reaches {@link handleStreamableHttpRequest}, which has its own check.
 */
export async function handleMcpEndpoint(
  req: IncomingMessage,
  res: ServerResponse,
  transports: Map<string, SessionEntry>,
  modern: ReturnType<typeof toNodeHandler>,
) {
  if (rejectExpiredBearerToken(req, res)) return;

  if (req.headers["mcp-session-id"]) {
    await handleStreamableHttpRequest(req, res, transports);
    return;
  }

  const parsedBody = await parseRequestBody(req);
  // Passing the parsed body means the predicate classifies from the value
  // directly, cloning nothing — required here because the Node stream has
  // already been drained.
  const probe = await toWebRequest(req, parsedBody);

  if (await isLegacyRequest(probe, parsedBody)) {
    await handleStreamableHttpRequest(req, res, transports, {
      body: parsedBody,
    });
    return;
  }

  // Modern leg: configure the server up front so a config failure still
  // produces the shared 401/OAuth-discovery response.
  const server = await newServerFromWebRequest(probe, res);
  if (!server) {
    return;
  }

  // Modern requests carry no session, so the client's identity and
  // capabilities arrive in each request's `_meta` envelope (SEP-2575). Lift
  // them into the request context now: this is the modern counterpart of the
  // legacy `initialize` capture, and it is what attributes Bugsnag error
  // reports to the calling client. Note the downstream `User-Agent` is built
  // when the product clients are configured (above, before this point), so on
  // HTTP it does not yet reflect the per-request client — tracked separately.
  const headers = webHeadersToRecord(probe.headers);
  const clientMeta = extractModernClientMetaFromBody(parsedBody);
  await modernServerStorage.run(server, () =>
    withRequestHeaders(headers, async () => {
      if (clientMeta) {
        setModernRequestClient(clientMeta);
      }
      await modern(req, res, parsedBody);
      // Sessionless protocol: an accepted `tools/list` is the closest
      // "client connected" signal.
      if (res.statusCode < 400 && isToolsListRequest(parsedBody)) {
        trackToolsListed(server);
      }
    }),
  );
}

/**
 * Lift modern-era client metadata from a parsed request body.
 *
 * JSON-RPC batches were removed by the 2025-06-18 revision, so a modern body
 * is a single message in practice; arrays are still scanned defensively so a
 * batched client is attributed rather than silently anonymous.
 */
function extractModernClientMetaFromBody(
  parsedBody: unknown,
): ModernClientMeta | undefined {
  if (Array.isArray(parsedBody)) {
    for (const message of parsedBody) {
      const meta = extractModernClientMeta(message);
      if (meta) {
        return meta;
      }
    }
    return undefined;
  }
  return extractModernClientMeta(parsedBody);
}

/**
 * Handle modern Streamable HTTP requests
 * This is the main endpoint (/mcp) for the modern MCP StreamableHTTP transport.
 *
 * Request flow:
 * 1. First request (initialize): No session ID, body contains initialize request
 *    - Creates new server + transport, generates session ID
 * 2. Subsequent requests: Include MCP-Session-Id header
 *    - Routes to existing transport for the session
 *    - Unknown session IDs return 404 per spec, prompting the client to
 *      re-initialize (important for multi-pod deployments where a session
 *      may not be known to every pod).
 */
export async function handleStreamableHttpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  transports: Map<string, SessionEntry>,
  // Boxed so an explicitly-`undefined` parsed body (e.g. a GET) is still
  // recognised as "already read" — the era router drains the stream to
  // classify, so re-parsing here would yield nothing.
  preParsed?: { body: unknown },
) {
  try {
    if (rejectExpiredBearerToken(req, res)) return;

    const sessionId = req.headers["mcp-session-id"] as string | undefined;

    // Case 1: Unknown session - per MCP Streamable HTTP spec, return 404 so
    // clients know to re-run `initialize` (e.g. after a pod restart drops the
    // in-memory session map) rather than treating this as a permanent error.
    // Reject before buffering the body so a junk session id can't force JSON
    // parsing of an arbitrary payload; drain the stream so keep-alive sockets
    // aren't left half-read.
    const sessionEntry = sessionId ? transports.get(sessionId) : undefined;
    if (sessionId && !sessionEntry) {
      req.resume();
      writeSessionNotFound(res);
      return;
    }

    // Applies to POST, GET (event stream) and DELETE (teardown) alike.
    if (sessionEntry && !authorizeSessionRequest(req, res, sessionEntry)) {
      return;
    }

    const existingEntry = sessionId ? transports.get(sessionId) : undefined;
    if (existingEntry) trackExchange(existingEntry, res);

    const parsedBody = preParsed ? preParsed.body : await parseRequestBody(req);

    let transport: NodeStreamableHTTPServerTransport;

    // Case 2: Existing session - route to existing transport
    if (sessionId) {
      const existingTransport = getExistingTransport(
        sessionId,
        transports,
        res,
      );
      if (!existingTransport) return;
      transport = existingTransport;
    }
    // Case 3: New session - must be an initialize request
    else if (
      req.method === "POST" &&
      parsedBody &&
      isInitializeRequest(parsedBody)
    ) {
      const newTransport = await createNewTransport(req, res, transports);
      if (!newTransport) return;
      transport = newTransport;
    }
    // Case 4: Invalid request
    else {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: {
            code: -32000,
            message: "Bad Request: Invalid request",
          },
          id: null,
        }),
      );
      return;
    }

    // Delegate to transport to handle the MCP protocol message. For requests on
    // an established session, surface the client identity captured at
    // `initialize` so downstream API calls (User-Agent) can forward it. New
    // (initialize) requests have no identity yet and make no downstream calls.
    const sessionServer = sessionId
      ? transports.get(sessionId)?.server
      : undefined;
    await withRequestContext(req, async () => {
      if (sessionServer) {
        setRequestMcpClient(sessionServer.getMcpClientIdentity());
      }
      return await transport.handleRequest(req, res, parsedBody);
    });
  } catch (error) {
    console.error("Error handling StreamableHTTP request:", error);
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("Internal server error");
  }
}

/**
 * Handle legacy SSE connection requests (GET /sse)
 *
 * SSE (Server-Sent Events) transport maintains a long-lived connection
 * for server-to-client messages, with a separate POST endpoint for client-to-server.
 *
 * This is kept for backwards compatibility with older MCP clients.
 * New integrations should use the modern StreamableHTTP transport (/mcp).
 */
export async function handleLegacySseRequest(
  req: IncomingMessage,
  res: ServerResponse,
  transports: Map<string, SessionEntry>,
) {
  if (rejectExpiredBearerToken(req, res)) return;

  // Create a new server instance for this connection
  const server = await newServer(req, res);
  if (!server) {
    return;
  }
  const identity = requestIdentity(req, server) ?? undefined;

  // SSE transport keeps the connection open and sends events to the client
  const transport = new SSEServerTransport("/message", res);

  // Capture the client identity from the initialize handshake (see the
  // streamable HTTP transport for rationale). Set before connect() so the SDK
  // chains this handler ahead of its own message processing.
  transport.onmessage = (message) => handleSessionMessage(server, message);

  // Store the session so POST /message requests can find it
  transports.set(transport.sessionId, {
    server,
    transport,
    lastActivity: Date.now(),
    // The SSE stream itself is an open exchange; the res "close" handler
    // below removes the session when it ends.
    inFlight: 1,
    identity,
  });
  attachSessionAnalytics(server, transport.sessionId, "sse");

  // Clean up session when connection closes
  res.on("close", () => {
    transports.delete(transport.sessionId);
    endSessionAnalytics(server);
    server.cleanupSession(transport.sessionId);
  });

  // Connect server to transport (this also starts the transport automatically)
  await server.connect(transport);
}

/** Legacy `POST /message` unknown-session response. */
function writeLegacySessionNotFound(res: ServerResponse): void {
  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Session not found");
}

/**
 * Handle legacy POST message requests (POST /message?sessionId=xxx)
 *
 * This endpoint is part of the legacy SSE transport, handling client-to-server messages.
 * The SSE transport uses:
 * - GET /sse: Server-to-client events (long-lived connection)
 * - POST /message: Client-to-server messages (individual requests)
 *
 * New integrations should use the modern StreamableHTTP transport (/mcp).
 */
export async function handleLegacyMessageRequest(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  transports: Map<string, SessionEntry>,
) {
  if (rejectExpiredBearerToken(req, res)) return;

  // Extract session ID from query parameter
  const sessionId = url.searchParams.get("sessionId");

  if (!sessionId) {
    res.writeHead(400, { "Content-Type": "text/plain" });
    res.end("Missing sessionId parameter");
    return;
  }

  // Find the session created by the SSE connection
  const session = transports.get(sessionId);
  if (!session) {
    writeLegacySessionNotFound(res);
    return;
  }

  trackExchange(session, res);

  // Validate this session is using SSE transport
  if (!(session.transport instanceof SSEServerTransport)) {
    res.writeHead(400, { "Content-Type": "text/plain" });
    res.end("Invalid transport for this endpoint");
    return;
  }

  if (!authorizeSessionRequest(req, res, session, writeLegacySessionNotFound)) {
    return;
  }

  // Read and parse the request body
  let body = "";
  req.on("data", (chunk) => {
    body += chunk.toString();
  });

  req.on("end", async () => {
    try {
      const parsedBody = JSON.parse(body);
      // Route message to the SSE transport for processing, surfacing the client
      // identity captured at `initialize` for downstream forwarding.
      await withRequestContext(req, async () => {
        setRequestMcpClient(session.server.getMcpClientIdentity());
        return await (
          session.transport as SSEServerTransport
        ).handlePostMessage(req, res, parsedBody);
      });
    } catch (error) {
      console.error("Error handling POST message:", error);
      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end("Internal server error");
    }
  });
}

function getConfigValue(
  clientPrefix: string,
  key: string,
  req: IncomingMessage,
): string | null {
  // 1. Try query string
  const queryStringName = getQueryStringName(clientPrefix, key);
  const queryParams = querystring.parse(req.url?.split("?")[1] || "");
  let value =
    queryParams[queryStringName] || queryParams[queryStringName.toLowerCase()];
  if (typeof value === "string") {
    return value;
  }

  // 2. Try headers
  const headerName = getHeaderName(clientPrefix, key);
  // Check both original case and lower-case headers for compatibility
  // (HTTP headers are case-insensitive, but Node.js lowercases them)
  value = req.headers[headerName] || req.headers[headerName.toLowerCase()];
  if (typeof value === "string") {
    return value;
  }

  // 3. Fall back to environment variable
  const envVarName = getEnvVarName(clientPrefix, key);
  return process.env[envVarName] || null;
}

/**
 * Read a configuration value from a web-standard `Request`.
 *
 * The modern (2026-07-28) path is served from a web `Request` rather than a
 * Node `IncomingMessage`, so header access goes through `Headers.get()` —
 * which is case-insensitive per spec, removing the need for the dual-case
 * lookup the Node variant performs.
 *
 * Resolution order matches {@link getConfigValue}: query string, then header,
 * then environment variable.
 */
function getConfigValueFromWebRequest(
  clientPrefix: string,
  key: string,
  request: Request,
): string | null {
  // 1. Try query string
  const queryStringName = getQueryStringName(clientPrefix, key);
  const searchParams = new URL(request.url).searchParams;
  const queryValue =
    searchParams.get(queryStringName) ??
    searchParams.get(queryStringName.toLowerCase());
  if (queryValue) {
    return queryValue;
  }

  // 2. Try headers
  const headerValue = request.headers.get(getHeaderName(clientPrefix, key));
  if (headerValue) {
    return headerValue;
  }

  // 3. Fall back to environment variable
  const envVarName = getEnvVarName(clientPrefix, key);
  return process.env[envVarName] || null;
}

/** Flatten web `Headers` into the record shape the request context stores. */
function webHeadersToRecord(
  headers: Headers,
): Record<string, string | string[] | undefined> {
  return Object.fromEntries(headers.entries());
}

/**
 * Build and configure a server instance from a transport-neutral config
 * reader, writing the shared 401/OAuth-discovery response when configuration
 * fails.
 *
 * Both HTTP eras funnel through here — the legacy path supplies a Node
 * `IncomingMessage` reader, the modern path a web `Request` reader — so
 * configuration, auth checking and the error response can never drift between
 * them.
 *
 * @returns SmartBearMcpServer instance if successful, null if configuration fails
 */
async function buildConfiguredServer(
  getConfig: (clientPrefix: string, key: string) => string | null,
  headers: Record<string, string | string[] | undefined>,
  host: string | undefined,
  res: ServerResponse,
  era: ProtocolEra,
): Promise<SmartBearMcpServer | null> {
  const enabledToolsets = getConfig("smartbear", "toolsets") || undefined;
  const server = new SmartBearMcpServer(enabledToolsets, era);
  await attachSkills(server);
  // Products skipped because their configuration broke the outbound URL
  // policy (e.g. a blocked or non-allowlisted URL). They don't stop the other
  // products from working.
  const rejected: string[] = [];
  try {
    // Run configuration within request context so that client getAuthToken()
    // methods can access request headers via AsyncLocalStorage
    const configuredCount = await withRequestHeaders(headers, () =>
      clientRegistry.configure(
        server,
        (client, key) => {
          return getConfig(client.configPrefix, key);
        },
        true, // ignoreMissingRequiredConfigs
        (client, error) => rejected.push(`${client.name}: ${error.message}`),
      ),
    );

    console.log(
      `Configured ${configuredCount} clients for new server instance`,
    );

    // Check if any configured client actually has auth credentials for this request.
    // Some clients (e.g., Bugsnag, Reflect) configure successfully with optional auth
    // and resolve tokens per-request. If none of them have auth, trigger OAuth flow.
    const hasAuth =
      configuredCount > 0 &&
      withRequestHeaders(headers, () =>
        server.getClients().some((client) => {
          // Client doesn't support dynamic auth — auth was provided at config time
          if (!client.getAuthToken) return true;
          // Client supports dynamic auth — check if a token is available
          return client.getAuthToken() !== null;
        }),
      );

    // The session can't be used because of a URL policy problem, not missing
    // credentials: answer 400 with the reasons, without an OAuth challenge.
    if (rejected.length > 0 && !hasAuth) {
      res.writeHead(400, { "Content-Type": "text/plain" });
      res.end(
        `Configuration rejected:\n${rejected.map((reason) => ` - ${reason}`).join("\n")}`,
      );
      return null;
    }

    if (configuredCount === 0) {
      throw new Error(
        "No clients successfully configured. Missing authentication headers.",
      );
    }

    if (!hasAuth) {
      throw new Error(
        "No clients have valid authentication credentials. Please authenticate via OAuth or provide alternative auth headers (e.g. API key or personal auth token).",
      );
    }
  } catch (error: any) {
    // Configuration failed - provide helpful error message
    const headerHelp = getHttpHeadersHelp();
    const errorMessage =
      headerHelp.length > 0
        ? `Configuration error: ${error instanceof Error ? error.message : String(error)}. Please provide valid headers:\n${headerHelp.join("\n")}`
        : "No clients support HTTP header configuration.";

    res.writeHead(401, unauthorizedHeaders(headers, host));
    res.end(errorMessage);
    return null;
  }
  return server;
}

/**
 * Response headers for a 401, including the WWW-Authenticate OAuth discovery
 * challenge that points the client to the Protected Resource Metadata endpoint.
 * Built via getBaseUrlFromHeaders so it honours BASE_URL and matches the
 * deployment's scheme, rather than echoing the Host header over a hardcoded
 * http://. Shared by both HTTP eras, so the modern leg is covered too.
 */
function unauthorizedHeaders(
  headers: HeaderRecord,
  host: string | undefined,
): Record<string, string> {
  const responseHeaders: Record<string, string> = {
    "Content-Type": "text/plain",
  };
  if (process.env.BASE_URL || host) {
    responseHeaders["WWW-Authenticate"] =
      `OAuth resource_metadata="${getBaseUrlFromHeaders(headers)}/.well-known/oauth-protected-resource"`;
  }
  return responseHeaders;
}

/**
 * Create a new MCP server instance with configuration from HTTP headers
 *
 * Configuration is read from HTTP headers in the format:
 * {ClientPrefix}-{Field-Name} (e.g., Bugsnag-Auth-Token, Reflect-Api-Token)
 *
 * The ClientRegistry validates the configuration and initializes enabled clients.
 * If configuration fails, an error response is sent and null is returned.
 *
 * @returns SmartBearMcpServer instance if successful, null if configuration fails
 */
export async function newServer(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<SmartBearMcpServer | null> {
  return buildConfiguredServer(
    (clientPrefix, key) => getConfigValue(clientPrefix, key, req),
    req.headers,
    req.headers.host,
    res,
    "legacy",
  );
}

/**
 * Create a new MCP server instance configured from a web-standard `Request`.
 *
 * The modern (2026-07-28) counterpart of {@link newServer}: same configuration
 * and auth semantics, sourced from `Request.headers` / the request URL.
 */
export async function newServerFromWebRequest(
  request: Request,
  res: ServerResponse,
): Promise<SmartBearMcpServer | null> {
  return buildConfiguredServer(
    (clientPrefix, key) =>
      getConfigValueFromWebRequest(clientPrefix, key, request),
    webHeadersToRecord(request.headers),
    request.headers.get("host") ?? undefined,
    res,
    "modern",
  );
}

export function getQueryStringName(clientPrefix: string, key: string): string {
  return `${clientPrefix.toLowerCase()}${key
    .split("_")
    .map(
      (part: string) =>
        part.charAt(0).toUpperCase() + part.slice(1).toLowerCase(),
    )
    .join("")}`;
}

/**
 * Get all HTTP headers that clients support for authentication
 * Returns a list of header names (in kebab-case) that should be allowed
 */
function getHttpHeaders(): string[] {
  const headers = new Set<string>();

  // Use getAll() to respect client filtering
  for (const entry of clientRegistry.getAll()) {
    for (const configKey of Object.keys(entry.config.shape)) {
      headers.add(getHeaderName(entry.configPrefix, configKey));
    }
  }

  return Array.from(headers).sort((a, b) => a.localeCompare(b));
}

/**
 * Get human-readable list of HTTP headers for logging/error messages
 * Organized by client
 */
function getHttpHeadersHelp(): string[] {
  const messages: string[] = [];
  for (const entry of clientRegistry.getAll()) {
    messages.push(` - ${entry.name}:`);
    for (const [configKey, requirement] of Object.entries(entry.config.shape)) {
      const headerName = getHeaderName(entry.configPrefix, configKey);
      const requiredTag = isOptionalType(requirement)
        ? " (optional)"
        : " (required)";
      messages.push(
        `    - ${headerName}${requiredTag}: ${getTypeDescription(requirement)}`,
      );
    }
  }

  return messages;
}
