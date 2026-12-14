import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clientRegistry } from "./client-registry";
import { getRequestHeader, withRequestHeaders } from "./request-context";
import { registerShutdownHandler } from "./shutdown";
import {
  attachSessionAnalytics,
  drainHttpTransport,
  endSessionAnalytics,
  getBaseUrl,
  getHeaderName,
  getQueryStringName,
  getSessionIdleTimeoutMs,
  handleHealthRequest,
  handleLegacyMessageRequest,
  handleLegacySseRequest,
  handleMcpEndpoint,
  handleReadyRequest,
  handleSessionMessage,
  handleStreamableHttpRequest,
  hasExpiredBearerJwt,
  newServer,
  newServerFromWebRequest,
  reapIdleSessions,
  rejectExpiredBearerToken,
  resolveCredentialIdentity,
  runHttpMode,
} from "./transport-http";
import type { Client } from "./types";

function fakeRequest(
  headers: Record<string, string | string[] | undefined>,
): IncomingMessage {
  return { headers } as unknown as IncomingMessage;
}

/**
 * Create a mock ServerResponse that captures writeHead/end calls
 */
function fakeResponse(): ServerResponse & {
  _status: number | null;
  _headers: Record<string, string>;
  _body: string;
  _close: () => void;
} {
  const closeListeners: Array<() => void> = [];
  const res = {
    _status: null as number | null,
    _headers: {} as Record<string, string>,
    _body: "",
    once(event: string, cb: () => void) {
      if (event === "close") closeListeners.push(cb);
      return res;
    },
    _close() {
      for (const cb of closeListeners.splice(0)) cb();
    },
    writeHead(status: number, headers?: Record<string, string>) {
      res._status = status;
      if (headers) {
        Object.assign(res._headers, headers);
      }
    },
    end(body?: string) {
      if (body) res._body = body;
    },
  };
  return res as unknown as ServerResponse & {
    _status: number | null;
    _headers: Record<string, string>;
    _body: string;
    _close: () => void;
  };
}

/**
 * Create a minimal Client that mimics Bugsnag's auth behavior for testing
 */
function createTestClient(
  opts: {
    name?: string;
    configPrefix?: string;
    authToken?: string | null;
    hasGetAuthToken?: boolean;
    requiredFields?: string[];
  } = {},
): Client {
  const {
    name = "TestClient",
    configPrefix = "Test",
    authToken = null,
    hasGetAuthToken = true,
    requiredFields = [],
  } = opts;

  const { z } = require("zod");
  const shape: Record<string, any> = {
    auth_token: z.string().describe("Test auth token").optional(),
  };
  for (const field of requiredFields) {
    shape[field] = z.string().describe(`${field} (required)`);
  }

  const client: any = {
    name,
    capabilityPrefix: name.toLowerCase(),
    configPrefix,
    config: z.object(shape),
    _configured: false,
    _authToken: authToken,
    configure: vi.fn().mockImplementation(async (_server: any, config: any) => {
      client._configured = true;
      if (config.auth_token) {
        client._authToken = config.auth_token;
      }
    }),
    isConfigured: () => client._configured,
    registerTools: vi.fn(),
    registerResources: vi.fn(),
  };

  if (hasGetAuthToken) {
    client.getAuthToken = () => client._authToken;
  }

  return client;
}

// Skills are covered in skills.test.ts; keep them off the mocked servers here
vi.mock("./skills", () => ({ attachSkills: vi.fn() }));

// Mock SmartBearMcpServer
vi.mock("./server.js", () => ({
  SmartBearMcpServer: vi.fn().mockImplementation(() => ({
    getCache: () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }),
    addClient: vi.fn(),
    getClients: vi.fn().mockReturnValue([]),
    connect: vi.fn(),
    setElicitationSupported: vi.fn(),
    cleanupSession: vi.fn(),
    server: { elicitInput: vi.fn() },
  })),
}));

// Mock Bugsnag
vi.mock("./bugsnag.js", () => ({
  default: { notify: vi.fn() },
}));

// Mock usage analytics so the session wiring can be asserted without an SDK.
// Pure helpers (isToolsListRequest) keep their real implementation.
vi.mock("./analytics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./analytics")>()),
  initAnalytics: vi.fn().mockReturnValue(false),
  flushAnalytics: vi.fn(),
  createAnalyticsSession: vi.fn(),
  trackToolsListed: vi.fn(),
}));

vi.mock("./shutdown", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./shutdown")>()),
  isDraining: vi.fn().mockReturnValue(false),
  registerShutdownHandler: vi.fn(),
}));

describe("transport-http helpers", () => {
  describe("getBaseUrl", () => {
    afterEach(() => {
      delete process.env.BASE_URL;
      delete process.env.TRUST_PROXY;
    });

    it("should return BASE_URL env var when set", () => {
      process.env.BASE_URL = "https://override.example.com";
      const req = fakeRequest({ host: "localhost:3000" });
      expect(getBaseUrl(req)).toBe("https://override.example.com");
    });

    it("should use x-forwarded-proto and x-forwarded-host when TRUST_PROXY is enabled", () => {
      process.env.TRUST_PROXY = "true";
      const req = fakeRequest({
        "x-forwarded-proto": "https",
        "x-forwarded-host": "proxy.example.com",
        host: "localhost:3000",
      });
      expect(getBaseUrl(req)).toBe("https://proxy.example.com");
    });

    it("should ignore x-forwarded-host when TRUST_PROXY is not enabled", () => {
      const req = fakeRequest({
        "x-forwarded-proto": "https",
        "x-forwarded-host": "attacker.example.com",
        host: "realhost.example.com",
      });
      expect(getBaseUrl(req)).toBe("https://realhost.example.com");
    });

    it("should normalise an unrecognised x-forwarded-proto to http", () => {
      const req = fakeRequest({
        "x-forwarded-proto": "gopher",
        host: "myhost:8080",
      });
      expect(getBaseUrl(req)).toBe("http://myhost:8080");
    });

    it("should use the client-facing entry of an x-forwarded-proto chain", () => {
      const req = fakeRequest({
        "x-forwarded-proto": "https, http",
        host: "myhost:8080",
      });
      expect(getBaseUrl(req)).toBe("https://myhost:8080");
    });

    it("should default protocol to http when x-forwarded-proto is absent", () => {
      const req = fakeRequest({ host: "myhost:8080" });
      expect(getBaseUrl(req)).toBe("http://myhost:8080");
    });

    it("should fall back to host header when x-forwarded-host is absent", () => {
      const req = fakeRequest({
        "x-forwarded-proto": "https",
        host: "fallback.example.com",
      });
      expect(getBaseUrl(req)).toBe("https://fallback.example.com");
    });

    it("should prefer BASE_URL over proxy headers", () => {
      process.env.BASE_URL = "https://forced.example.com";
      const req = fakeRequest({
        "x-forwarded-proto": "https",
        "x-forwarded-host": "proxy.example.com",
      });
      expect(getBaseUrl(req)).toBe("https://forced.example.com");
    });
  });

  describe("getHeaderName", () => {
    it("should convert snake_case key to kebab-case with client prefix", () => {
      expect(getHeaderName("Bugsnag", "auth_token")).toBe("Bugsnag-Auth-Token");
    });

    it("should handle single-word keys", () => {
      expect(getHeaderName("Reflect", "token")).toBe("Reflect-Token");
    });

    it("should handle multi-word keys", () => {
      expect(getHeaderName("Bugsnag", "project_api_key")).toBe(
        "Bugsnag-Project-Api-Key",
      );
    });

    it("should handle different client prefixes", () => {
      expect(getHeaderName("Zephyr", "api_token")).toBe("Zephyr-Api-Token");
    });
  });

  describe("getQueryStringName", () => {
    it("should convert snake_case key to pascalCase with client prefix", () => {
      expect(getQueryStringName("Bugsnag", "auth_token")).toBe(
        "bugsnagAuthToken",
      );
    });

    it("should handle single-word keys", () => {
      expect(getQueryStringName("Reflect", "token")).toBe("reflectToken");
    });

    it("should handle multi-word keys", () => {
      expect(getQueryStringName("Bugsnag", "project_api_key")).toBe(
        "bugsnagProjectApiKey",
      );
    });

    it("should handle different client prefixes", () => {
      expect(getQueryStringName("Zephyr", "api_token")).toBe("zephyrApiToken");
    });
  });
});

describe("newServer (OAuth flow)", () => {
  let originalGetAll: typeof clientRegistry.getAll;

  beforeEach(() => {
    originalGetAll = clientRegistry.getAll.bind(clientRegistry);
    vi.clearAllMocks();
  });

  afterEach(() => {
    // Restore clientRegistry.getAll
    clientRegistry.getAll = originalGetAll;
    delete process.env.BASE_URL;
    delete process.env.TRUST_PROXY;
  });

  describe("URL policy errors", () => {
    const { z } = require("zod");

    function urlClient(name: string, configPrefix: string): Client {
      const client: any = createTestClient({ name, configPrefix });
      client.config = z.object({
        auth_token: z.string().optional(),
        endpoint: z.url().optional(),
      });
      return client;
    }

    afterEach(() => {
      delete process.env.MCP_ALLOWED_ENDPOINTS;
    });

    it("answers 400 without an OAuth challenge when a URL is rejected", async () => {
      process.env.MCP_ALLOWED_ENDPOINTS = "https://allowed.example";
      const bad = urlClient("BadProduct", "Bad");
      clientRegistry.getAll = () => [bad];

      const res = fakeResponse();
      const server = await newServer(
        fakeRequest({
          host: "myserver.example.com:3000",
          "bad-auth-token": "token",
          "bad-endpoint": "https://evil.example",
        }),
        res,
      );

      expect(server).toBeNull();
      expect(res._status).toBe(400);
      expect(res._headers["WWW-Authenticate"]).toBeUndefined();
      expect(res._body).toContain(
        "BadProduct: URL https://evil.example is not allowed",
      );
      expect(bad.configure).not.toHaveBeenCalled();
    });

    it("keeps the other products working when one product's URL is rejected", async () => {
      process.env.MCP_ALLOWED_ENDPOINTS = "https://allowed.example";
      const bad = urlClient("BadProduct", "Bad");
      const good = createTestClient({
        name: "GoodProduct",
        configPrefix: "Good",
      });
      clientRegistry.getAll = () => [bad, good];
      const added: Client[] = [];
      const { SmartBearMcpServer } = await import("./server.js");
      vi.mocked(SmartBearMcpServer).mockImplementationOnce(
        () =>
          ({
            getCache: () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }),
            addClient: vi.fn(async (client: Client) => {
              added.push(client);
            }),
            getClients: () => added,
            connect: vi.fn(),
            setElicitationSupported: vi.fn(),
            cleanupSession: vi.fn(),
            server: { elicitInput: vi.fn() },
          }) as any,
      );

      const res = fakeResponse();
      const server = await newServer(
        fakeRequest({
          host: "myserver.example.com:3000",
          "bad-endpoint": "https://evil.example",
          "good-auth-token": "token",
        }),
        res,
      );

      expect(server).not.toBeNull();
      expect(res._status).toBeNull();
      expect(bad.configure).not.toHaveBeenCalled();
      expect(good.configure).toHaveBeenCalled();
    });
  });

  it("should return 401 with WWW-Authenticate header when no clients are configured", async () => {
    // Override getAll to return no clients
    clientRegistry.getAll = () => [];

    const req = fakeRequest({ host: "myserver.example.com:3000" });
    const res = fakeResponse();

    const server = await newServer(req, res);

    expect(server).toBeNull();
    expect(res._status).toBe(401);
    expect(res._headers["WWW-Authenticate"]).toBe(
      'OAuth resource_metadata="http://myserver.example.com:3000/.well-known/oauth-protected-resource"',
    );
  });

  it("should build WWW-Authenticate from BASE_URL, ignoring a forged Host", async () => {
    clientRegistry.getAll = () => [];
    process.env.BASE_URL = "https://real.example.com";

    const req = fakeRequest({ host: "evil.attacker.com" });
    const res = fakeResponse();

    await newServer(req, res);

    expect(res._headers["WWW-Authenticate"]).toBe(
      'OAuth resource_metadata="https://real.example.com/.well-known/oauth-protected-resource"',
    );
  });

  it("should not reflect x-forwarded-host into WWW-Authenticate by default", async () => {
    clientRegistry.getAll = () => [];

    const req = fakeRequest({
      "x-forwarded-host": "evil.attacker.com",
      host: "myserver.example.com:3000",
    });
    const res = fakeResponse();

    await newServer(req, res);

    expect(res._headers["WWW-Authenticate"]).toBe(
      'OAuth resource_metadata="http://myserver.example.com:3000/.well-known/oauth-protected-resource"',
    );
  });

  it("should use https in WWW-Authenticate when terminating TLS at a proxy", async () => {
    clientRegistry.getAll = () => [];

    const req = fakeRequest({
      "x-forwarded-proto": "https",
      host: "myserver.example.com",
    });
    const res = fakeResponse();

    await newServer(req, res);

    expect(res._headers["WWW-Authenticate"]).toBe(
      'OAuth resource_metadata="https://myserver.example.com/.well-known/oauth-protected-resource"',
    );
  });

  it("should build WWW-Authenticate from BASE_URL on the modern (web Request) leg too", async () => {
    clientRegistry.getAll = () => [];
    process.env.BASE_URL = "https://real.example.com";

    const request = new Request("http://evil.attacker.com/mcp", {
      method: "POST",
      headers: { host: "evil.attacker.com" },
    });
    const res = fakeResponse();

    await newServerFromWebRequest(request, res);

    expect(res._status).toBe(401);
    expect(res._headers["WWW-Authenticate"]).toBe(
      'OAuth resource_metadata="https://real.example.com/.well-known/oauth-protected-resource"',
    );
  });

  it("should derive the scheme from x-forwarded-proto on the modern (web Request) leg", async () => {
    clientRegistry.getAll = () => [];

    const request = new Request("http://myserver.example.com/mcp", {
      method: "POST",
      headers: {
        host: "myserver.example.com",
        "x-forwarded-proto": "https",
        "x-forwarded-host": "evil.attacker.com",
      },
    });
    const res = fakeResponse();

    await newServerFromWebRequest(request, res);

    expect(res._status).toBe(401);
    expect(res._headers["WWW-Authenticate"]).toBe(
      'OAuth resource_metadata="https://myserver.example.com/.well-known/oauth-protected-resource"',
    );
  });

  it("should include Content-Type text/plain in 401 response", async () => {
    clientRegistry.getAll = () => [];
    const req = fakeRequest({ host: "localhost:3000" });
    const res = fakeResponse();

    await newServer(req, res);

    expect(res._status).toBe(401);
    expect(res._headers["Content-Type"]).toBe("text/plain");
  });

  it("should omit WWW-Authenticate header when host header is missing", async () => {
    clientRegistry.getAll = () => [];
    const req = fakeRequest({});
    const res = fakeResponse();

    await newServer(req, res);

    expect(res._status).toBe(401);
    expect(res._headers["WWW-Authenticate"]).toBeUndefined();
  });

  it("should return 401 when clients configure but none have auth credentials", async () => {
    // Client with optional auth that returns null (no token available)
    const testClient = createTestClient({
      name: "NoAuth",
      configPrefix: "NoAuth",
      hasGetAuthToken: true,
      authToken: null,
    });
    clientRegistry.getAll = () => [testClient];

    // Mock SmartBearMcpServer.getClients to return the client
    const { SmartBearMcpServer } = await import("./server.js");
    vi.mocked(SmartBearMcpServer).mockImplementation(
      () =>
        ({
          getCache: () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }),
          addClient: vi.fn(),
          getClients: () => [testClient],
          connect: vi.fn(),
          setElicitationSupported: vi.fn(),
          cleanupSession: vi.fn(),
          server: { elicitInput: vi.fn() },
          isClientEnabled: () => true,
        }) as any,
    );

    const req = fakeRequest({ host: "localhost:3000" });
    const res = fakeResponse();

    await newServer(req, res);

    expect(res._status).toBe(401);
    expect(res._body).toContain(
      "No clients have valid authentication credentials",
    );
    expect(res._body).toContain("OAuth");
    expect(res._headers["WWW-Authenticate"]).toContain(
      "oauth-protected-resource",
    );
  });

  it("should return server when client has auth from header", async () => {
    const testClient = createTestClient({
      name: "WithAuth",
      configPrefix: "WithAuth",
      hasGetAuthToken: true,
      authToken: "token my-secret",
    });
    clientRegistry.getAll = () => [testClient];

    const { SmartBearMcpServer } = await import("./server.js");
    vi.mocked(SmartBearMcpServer).mockImplementation(
      () =>
        ({
          getCache: () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }),
          addClient: vi.fn(),
          getClients: () => [testClient],
          connect: vi.fn(),
          setElicitationSupported: vi.fn(),
          cleanupSession: vi.fn(),
          server: { elicitInput: vi.fn() },
          isClientEnabled: () => true,
        }) as any,
    );

    const req = fakeRequest({
      host: "localhost:3000",
      "withauth-auth-token": "my-pat",
    });
    const res = fakeResponse();

    const server = await newServer(req, res);

    expect(server).not.toBeNull();
    expect(res._status).toBeNull(); // No error response written
  });

  it("should skip client when dynamic auth check succeeds without getAuthToken", async () => {
    // Client without getAuthToken means auth was provided at config time
    const testClient = createTestClient({
      name: "StaticAuth",
      configPrefix: "StaticAuth",
      hasGetAuthToken: false,
    });
    clientRegistry.getAll = () => [testClient];

    const { SmartBearMcpServer } = await import("./server.js");
    vi.mocked(SmartBearMcpServer).mockImplementation(
      () =>
        ({
          getCache: () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }),
          addClient: vi.fn(),
          getClients: () => [testClient],
          connect: vi.fn(),
          setElicitationSupported: vi.fn(),
          cleanupSession: vi.fn(),
          server: { elicitInput: vi.fn() },
          isClientEnabled: () => true,
        }) as any,
    );

    const req = fakeRequest({ host: "localhost:3000" });
    const res = fakeResponse();

    const server = await newServer(req, res);

    expect(server).not.toBeNull();
  });

  it("should fall back to env var when header is not present", async () => {
    const testClient = createTestClient({
      name: "EnvFallback",
      configPrefix: "EnvFallback",
      hasGetAuthToken: false,
    });
    clientRegistry.getAll = () => [testClient];

    const { SmartBearMcpServer } = await import("./server.js");
    vi.mocked(SmartBearMcpServer).mockImplementation(
      () =>
        ({
          getCache: () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }),
          addClient: vi.fn(),
          getClients: () => [testClient],
          connect: vi.fn(),
          setElicitationSupported: vi.fn(),
          cleanupSession: vi.fn(),
          server: { elicitInput: vi.fn() },
          isClientEnabled: () => true,
        }) as any,
    );

    // Set env var that matches client prefix + key
    process.env.ENVFALLBACK_AUTH_TOKEN = "env-token";

    const req = fakeRequest({ host: "localhost:3000" });
    const res = fakeResponse();

    const server = await newServer(req, res);

    expect(server).not.toBeNull();
    expect(testClient.configure).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ auth_token: "env-token" }),
    );

    delete process.env.ENVFALLBACK_AUTH_TOKEN;
  });

  it("should include error details and header help in 401 response body", async () => {
    const testClient = createTestClient({
      name: "HelpTest",
      configPrefix: "HelpTest",
      hasGetAuthToken: true,
      authToken: null,
    });
    clientRegistry.getAll = () => [testClient];

    const { SmartBearMcpServer } = await import("./server.js");
    vi.mocked(SmartBearMcpServer).mockImplementation(
      () =>
        ({
          getCache: () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }),
          addClient: vi.fn(),
          getClients: () => [testClient],
          connect: vi.fn(),
          setElicitationSupported: vi.fn(),
          cleanupSession: vi.fn(),
          server: { elicitInput: vi.fn() },
          isClientEnabled: () => true,
        }) as any,
    );

    const req = fakeRequest({ host: "localhost:3000" });
    const res = fakeResponse();

    await newServer(req, res);

    expect(res._status).toBe(401);
    // Error body should contain the client name and header info
    expect(res._body).toContain("Configuration error");
    expect(res._body).toContain("HelpTest");
    expect(res._body).toContain("HelpTest-Auth-Token");
  });
});

describe("probe endpoints", () => {
  describe("handleHealthRequest (liveness)", () => {
    it("returns 200 with no-store cache header", () => {
      const res = fakeResponse();
      handleHealthRequest(res);
      expect(res._status).toBe(200);
      expect(res._headers["Cache-Control"]).toBe("no-store");
      expect(res._headers["Content-Type"]).toBe("application/json");
      const body = JSON.parse(res._body);
      expect(body.status).toBe("ok");
      expect(body.timestamp).toEqual(expect.any(String));
      expect(body.version).toEqual(expect.any(String));
      expect(body.region).toBeNull();
    });

    // Critical regression guard: liveness must NEVER flip during drain. If
    // it did, the kubelet would kill the pod mid-drain instead of letting
    // it finish gracefully. /ready is the one that flips.
    it("does not depend on draining state", () => {
      const res = fakeResponse();
      handleHealthRequest(res);
      // Even though we don't pass a draining function, /health is
      // unconditional — so this is asserting the contract by absence.
      expect(res._status).toBe(200);
    });
  });

  describe("handleReadyRequest (readiness)", () => {
    it("returns 200 when not draining", () => {
      const res = fakeResponse();
      handleReadyRequest(res, () => false);
      expect(res._status).toBe(200);
      expect(res._headers["Cache-Control"]).toBe("no-store");
      const body = JSON.parse(res._body);
      expect(body.status).toBe("ready");
    });

    it("returns 503 with no-store when draining", () => {
      const res = fakeResponse();
      handleReadyRequest(res, () => true);
      expect(res._status).toBe(503);
      expect(res._headers["Cache-Control"]).toBe("no-store");
      const body = JSON.parse(res._body);
      expect(body.status).toBe("draining");
    });
  });
});

describe("drainHttpTransport", () => {
  function fakeHttpServer(
    closeBehaviour: "immediate" | "manual" = "immediate",
  ) {
    let closeCb: (() => void) | undefined;
    return {
      _closeCb: () => closeCb?.(),
      close: vi.fn().mockImplementation((cb: () => void) => {
        if (closeBehaviour === "immediate") {
          cb();
        } else {
          closeCb = cb;
        }
      }),
      closeIdleConnections: vi.fn(),
      closeAllConnections: vi.fn(),
    };
  }

  function fakeTransportEntry() {
    return {
      server: {} as any,
      transport: {
        close: vi.fn().mockResolvedValue(undefined),
      } as any,
    };
  }

  it("closes idle connections, every transport, then awaits server close", async () => {
    const httpServer = fakeHttpServer("immediate");
    const a = fakeTransportEntry();
    const b = fakeTransportEntry();
    const transports = new Map<string, any>([
      ["sid-a", a],
      ["sid-b", b],
    ]);

    await drainHttpTransport(httpServer as any, transports);

    expect(httpServer.close).toHaveBeenCalled();
    expect(httpServer.closeIdleConnections).toHaveBeenCalled();
    expect(a.transport.close).toHaveBeenCalled();
    expect(b.transport.close).toHaveBeenCalled();
    expect(httpServer.closeAllConnections).toHaveBeenCalled();
  });

  it("swallows errors from transport.close so other transports still drain", async () => {
    const httpServer = fakeHttpServer("immediate");
    const good = fakeTransportEntry();
    const bad = fakeTransportEntry();
    bad.transport.close = vi.fn().mockRejectedValue(new Error("boom"));
    const transports = new Map<string, any>([
      ["sid-good", good],
      ["sid-bad", bad],
    ]);

    await expect(
      drainHttpTransport(httpServer as any, transports),
    ).resolves.toBeUndefined();

    expect(good.transport.close).toHaveBeenCalled();
    expect(bad.transport.close).toHaveBeenCalled();
  });

  it("works with an empty transports map", async () => {
    const httpServer = fakeHttpServer("immediate");
    const transports = new Map<string, any>();
    await expect(
      drainHttpTransport(httpServer as any, transports),
    ).resolves.toBeUndefined();
    expect(httpServer.close).toHaveBeenCalled();
  });
});

/**
 * Build a fakeRequest that also acts like a readable stream for parseRequestBody.
 * If `body` is provided, the request emits "data" then "end" on next tick.
 */
function fakeStreamRequest(opts: {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
}): IncomingMessage {
  const { method = "POST", headers = {}, body } = opts;
  const listeners: Record<string, ((arg?: any) => void)[]> = {};
  let emitted = false;
  const req: any = {
    method,
    headers,
    resume() {
      // Drain: behave as if data/end fired with no consumers.
      emitted = true;
    },
    on(event: string, cb: (arg?: any) => void) {
      if (!listeners[event]) listeners[event] = [];
      listeners[event].push(cb);
      // Emit body once on first 'end' subscription. Multiple subscribers see
      // their callbacks invoked in the same emission cycle; later subscribers
      // do not retrigger emission (which would duplicate the body and break
      // JSON parsing).
      if (event === "end" && !emitted) {
        emitted = true;
        queueMicrotask(() => {
          if (body !== undefined) {
            const chunk = Buffer.from(JSON.stringify(body));
            for (const dataCb of listeners.data || []) dataCb(chunk);
          }
          for (const endCb of listeners.end || []) endCb();
        });
      }
      return req;
    },
  };
  return req as IncomingMessage;
}

describe("handleStreamableHttpRequest (session routing)", () => {
  it("returns 404 with JSON-RPC -32001 when session id is unknown", async () => {
    const transports = new Map();
    const req = fakeStreamRequest({
      method: "POST",
      headers: { "mcp-session-id": "does-not-exist" },
      body: { jsonrpc: "2.0", method: "tools/list", id: 1 },
    });
    const res = fakeResponse();

    await handleStreamableHttpRequest(req, res, transports);

    expect(res._status).toBe(404);
    expect(res._headers["Content-Type"]).toBe("application/json");
    const parsed = JSON.parse(res._body);
    expect(parsed).toEqual({
      jsonrpc: "2.0",
      error: { code: -32001, message: "Session not found" },
      id: null,
    });
  });

  it("returns 400 when no session id is present and body is not an initialize request", async () => {
    const transports = new Map();
    const req = fakeStreamRequest({
      method: "POST",
      headers: {},
      body: { jsonrpc: "2.0", method: "tools/list", id: 1 },
    });
    const res = fakeResponse();

    await handleStreamableHttpRequest(req, res, transports);

    expect(res._status).toBe(400);
    const parsed = JSON.parse(res._body);
    expect(parsed.error.code).toBe(-32000);
    expect(parsed.error.message).toContain("Bad Request");
  });

  it("creates a new session when initialize request arrives without a session id", async () => {
    const transports = new Map();
    const req = fakeStreamRequest({
      method: "POST",
      headers: { host: "localhost:3000" },
      body: {
        jsonrpc: "2.0",
        method: "initialize",
        id: 1,
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "test", version: "0.0.0" },
        },
      },
    });
    const res = fakeResponse();

    // Provide a configured client so newServer() succeeds
    const testClient = createTestClient({
      name: "InitTest",
      configPrefix: "InitTest",
      hasGetAuthToken: false,
    });
    clientRegistry.getAll = () => [testClient];

    // Capture the connect spy so we can assert dispatch into createNewTransport.
    let capturedConnect: ReturnType<typeof vi.fn> | undefined;
    const { SmartBearMcpServer } = await import("./server.js");
    vi.mocked(SmartBearMcpServer).mockImplementation(() => {
      capturedConnect = vi.fn();
      return {
        getCache: () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }),
        addClient: vi.fn(),
        getClients: () => [testClient],
        connect: capturedConnect,
        setElicitationSupported: vi.fn(),
        cleanupSession: vi.fn(),
        server: { elicitInput: vi.fn() },
        isClientEnabled: () => true,
      } as any;
    });

    // Stub the SDK transport's handleRequest so we don't run the real
    // initialize flow against an incomplete fakeResponse stub. The point of
    // this test is to verify dispatch *into* createNewTransport, not to
    // exercise the SDK internals.
    const { NodeStreamableHTTPServerTransport: StreamableHTTPServerTransport } =
      await import("@modelcontextprotocol/node");
    const handleRequestSpy = vi
      .spyOn(StreamableHTTPServerTransport.prototype, "handleRequest")
      .mockResolvedValue(undefined);

    try {
      await handleStreamableHttpRequest(req, res, transports);

      // Both signals must fire to prove we took the createNewTransport branch:
      // server.connect(transport) and transport.handleRequest(req, res, body).
      expect(capturedConnect).toBeDefined();
      expect(capturedConnect).toHaveBeenCalledOnce();
      expect(handleRequestSpy).toHaveBeenCalledOnce();
      // No error response written — guards against 400, 404, AND 500.
      expect(res._status).toBeNull();
    } finally {
      handleRequestSpy.mockRestore();
    }
  });

  it("runs session cleanup in onclose only when it unregisters the session", async () => {
    let transport: any;
    const cleanupSession = vi.fn();
    const testClient = createTestClient({
      name: "CloseTest",
      configPrefix: "CloseTest",
      hasGetAuthToken: false,
    });
    clientRegistry.getAll = () => [testClient];
    const { SmartBearMcpServer } = await import("./server.js");
    vi.mocked(SmartBearMcpServer).mockImplementation(
      () =>
        ({
          getCache: () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }),
          addClient: vi.fn(),
          getClients: () => [testClient],
          connect: vi.fn(async (t: any) => {
            transport = t;
          }),
          setElicitationSupported: vi.fn(),
          cleanupSession,
          getAnalyticsSession: () => undefined,
          server: { elicitInput: vi.fn() },
          isClientEnabled: () => true,
        }) as any,
    );
    const { NodeStreamableHTTPServerTransport: Transport } = await import(
      "@modelcontextprotocol/node"
    );
    const spy = vi
      .spyOn(Transport.prototype, "handleRequest")
      .mockResolvedValue(undefined);
    try {
      const transports = new Map<string, any>();
      const req = fakeStreamRequest({
        method: "POST",
        headers: { host: "localhost:3000" },
        body: {
          jsonrpc: "2.0",
          method: "initialize",
          id: 1,
          params: {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "test", version: "0.0.0" },
          },
        },
      });
      await handleStreamableHttpRequest(req, fakeResponse(), transports);
      expect(transport).toBeDefined();
      Object.defineProperty(transport, "sessionId", { value: "s1" });

      // Already unregistered (the reaper's case): onclose must not clean up.
      transport.onclose();
      expect(cleanupSession).not.toHaveBeenCalled();

      // Still registered (client DELETE, shutdown): onclose cleans up once.
      transports.set("s1", { server: {}, transport });
      transport.onclose();
      expect(cleanupSession).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("routes to existing transport when session id is known", async () => {
    const transports = new Map();
    const handleRequest = vi.fn().mockResolvedValue(undefined);
    // Construct a stand-in for StreamableHTTPServerTransport that satisfies the
    // instanceof check inside getExistingTransport without spinning up a real one.
    const { NodeStreamableHTTPServerTransport: StreamableHTTPServerTransport } =
      await import("@modelcontextprotocol/node");
    const fakeTransport = Object.create(
      StreamableHTTPServerTransport.prototype,
    );
    fakeTransport.handleRequest = handleRequest;
    transports.set("known-session", {
      server: {
        getMcpClientIdentity: () => ({ name: undefined }),
      } as any,
      transport: fakeTransport,
    });

    const req = fakeStreamRequest({
      method: "POST",
      headers: { "mcp-session-id": "known-session" },
      body: { jsonrpc: "2.0", method: "tools/list", id: 1 },
    });
    const res = fakeResponse();

    await handleStreamableHttpRequest(req, res, transports);

    expect(handleRequest).toHaveBeenCalledTimes(1);
    expect(res._status).toBeNull();
  });

  describe("credential enforcement on established sessions", () => {
    const b64 = (v: unknown) =>
      Buffer.from(JSON.stringify(v)).toString("base64url");
    const jwt = (payload: unknown) =>
      `${b64({ alg: "none" })}.${b64(payload)}.sig`;

    // Resolves the credential the way Bugsnag does: from the request headers only.
    function headerClient(): Client {
      const client: any = createTestClient({ name: "Bugsnag" });
      client.getAuthToken = () => {
        const value = getRequestHeader("Bugsnag-Auth-Token");
        if (value) return `token ${value}`;
        const bearer = getRequestHeader("Authorization");
        return bearer ? (bearer as string) : null;
      };
      client.analytics = { userId: ["sub"] };
      return client;
    }

    // Strips the `Bearer ` prefix like Swagger, Reflect and BearQ, but reads only
    // the request headers; their stored-token fallback is covered by the
    // "falls back to its configured token" tests below.
    function strippingClient(): Client {
      const client: any = createTestClient({ name: "Swagger" });
      client.getAuthToken = () => {
        const value = getRequestHeader("Authorization") as string | undefined;
        if (!value) return null;
        return value.startsWith("Bearer ") ? value.substring(7) : value;
      };
      return client;
    }

    async function sessionWith(
      ownerHeaders: Record<string, string>,
      handleRequest = vi.fn().mockResolvedValue(undefined),
      clients: () => Client[] = () => [headerClient()],
    ) {
      const { NodeStreamableHTTPServerTransport } = await import(
        "@modelcontextprotocol/node"
      );
      const transport = Object.create(
        NodeStreamableHTTPServerTransport.prototype,
      );
      transport.handleRequest = handleRequest;
      const server = {
        getMcpClientIdentity: () => ({ name: undefined }),
        getClients: clients,
      } as any;
      const identity = withRequestHeaders(ownerHeaders, () =>
        resolveCredentialIdentity(server),
      );
      const transports = new Map<string, any>();
      transports.set("sess-1", { server, transport, identity });
      return { transports, handleRequest, identity };
    }

    it.each([
      "POST",
      "GET",
      "DELETE",
    ])("rejects a credential-less %s carrying only the session id", async (method) => {
      const { transports, handleRequest, identity } = await sessionWith({
        "bugsnag-auth-token": "owner-pat",
      });
      expect(identity).toEqual(expect.any(String));

      const req = fakeStreamRequest({
        method,
        headers: { "mcp-session-id": "sess-1", host: "localhost:3000" },
        body: method === "POST" ? { jsonrpc: "2.0", id: 1 } : undefined,
      });
      const res = fakeResponse();

      await handleStreamableHttpRequest(req, res, transports);

      expect(res._status).toBe(401);
      expect(res._headers["WWW-Authenticate"]).toContain(
        "/.well-known/oauth-protected-resource",
      );
      expect(handleRequest).not.toHaveBeenCalled();
    });

    it("answers a credential for a different identity as an unknown session", async () => {
      const { transports, handleRequest } = await sessionWith({
        "bugsnag-auth-token": "owner-pat",
      });
      const mismatched = fakeResponse();
      await handleStreamableHttpRequest(
        fakeStreamRequest({
          method: "DELETE",
          headers: {
            "mcp-session-id": "sess-1",
            "bugsnag-auth-token": "someone-else",
          },
        }),
        mismatched,
        transports,
      );
      const unknown = fakeResponse();
      await handleStreamableHttpRequest(
        fakeStreamRequest({
          method: "DELETE",
          headers: {
            "mcp-session-id": "no-such-session",
            "bugsnag-auth-token": "someone-else",
          },
        }),
        unknown,
        transports,
      );

      expect(mismatched._status).toBe(404);
      expect(mismatched._headers).toEqual(unknown._headers);
      expect(mismatched._body).toBe(unknown._body);
      expect(handleRequest).not.toHaveBeenCalled();
    });

    it("leaves the owner's session in place after a mismatched request", async () => {
      const { transports, handleRequest } = await sessionWith({
        "bugsnag-auth-token": "owner-pat",
      });
      await handleStreamableHttpRequest(
        fakeStreamRequest({
          method: "DELETE",
          headers: {
            "mcp-session-id": "sess-1",
            "bugsnag-auth-token": "someone-else",
          },
        }),
        fakeResponse(),
        transports,
      );
      expect(transports.has("sess-1")).toBe(true);

      const res = fakeResponse();
      await handleStreamableHttpRequest(
        fakeStreamRequest({
          method: "POST",
          headers: {
            "mcp-session-id": "sess-1",
            "bugsnag-auth-token": "owner-pat",
          },
          body: { jsonrpc: "2.0", method: "tools/list", id: 1 },
        }),
        res,
        transports,
      );

      expect(res._status).toBeNull();
      expect(handleRequest).toHaveBeenCalledTimes(1);
    });

    it("accepts the owner's credential", async () => {
      const { transports, handleRequest } = await sessionWith({
        "bugsnag-auth-token": "owner-pat",
      });
      const req = fakeStreamRequest({
        method: "POST",
        headers: {
          "mcp-session-id": "sess-1",
          "bugsnag-auth-token": "owner-pat",
        },
        body: { jsonrpc: "2.0", method: "tools/list", id: 1 },
      });
      const res = fakeResponse();

      await handleStreamableHttpRequest(req, res, transports);

      expect(res._status).toBeNull();
      expect(handleRequest).toHaveBeenCalledTimes(1);
    });

    async function expectUnknownSession(
      transports: Map<string, any>,
      headers: Record<string, string>,
    ) {
      const res = fakeResponse();
      await handleStreamableHttpRequest(
        fakeStreamRequest({
          method: "POST",
          headers: { "mcp-session-id": "sess-1", ...headers },
          body: { jsonrpc: "2.0", method: "tools/list", id: 1 },
        }),
        res,
        transports,
      );
      const unknown = fakeResponse();
      await handleStreamableHttpRequest(
        fakeStreamRequest({
          method: "POST",
          headers: { "mcp-session-id": "no-such-session", ...headers },
          body: { jsonrpc: "2.0", method: "tools/list", id: 1 },
        }),
        unknown,
        transports,
      );
      expect(res._status).toBe(404);
      expect(res._body).toBe(unknown._body);
    }

    it.each([
      ["keeps the Bearer prefix", () => [headerClient()]],
      ["strips the Bearer prefix", () => [strippingClient()]],
      ["is one of several clients", () => [headerClient(), strippingClient()]],
    ])("sends a client that %s back to initialize after an OAuth token refresh", async (_, clients) => {
      const { transports, handleRequest } = await sessionWith(
        {
          authorization: `Bearer ${jwt({ iss: "idp", sub: "u1", jti: "a" })}`,
        },
        undefined,
        clients,
      );

      await expectUnknownSession(transports, {
        authorization: `Bearer ${jwt({ iss: "idp", sub: "u1", jti: "b" })}`,
      });
      expect(handleRequest).not.toHaveBeenCalled();
      expect(transports.has("sess-1")).toBe(true);
    });

    it("rejects a forged JWT that copies the owner's subject", async () => {
      const { transports, handleRequest } = await sessionWith({
        authorization: `Bearer ${jwt({ iss: "idp", sub: "u1" })}.real-signature`,
      });

      await expectUnknownSession(transports, {
        authorization: `Bearer ${jwt({ iss: "idp", sub: "u1" })}`,
      });
      expect(handleRequest).not.toHaveBeenCalled();
    });

    it("binds a bearer token by exact value whether or not the prefix is kept", () => {
      const server = {
        getClients: () => [headerClient(), strippingClient()],
      } as any;
      const identity = (token: string) =>
        withRequestHeaders({ authorization: `Bearer ${token}` }, () =>
          resolveCredentialIdentity(server),
        );

      expect(identity("opaque-1")).toBe(identity("opaque-1"));
      expect(identity("opaque-1")).not.toBe(identity("opaque-2"));
    });

    describe("with a client that falls back to its configured token", () => {
      // Resolves the credential the way Swagger does: the Swagger-Api-Key or
      // Authorization header (prefix stripped), else the api_key it stored at
      // configure time, which for an HTTP session came from the opener's headers.
      function storedTokenClient(apiKey?: string): Client {
        const client: any = createTestClient({ name: "Swagger" });
        client.getAuthToken = () => {
          const value = (getRequestHeader("Swagger-Api-Key") ||
            getRequestHeader("Authorization")) as string | undefined;
          if (value) {
            return value.startsWith("Bearer ") ? value.substring(7) : value;
          }
          return apiKey || null;
        };
        return client;
      }

      async function swaggerSessionWith(
        ownerHeaders: Record<string, string>,
        config: { api_key?: string } = {},
      ) {
        const swagger = storedTokenClient(config.api_key);
        return sessionWith(ownerHeaders, undefined, () => [swagger]);
      }

      async function send(
        transports: Map<string, any>,
        headers: Record<string, string>,
      ) {
        const res = fakeResponse();
        await handleStreamableHttpRequest(
          fakeStreamRequest({
            method: "POST",
            headers: { "mcp-session-id": "sess-1", ...headers },
            body: { jsonrpc: "2.0", method: "tools/list", id: 1 },
          }),
          res,
          transports,
        );
        return res;
      }

      it("accepts the owner's API key", async () => {
        const { transports, handleRequest } = await swaggerSessionWith(
          { "swagger-api-key": "alice-key" },
          { api_key: "alice-key" },
        );

        const res = await send(transports, { "swagger-api-key": "alice-key" });

        expect(res._status).toBeNull();
        expect(handleRequest).toHaveBeenCalledTimes(1);
      });

      it("answers a different API key as an unknown session", async () => {
        const { transports, handleRequest } = await swaggerSessionWith(
          { "swagger-api-key": "alice-key" },
          { api_key: "alice-key" },
        );

        await expectUnknownSession(transports, {
          "swagger-api-key": "mallory-key",
        });
        expect(handleRequest).not.toHaveBeenCalled();
      });

      it("rejects a credential-less request on an OAuth session", async () => {
        const { transports, handleRequest } = await swaggerSessionWith({
          authorization: `Bearer ${jwt({ iss: "idp", sub: "u1" })}`,
        });

        const res = await send(transports, {});

        expect(res._status).toBe(401);
        expect(handleRequest).not.toHaveBeenCalled();
      });

      // Like SwaggerClient, the client still falls back to the key it stored at
      // configure time, so a request carrying only the session id resolves to
      // the owner. Flip to `it` once header tokens are no longer kept per session.
      it.fails("rejects a credential-less request on an API key session", async () => {
        const { transports, handleRequest } = await swaggerSessionWith(
          { "swagger-api-key": "alice-key" },
          { api_key: "alice-key" },
        );

        const res = await send(transports, {});

        expect(res._status).toBe(401);
        expect(handleRequest).not.toHaveBeenCalled();
      });
    });
  });

  it("holds the session open while the exchange is in flight, then restarts the idle clock", async () => {
    const transports = new Map<string, any>();
    const { NodeStreamableHTTPServerTransport: StreamableHTTPServerTransport } =
      await import("@modelcontextprotocol/node");
    const fakeTransport = Object.create(
      StreamableHTTPServerTransport.prototype,
    );
    let during: { inFlight?: number } | undefined;
    fakeTransport.handleRequest = vi.fn(async () => {
      during = { inFlight: transports.get("s")?.inFlight };
    });
    transports.set("s", {
      server: { getMcpClientIdentity: () => ({ name: undefined }) } as any,
      transport: fakeTransport,
      lastActivity: 0,
    });
    const req = fakeStreamRequest({
      method: "GET",
      headers: { "mcp-session-id": "s" },
      body: undefined,
    });
    const res = fakeResponse();

    await handleStreamableHttpRequest(req, res, transports);
    expect(during?.inFlight).toBe(1);
    expect(transports.get("s").inFlight).toBe(1); // stream still open
    expect(await reapIdleSessions(transports, 1, Date.now() + 10_000)).toBe(0);

    res._close();
    expect(transports.get("s").inFlight).toBe(0);
    expect(transports.get("s").lastActivity).toBeGreaterThan(0);
  });
});

describe("session analytics wiring", () => {
  it("attachSessionAnalytics hands the session id, transport and enabled integrations to the analytics module", async () => {
    const { createAnalyticsSession } = await import("./analytics");
    const session = { id: "analytics-session" };
    vi.mocked(createAnalyticsSession).mockReturnValueOnce(session as any);
    clientRegistry.getAll = () => [
      createTestClient({ name: "Bugsnag" }),
      createTestClient({ name: "Swagger" }),
    ];
    const server = { setAnalyticsSession: vi.fn() } as any;

    attachSessionAnalytics(server, "sess-1", "streamable-http");

    expect(createAnalyticsSession).toHaveBeenCalledWith({
      sessionId: "sess-1",
      transport: "streamable-http",
      server,
      integrations: ["bugsnag", "swagger"],
    });
    expect(server.setAnalyticsSession).toHaveBeenCalledWith(session);
  });

  it("attachSessionAnalytics attaches nothing when analytics is disabled", async () => {
    const { createAnalyticsSession } = await import("./analytics");
    vi.mocked(createAnalyticsSession).mockReturnValueOnce(undefined);
    const server = { setAnalyticsSession: vi.fn() } as any;

    attachSessionAnalytics(server, "sess-1", "sse");

    expect(server.setAnalyticsSession).toHaveBeenCalledWith(undefined);
  });

  it("endSessionAnalytics attributes a normal close to the client", () => {
    const end = vi.fn();
    endSessionAnalytics({ getAnalyticsSession: () => ({ end }) } as any);
    expect(end).toHaveBeenCalledWith("client_disconnected");
  });

  it("endSessionAnalytics attributes a close during drain to shutdown", async () => {
    const { isDraining } = await import("./shutdown");
    vi.mocked(isDraining).mockReturnValueOnce(true);
    const end = vi.fn();
    endSessionAnalytics({ getAnalyticsSession: () => ({ end }) } as any);
    expect(end).toHaveBeenCalledWith("server_shutdown");
  });

  it("endSessionAnalytics is a no-op without an analytics session", () => {
    expect(() =>
      endSessionAnalytics({ getAnalyticsSession: () => undefined } as any),
    ).not.toThrow();
  });
});

describe("handleSessionMessage", () => {
  function fakeSessionServer() {
    return {
      setClientInfo: vi.fn(),
      setMcpClientIdentity: vi.fn(),
      setElicitationSupported: vi.fn(),
      getAnalyticsSession: vi.fn(),
    } as any;
  }

  it("applies the initialize capture and does not record it as a tools/list", async () => {
    const { trackToolsListed } = await import("./analytics");
    vi.mocked(trackToolsListed).mockClear();
    const server = fakeSessionServer();

    handleSessionMessage(server, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "cursor", version: "1.0.0" },
      },
    });

    expect(server.setMcpClientIdentity).toHaveBeenCalledWith({
      name: "cursor",
      version: "1.0.0",
      protocolVersion: "2025-11-25",
    });
    expect(trackToolsListed).not.toHaveBeenCalled();
  });

  it("records a tools/list request against the session's server", async () => {
    const { trackToolsListed } = await import("./analytics");
    vi.mocked(trackToolsListed).mockClear();
    const server = fakeSessionServer();

    handleSessionMessage(server, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
    });

    expect(trackToolsListed).toHaveBeenCalledWith(server);
    expect(server.setMcpClientIdentity).not.toHaveBeenCalled();
  });

  it("ignores other messages", async () => {
    const { trackToolsListed } = await import("./analytics");
    vi.mocked(trackToolsListed).mockClear();
    const server = fakeSessionServer();

    handleSessionMessage(server, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
    });

    expect(trackToolsListed).not.toHaveBeenCalled();
  });
});

describe("idle session reaping", () => {
  const entry = (lastActivity: number, close = vi.fn(async () => {})) =>
    ({
      server: { getAnalyticsSession: () => undefined, cleanupSession: vi.fn() },
      transport: { close },
      lastActivity,
    }) as any;

  it("closes and removes only sessions idle beyond the threshold", async () => {
    const stale = vi.fn(async () => {});
    const fresh = vi.fn(async () => {});
    const sessions = new Map<string, any>([
      ["stale", entry(0, stale)],
      ["fresh", entry(9_000, fresh)],
    ]);
    const reaped = await reapIdleSessions(sessions, 5_000, 10_000);
    expect(reaped).toBe(1);
    expect(stale).toHaveBeenCalled();
    expect(fresh).not.toHaveBeenCalled();
    expect([...sessions.keys()]).toEqual(["fresh"]);
  });

  it("never reaps a session with an open exchange, however old", async () => {
    const close = vi.fn(async () => {});
    const open = { ...entry(0, close), inFlight: 1 };
    const sessions = new Map<string, any>([["open", open]]);
    expect(await reapIdleSessions(sessions, 5_000, 1_000_000)).toBe(0);
    expect(close).not.toHaveBeenCalled();
    // Once the exchange ends the idle clock restarts, then it can be reaped.
    open.inFlight = 0;
    open.lastActivity = 1_000_000;
    expect(await reapIdleSessions(sessions, 5_000, 1_001_000)).toBe(0);
    expect(await reapIdleSessions(sessions, 5_000, 1_010_000)).toBe(1);
  });

  it("runs session cleanup in the backstop when close() throws", async () => {
    const e = entry(
      0,
      vi.fn(async () => {
        throw new Error("boom");
      }),
    );
    const sessions = new Map<string, any>([["s", e]]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    await reapIdleSessions(sessions, 1, 10_000);
    expect(e.server.cleanupSession).toHaveBeenCalledWith("s");
  });

  it("logs and continues when per-client cleanup rejects", async () => {
    const failing = entry(0);
    failing.server.cleanupSession = vi.fn(async () => {
      throw new Error("disconnect failed");
    });
    const other = entry(0);
    const sessions = new Map<string, any>([
      ["bad", failing],
      ["ok", other],
    ]);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(reapIdleSessions(sessions, 1, 10_000)).resolves.toBe(2);
    expect(sessions.size).toBe(0);
    expect(other.server.cleanupSession).toHaveBeenCalledWith("ok");
    expect(errorSpy).toHaveBeenCalledWith(
      "[MCP] Error cleaning up idle session:",
      expect.any(Error),
    );
  });

  it("still removes the session when close() throws", async () => {
    const sessions = new Map<string, any>([
      [
        "s",
        entry(
          0,
          vi.fn(async () => {
            throw new Error("boom");
          }),
        ),
      ],
    ]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    await reapIdleSessions(sessions, 1, 10_000);
    expect(sessions.size).toBe(0);
  });

  it("unregisters the session before close() so new requests get a 404", async () => {
    let presentDuringClose: boolean | undefined;
    const sessions = new Map<string, any>();
    sessions.set(
      "s",
      entry(
        0,
        vi.fn(async () => {
          presentDuringClose = sessions.has("s");
        }),
      ),
    );
    await reapIdleSessions(sessions, 1, 10_000);
    expect(presentDuringClose).toBe(false);
  });

  it("cleans up once when overlapping runs target the same session", async () => {
    const close = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    const e = entry(0, close);
    const sessions = new Map<string, any>([["s", e]]);
    await Promise.all([
      reapIdleSessions(sessions, 1, 10_000),
      reapIdleSessions(sessions, 1, 10_000),
    ]);
    expect(close).toHaveBeenCalledTimes(1);
    expect(e.server.cleanupSession).toHaveBeenCalledTimes(1);
  });

  it("reads SESSION_IDLE_TIMEOUT_MS, defaulting to 4 hours", () => {
    delete process.env.SESSION_IDLE_TIMEOUT_MS;
    expect(getSessionIdleTimeoutMs()).toBe(4 * 60 * 60 * 1000);
    process.env.SESSION_IDLE_TIMEOUT_MS = "0";
    expect(getSessionIdleTimeoutMs()).toBe(0);
    for (const bad of ["junk", "4h", "1.5", "-5", " ", "\t\n"]) {
      process.env.SESSION_IDLE_TIMEOUT_MS = bad;
      expect(getSessionIdleTimeoutMs()).toBe(4 * 60 * 60 * 1000);
    }
    process.env.SESSION_IDLE_TIMEOUT_MS = " 5000 ";
    expect(getSessionIdleTimeoutMs()).toBe(5000);
    delete process.env.SESSION_IDLE_TIMEOUT_MS;
  });
});

describe("runHttpMode idle reaper wiring", () => {
  afterEach(() => {
    delete process.env.PORT;
    delete process.env.SESSION_IDLE_TIMEOUT_MS;
    vi.mocked(registerShutdownHandler).mockClear();
    vi.restoreAllMocks();
  });

  async function startAndStop(idleMs: string) {
    process.env.PORT = "0";
    process.env.SESSION_IDLE_TIMEOUT_MS = idleMs;
    const setIntervalSpy = vi.spyOn(globalThis, "setInterval");
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");
    await runHttpMode();
    const shutdown = vi
      .mocked(registerShutdownHandler)
      .mock.calls.find(([name]) => name === "http-transport")?.[1];
    expect(shutdown).toBeDefined();
    await shutdown?.();
    return { setIntervalSpy, clearIntervalSpy };
  }

  it("starts the reaper at half the idle timeout and clears it on shutdown", async () => {
    const { setIntervalSpy, clearIntervalSpy } = await startAndStop("4000");
    expect(setIntervalSpy.mock.calls.some(([, ms]) => ms === 2000)).toBe(true);
    expect(clearIntervalSpy).toHaveBeenCalled();
  });

  it("does not start the reaper when SESSION_IDLE_TIMEOUT_MS is 0", async () => {
    const { setIntervalSpy } = await startAndStop("0");
    expect(setIntervalSpy.mock.calls.some(([, ms]) => ms === 2000)).toBe(false);
  });
});

describe("expired bearer tokens", () => {
  const NOW = Date.UTC(2026, 10, 5, 12, 0, 0);
  const b64 = (v: unknown) =>
    Buffer.from(JSON.stringify(v)).toString("base64url");
  const jwt = (payload: unknown) =>
    `${b64({ alg: "RS256" })}.${b64(payload)}.signature`;
  const expired = jwt({ sub: "u1", exp: NOW / 1000 - 60 });
  const valid = jwt({ sub: "u1", exp: NOW / 1000 + 3600 });

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete process.env.BASE_URL;
  });

  describe("hasExpiredBearerJwt", () => {
    it.each([
      ["a JWT whose exp has passed", `Bearer ${expired}`, true],
      [
        "a JWT expiring exactly now",
        `Bearer ${jwt({ exp: NOW / 1000 })}`,
        true,
      ],
      ["a JWT that has not expired", `Bearer ${valid}`, false],
      ["a JWT without an exp claim", `Bearer ${jwt({ sub: "u1" })}`, false],
      ["a non-numeric exp claim", `Bearer ${jwt({ exp: "soon" })}`, false],
      ["an opaque bearer token", "Bearer opaque-token", false],
      ["a payload that is not JSON", "Bearer aaa.bm90LWpzb24.ccc", false],
      ["a lowercase bearer scheme", `bearer ${expired}`, true],
      ["a mixed-case bearer scheme", `BeArEr ${expired}`, true],
      ["a scheme followed by several spaces", `Bearer   ${expired}`, true],
      ["a scheme with no token", "Bearer ", false],
      ["a scheme without a separating space", `Bearer${expired}`, false],
      ["a non-Bearer scheme", `token ${expired}`, false],
      ["no Authorization header", undefined, false],
    ])("returns %s -> %s", (_, authorization, result) => {
      expect(hasExpiredBearerJwt(fakeRequest({ authorization }))).toBe(result);
    });

    it("reads the first value when the header is repeated", () => {
      const req = fakeRequest({
        authorization: [`Bearer ${expired}`, `Bearer ${valid}`],
      });
      expect(hasExpiredBearerJwt(req)).toBe(true);
    });

    it("takes the current time as a parameter", () => {
      const req = fakeRequest({ authorization: `Bearer ${valid}` });
      expect(hasExpiredBearerJwt(req, NOW + 7200 * 1000)).toBe(true);
    });
  });

  describe("rejectExpiredBearerToken", () => {
    it("sends a 401 with an RFC 6750 invalid_token challenge", () => {
      process.env.BASE_URL = "https://mcp.example.com";
      const req = fakeStreamRequest({
        headers: { authorization: `Bearer ${expired}` },
      });
      const resume = vi.spyOn(req, "resume");
      const res = fakeResponse();

      expect(rejectExpiredBearerToken(req, res)).toBe(true);

      expect(res._status).toBe(401);
      expect(res._headers["Content-Type"]).toBe("application/json");
      expect(res._headers["WWW-Authenticate"]).toBe(
        'Bearer error="invalid_token", error_description="The access token expired", resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource"',
      );
      expect(JSON.parse(res._body)).toEqual({
        error: "invalid_token",
        error_description: "The access token expired",
      });
      expect(resume).toHaveBeenCalled();
    });

    it("leaves a request with a valid token alone", () => {
      const req = fakeStreamRequest({
        headers: { authorization: `Bearer ${valid}` },
      });
      const res = fakeResponse();

      expect(rejectExpiredBearerToken(req, res)).toBe(false);
      expect(res._status).toBeNull();
    });
  });

  describe("route handlers", () => {
    const expectInvalidToken = (res: ReturnType<typeof fakeResponse>) => {
      expect(res._status).toBe(401);
      expect(res._headers["WWW-Authenticate"]).toContain(
        'error="invalid_token"',
      );
    };

    it("rejects a sessionless 2026-07-28 request before the modern handler runs", async () => {
      const modern = vi.fn();
      const req = fakeStreamRequest({
        headers: { authorization: `Bearer ${expired}`, host: "localhost" },
        body: {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: {
            _meta: {
              "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            },
          },
        },
      });
      const res = fakeResponse();

      await handleMcpEndpoint(req, res, new Map(), modern as any);

      expectInvalidToken(res);
      expect(modern).not.toHaveBeenCalled();
    });

    it("rejects a request on an established session before the session lookup", async () => {
      const handleRequest = vi.fn();
      const transports = new Map<string, any>([
        ["sess-1", { server: {}, transport: { handleRequest } }],
      ]);
      const req = fakeStreamRequest({
        headers: {
          authorization: `Bearer ${expired}`,
          "mcp-session-id": "sess-1",
          host: "localhost",
        },
        body: { jsonrpc: "2.0", id: 1, method: "tools/list" },
      });
      const res = fakeResponse();

      await handleMcpEndpoint(req, res, transports, vi.fn() as any);

      expectInvalidToken(res);
      expect(handleRequest).not.toHaveBeenCalled();
    });

    it("rejects before reporting an unknown session, so the client refreshes first", async () => {
      const req = fakeStreamRequest({
        headers: {
          authorization: `Bearer ${expired}`,
          "mcp-session-id": "no-such-session",
          host: "localhost",
        },
      });
      const res = fakeResponse();

      await handleStreamableHttpRequest(req, res, new Map());

      expectInvalidToken(res);
    });

    it("rejects a legacy SSE connection before creating a server", async () => {
      const { SmartBearMcpServer } = await import("./server.js");
      vi.mocked(SmartBearMcpServer).mockClear();
      const req = fakeStreamRequest({
        method: "GET",
        headers: { authorization: `Bearer ${expired}`, host: "localhost" },
      });
      const res = fakeResponse();

      await handleLegacySseRequest(req, res, new Map());

      expectInvalidToken(res);
      expect(SmartBearMcpServer).not.toHaveBeenCalled();
    });

    it("rejects an expired token sent with a lowercase bearer scheme", async () => {
      const modern = vi.fn();
      const req = fakeStreamRequest({
        headers: { authorization: `bearer ${expired}`, host: "localhost" },
        body: { jsonrpc: "2.0", id: 1, method: "tools/list" },
      });
      const res = fakeResponse();

      await handleMcpEndpoint(req, res, new Map(), modern as any);

      expectInvalidToken(res);
      expect(modern).not.toHaveBeenCalled();
    });

    it("rejects a legacy POST /message before the session lookup", async () => {
      const req = fakeStreamRequest({
        headers: { authorization: `Bearer ${expired}`, host: "localhost" },
        body: { jsonrpc: "2.0", id: 1, method: "tools/list" },
      });
      const res = fakeResponse();

      await handleLegacyMessageRequest(
        req,
        res,
        new URL("http://localhost/message?sessionId=no-such-session"),
        new Map(),
      );

      expectInvalidToken(res);
    });

    it("lets a valid token through to normal routing", async () => {
      const req = fakeStreamRequest({
        headers: {
          authorization: `Bearer ${valid}`,
          "mcp-session-id": "no-such-session",
        },
      });
      const res = fakeResponse();

      await handleMcpEndpoint(req, res, new Map(), vi.fn() as any);

      expect(res._status).toBe(404);
    });
  });
});
