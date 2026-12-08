import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { USER_AGENT } from "../common/info.js";
import {
  requestContextStorage,
  withRequestContext,
} from "../common/request-context";
import { ToolError } from "../common/tools.js";
import type {
  ErrorApiView,
  EventApiView,
  EventField,
  PivotApiView,
  Span,
  SpanGroup,
  TraceField,
} from "./client/api/api.js";
import type { BaseAPI } from "./client/api/base.js";
import type { CurrentUserAPI, ErrorAPI, Project } from "./client/api/index.js";
import type { ProjectAPI } from "./client/api/Project.js";
import { BugsnagClient } from "./client.js";
import {
  getMockCollaborator,
  getMockError,
  getMockEvent,
  getMockEventField,
  getMockOrganization,
  getMockProject,
  getMockRelease,
  getMockSpan,
  getMockSpanGroup,
  getMockTrace,
} from "./utils/factories.ts";

// Mock the dependencies
const mockCurrentUserAPI = {
  listUserOrganizations: vi.fn(),
  getOrganizationProjects: vi.fn(),
} satisfies Omit<CurrentUserAPI, keyof BaseAPI>;

const mockErrorAPI = {
  viewErrorOnProject: vi.fn(),
  listEventsOnProject: vi.fn(),
  viewEventById: vi.fn(),
  listProjectErrors: vi.fn(),
  listErrorEvents: vi.fn(),
  updateErrorOnProject: vi.fn(),
  getPivotValuesOnAnError: vi.fn(),
} satisfies Omit<ErrorAPI, keyof BaseAPI>;

const mockProjectAPI = {
  listProjectEventFields: vi.fn(),
  getProjectReleaseById: vi.fn(),
  listProjectReleaseGroups: vi.fn(),
  getReleaseGroup: vi.fn(),
  listBuildsInRelease: vi.fn(),
  getProjectNetworkGroupingRuleset: vi.fn(),
  updateProjectNetworkGroupingRuleset: vi.fn(),
  getProjectSpanGroup: vi.fn(),
  getProjectSpanGroupDistribution: vi.fn(),
  getProjectSpanGroupTimeline: vi.fn(),
  listProjectSpanGroups: vi.fn(),
  listProjectTraceFields: vi.fn(),
  listSpansBySpanGroupId: vi.fn(),
  listSpansByTraceId: vi.fn(),
  listProjectCollaborators: vi.fn(),
} satisfies Omit<ProjectAPI, keyof BaseAPI>;

const mockCache = {
  set: vi.fn(),
  get: vi.fn(),
  del: vi.fn(),
};

// BugsnagClient now holds a single module-level shared CacheService (see
// client.ts) instead of one per session, so this mock stands in for that one
// shared instance across every test.
vi.mock("../common/cache", () => ({
  CacheService: vi.fn().mockImplementation(() => mockCache),
}));

const cacheKeyNames = {
  ORG: "bugsnag_org",
  PROJECTS: "bugsnag_projects",
  PROJECT_EVENT_FIELDS: "bugsnag_project_event_fields",
  PROJECT_TRACE_FIELDS: "bugsnag_project_trace_fields",
};
const BUGSNAG_CACHE_TTL_SECONDS = 60;

// Resolves a logical cache key to the namespaced key the client actually uses.
// Note this delegates to the implementation, so it cannot prove the namespace
// is credential-scoped — see the "cache isolation" tests below for that.
function nsKey(client: BugsnagClient, key: string): string | undefined {
  return (client as any).cacheKey(key);
}

function configuredProjects(project: Project): Project[] {
  return [{ ...project, api_key: "test-project-key" }];
}

vi.mock("./client/api/CurrentUser.ts", () => ({
  CurrentUserAPI: vi.fn().mockImplementation(() => mockCurrentUserAPI),
}));

vi.mock("./client/api/Error.ts", () => ({
  ErrorAPI: vi.fn().mockImplementation(() => mockErrorAPI),
}));

vi.mock("./client/api/Project.ts", () => ({
  ProjectAPI: vi.fn().mockImplementation(() => mockProjectAPI),
}));

vi.mock("./client/api/configuration.ts", () => ({
  Configuration: vi.fn().mockImplementation((config) => config),
}));

vi.mock("./client/api/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./client/api/index.js")>();
  return {
    ...actual,
    ErrorUpdateRequest: {
      OperationEnum: {
        Fix: "fix",
        Ignore: "ignore",
        OverrideSeverity: "override_severity",
        Open: "open",
        Discard: "discard",
        Undiscard: "undiscard",
        Snooze: "snooze",
        LinkIssue: "link_issue",
        UnlinkIssue: "unlink_issue",
      },
    },
  };
});

vi.mock("../common/bugsnag.js", () => ({
  default: {
    notify: vi.fn(),
  },
}));

// Mock console methods to prevent noisy test output and allow verification
const mockConsole = {
  error: vi.fn(),
  warn: vi.fn(),
  log: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
};

// Store original console methods
const originalConsole = {
  error: console.error,
  warn: console.warn,
  log: console.log,
  info: console.info,
  debug: console.debug,
};

// Helper to create and configure a client
async function createConfiguredClient(
  authToken = "test-token",
  projectApiKey?: string,
  endpoint?: string,
): Promise<BugsnagClient> {
  const client = new BugsnagClient();
  const mockServer = { getCache: () => mockCache } as any;
  await client.configure(mockServer, {
    auth_token: authToken,
    project_api_key: projectApiKey,
    endpoint,
  });
  mockCache.get.mockClear();
  return client;
}

describe("BugsnagClient", () => {
  let client: BugsnagClient;
  let clientWithNoApiKey: BugsnagClient;

  beforeEach(async () => {
    vi.clearAllMocks();
    // Reset mock implementations to ensure no persistent return values affect tests
    mockCache.get.mockReset();
    mockCache.set.mockReset();
    mockCache.del.mockReset();

    // Mock console methods
    console.error = mockConsole.error;
    console.warn = mockConsole.warn;
    console.log = mockConsole.log;
    console.info = mockConsole.info;
    console.debug = mockConsole.debug;

    // Reset console mocks
    mockConsole.error.mockClear();
    mockConsole.warn.mockClear();
    mockConsole.log.mockClear();
    mockConsole.info.mockClear();
    mockConsole.debug.mockClear();
  });

  afterEach(() => {
    // Restore original console methods
    console.error = originalConsole.error;
    console.warn = originalConsole.warn;
    console.log = originalConsole.log;
    console.info = originalConsole.info;
    console.debug = originalConsole.debug;
  });

  describe("constructor", () => {
    it("should create client instance with proper dependencies", async () => {
      const client = new BugsnagClient();
      expect(client).toBeInstanceOf(BugsnagClient);
    });

    it("should configure endpoints correctly during construction", async () => {
      const { Configuration } = await import("./client/api/index.js");
      const MockedConfiguration = vi.mocked(Configuration);

      await createConfiguredClient("test-token", "00000hub-key");

      expect(MockedConfiguration).toHaveBeenCalledWith(
        expect.objectContaining({
          basePath: "https://api.bugsnag.smartbear.com",
          apiKey: expect.any(Function),
          headers: expect.objectContaining({
            "User-Agent": USER_AGENT,
            "Content-Type": "application/json",
            "X-Bugsnag-API": "true",
            "X-Version": "2",
          }),
        }),
      );

      // Verify the apiKey function returns the expected token
      const configCall = MockedConfiguration.mock.calls[0][0];
      const apiKeyFunc = configCall.apiKey as (name: string) => string;
      expect(apiKeyFunc("any")).toBe("token test-token");
    });

    it("should set project API key when provided", async () => {
      const client = await createConfiguredClient(
        "test-token",
        "test-project-key",
      );
      expect(client).toBeInstanceOf(BugsnagClient);
    });
  });

  describe("getAuthToken", () => {
    it("should return token from Bugsnag-Auth-Token header with 'token' prefix", async () => {
      const client = await createConfiguredClient("configured-token");
      const { requestContextStorage } = await import(
        "../common/request-context.js"
      );
      const result = requestContextStorage.run(
        { headers: { "Bugsnag-Auth-Token": "my-pat" } },
        () => client.getAuthToken(),
      );
      expect(result).toBe("token my-pat");
    });

    it("should strip existing 'token ' prefix from header value", async () => {
      const client = await createConfiguredClient("configured-token");
      const { requestContextStorage } = await import(
        "../common/request-context.js"
      );
      const result = requestContextStorage.run(
        { headers: { "Bugsnag-Auth-Token": "token already-prefixed" } },
        () => client.getAuthToken(),
      );
      expect(result).toBe("token already-prefixed");
    });

    it("should fall back to Authorization Bearer header for OAuth", async () => {
      const client = await createConfiguredClient();
      const { requestContextStorage } = await import(
        "../common/request-context.js"
      );
      const result = requestContextStorage.run(
        { headers: { authorization: "Bearer oauth-jwt-token" } },
        () => client.getAuthToken(),
      );
      expect(result).toBe("Bearer oauth-jwt-token");
    });

    it("should fall back to configured auth_token with 'token' prefix", async () => {
      const client = await createConfiguredClient("my-configured-pat");
      const { requestContextStorage } = await import(
        "../common/request-context.js"
      );
      const result = requestContextStorage.run({ headers: {} }, () =>
        client.getAuthToken(),
      );
      expect(result).toBe("token my-configured-pat");
    });

    describe("credentials presented while opening an HTTP session", () => {
      const configureInRequest = async (
        headers: Record<string, string>,
        authToken: string,
      ) => {
        const { requestContextStorage } = await import(
          "../common/request-context.js"
        );
        const client = new BugsnagClient();
        await requestContextStorage.run({ headers }, () =>
          client.configure({ getCache: () => mockCache } as any, {
            auth_token: authToken,
          }),
        );
        return { client, requestContextStorage };
      };

      afterEach(() => {
        vi.unstubAllEnvs();
      });

      it("should not be reused by a later request that carries no credential", async () => {
        const { client, requestContextStorage } = await configureInRequest(
          { "Bugsnag-Auth-Token": "session-owner-pat" },
          "session-owner-pat",
        );

        const result = requestContextStorage.run({ headers: {} }, () =>
          client.getAuthToken(),
        );
        expect(result).toBeNull();
      });

      it("should still serve a later request that presents its own credential", async () => {
        const { client, requestContextStorage } = await configureInRequest(
          { "Bugsnag-Auth-Token": "session-owner-pat" },
          "session-owner-pat",
        );

        const result = requestContextStorage.run(
          { headers: { "Bugsnag-Auth-Token": "session-owner-pat" } },
          () => client.getAuthToken(),
        );
        expect(result).toBe("token session-owner-pat");
      });

      it("should keep serving the operator's BUGSNAG_AUTH_TOKEN env token", async () => {
        vi.stubEnv("BUGSNAG_AUTH_TOKEN", "operator-pat");
        const { client, requestContextStorage } = await configureInRequest(
          {},
          "operator-pat",
        );

        const result = requestContextStorage.run({ headers: {} }, () =>
          client.getAuthToken(),
        );
        expect(result).toBe("token operator-pat");
      });
    });

    it("should return null when no auth is available", async () => {
      const client = new BugsnagClient();
      const mockServer = { getCache: () => mockCache } as any;
      await client.configure(mockServer, {} as any);
      const { requestContextStorage } = await import(
        "../common/request-context.js"
      );
      const result = requestContextStorage.run({ headers: {} }, () =>
        client.getAuthToken(),
      );
      expect(result).toBeNull();
    });

    it("should prefer Bugsnag-Auth-Token over Authorization header", async () => {
      const client = await createConfiguredClient("configured-token");
      const { requestContextStorage } = await import(
        "../common/request-context.js"
      );
      const result = requestContextStorage.run(
        {
          headers: {
            "Bugsnag-Auth-Token": "pat-value",
            authorization: "Bearer oauth-value",
          },
        },
        () => client.getAuthToken(),
      );
      expect(result).toBe("token pat-value");
    });

    it("should handle array header values", async () => {
      const client = await createConfiguredClient();
      const { requestContextStorage } = await import(
        "../common/request-context.js"
      );
      const result = requestContextStorage.run(
        { headers: { "Bugsnag-Auth-Token": ["first-token", "second-token"] } },
        () => client.getAuthToken(),
      );
      expect(result).toBe("token first-token");
    });
  });

  describe("getBearerToken", () => {
    it("should extract Bearer token from Authorization header", async () => {
      const client = await createConfiguredClient();
      const { requestContextStorage } = await import(
        "../common/request-context.js"
      );
      const result = requestContextStorage.run(
        { headers: { authorization: "Bearer my-jwt" } },
        () => client.getBearerToken(),
      );
      expect(result).toBe("Bearer my-jwt");
    });

    it("should add Bearer prefix when not present", async () => {
      const client = await createConfiguredClient();
      const { requestContextStorage } = await import(
        "../common/request-context.js"
      );
      const result = requestContextStorage.run(
        { headers: { authorization: "raw-token-value" } },
        () => client.getBearerToken(),
      );
      expect(result).toBe("Bearer raw-token-value");
    });

    it("should return null when no Authorization header", async () => {
      const client = await createConfiguredClient();
      const { requestContextStorage } = await import(
        "../common/request-context.js"
      );
      const result = requestContextStorage.run({ headers: {} }, () =>
        client.getBearerToken(),
      );
      expect(result).toBeNull();
    });

    it("should handle array Authorization header values", async () => {
      const client = await createConfiguredClient();
      const { requestContextStorage } = await import(
        "../common/request-context.js"
      );
      const result = requestContextStorage.run(
        {
          headers: {
            authorization: ["Bearer first", "Bearer second"],
          },
        },
        () => client.getBearerToken(),
      );
      expect(result).toBe("Bearer first");
    });
  });

  describe("getEndpoint method", () => {
    const client = new BugsnagClient();
    describe("without custom endpoint", () => {
      describe("with Hub API key (00000 prefix)", () => {
        it("should return Hub domain for api subdomain", async () => {
          const result = client.getEndpoint("api", "00000hub-key");
          expect(result).toBe("https://api.bugsnag.smartbear.com");
        });

        it("should return Hub domain for app subdomain", async () => {
          const result = client.getEndpoint("app", "00000test-key");
          expect(result).toBe("https://app.bugsnag.smartbear.com");
        });

        it("should return Hub domain for custom subdomain", async () => {
          const result = client.getEndpoint("custom", "00000key");
          expect(result).toBe("https://custom.bugsnag.smartbear.com");
        });

        it("should handle empty string after prefix", async () => {
          const result = client.getEndpoint("api", "00000");
          expect(result).toBe("https://api.bugsnag.smartbear.com");
        });
      });

      describe("with regular API key (non-Hub)", () => {
        it("should return Bugsnag domain for api subdomain", async () => {
          const result = client.getEndpoint("api", "regular-key");
          expect(result).toBe("https://api.bugsnag.com");
        });

        it("should return Bugsnag domain for app subdomain", async () => {
          const result = client.getEndpoint("app", "abc123def");
          expect(result).toBe("https://app.bugsnag.com");
        });

        it("should return Bugsnag domain for custom subdomain", async () => {
          const result = client.getEndpoint("custom", "test-key-123");
          expect(result).toBe("https://custom.bugsnag.com");
        });

        it("should handle API key with 00000 in middle", async () => {
          const result = client.getEndpoint("api", "key-00000-middle");
          expect(result).toBe("https://api.bugsnag.com");
        });
      });

      describe("without API key", () => {
        it("should return Bugsnag domain when API key is undefined", async () => {
          const result = client.getEndpoint("api", undefined);
          expect(result).toBe("https://api.bugsnag.com");
        });

        it("should return Bugsnag domain when API key is empty string", async () => {
          const result = client.getEndpoint("api", "");
          expect(result).toBe("https://api.bugsnag.com");
        });

        it("should return Bugsnag domain when API key is null", async () => {
          const result = client.getEndpoint("api", null as any);
          expect(result).toBe("https://api.bugsnag.com");
        });
      });
    });

    describe("with custom endpoint", () => {
      describe("Hub domain endpoints (always normalized)", () => {
        it("should normalize to HTTPS subdomain for exact hub domain match", async () => {
          const result = client.getEndpoint(
            "api",
            "00000key",
            "https://api.bugsnag.smartbear.com",
          );
          expect(result).toBe("https://api.bugsnag.smartbear.com");
        });

        it("should normalize to HTTPS subdomain regardless of input protocol", async () => {
          const result = client.getEndpoint(
            "api",
            "00000key",
            "http://app.bugsnag.smartbear.com",
          );
          expect(result).toBe("https://api.bugsnag.smartbear.com");
        });

        it("should normalize to HTTPS subdomain regardless of input subdomain", async () => {
          const result = client.getEndpoint(
            "app",
            "00000key",
            "https://api.bugsnag.smartbear.com",
          );
          expect(result).toBe("https://app.bugsnag.smartbear.com");
        });

        it("should normalize hub domain with port", async () => {
          const result = client.getEndpoint(
            "api",
            "00000key",
            "https://custom.bugsnag.smartbear.com:8080",
          );
          expect(result).toBe("https://api.bugsnag.smartbear.com");
        });

        it("should normalize hub domain with path", async () => {
          const result = client.getEndpoint(
            "api",
            "00000key",
            "https://custom.bugsnag.smartbear.com/path",
          );
          expect(result).toBe("https://api.bugsnag.smartbear.com");
        });

        it("should normalize complex subdomains to standard format", async () => {
          const result = client.getEndpoint(
            "api",
            "00000key",
            "https://staging.app.bugsnag.smartbear.com",
          );
          expect(result).toBe("https://api.bugsnag.smartbear.com");
        });
      });

      describe("Bugsnag domain endpoints (always normalized)", () => {
        it("should normalize to HTTPS subdomain for exact bugsnag domain match", async () => {
          const result = client.getEndpoint(
            "api",
            "regular-key",
            "https://api.bugsnag.com",
          );
          expect(result).toBe("https://api.bugsnag.com");
        });

        it("should normalize to HTTPS subdomain regardless of input protocol", async () => {
          const result = client.getEndpoint(
            "api",
            "regular-key",
            "http://app.bugsnag.com",
          );
          expect(result).toBe("https://api.bugsnag.com");
        });

        it("should normalize bugsnag domain with port", async () => {
          const result = client.getEndpoint(
            "app",
            "regular-key",
            "https://api.bugsnag.com:9000",
          );
          expect(result).toBe("https://app.bugsnag.com");
        });

        it("should normalize bugsnag domain with path", async () => {
          const result = client.getEndpoint(
            "app",
            "regular-key",
            "https://api.bugsnag.com/v2",
          );
          expect(result).toBe("https://app.bugsnag.com");
        });
      });

      describe("Custom domain endpoints (used as-is)", () => {
        it("should return custom endpoint exactly as provided", async () => {
          const customEndpoint = "https://custom.api.com";
          const result = client.getEndpoint("api", "00000key", customEndpoint);
          expect(result).toBe(customEndpoint);
        });

        it("should return custom endpoint as-is regardless of API key type", async () => {
          const customEndpoint = "https://my-custom-domain.com/api";
          const result = client.getEndpoint(
            "api",
            "regular-key",
            customEndpoint,
          );
          expect(result).toBe(customEndpoint);
        });

        it("should preserve custom domain with ports and paths", async () => {
          const customEndpoint = "https://bugsnag.example-corp.com:8443/api/v1";
          const result = client.getEndpoint("api", "00000key", customEndpoint);
          expect(result).toBe(customEndpoint);
        });

        it("should preserve custom domain with query parameters", async () => {
          const customEndpoint = "https://custom.domain.com/api?version=1";
          const result = client.getEndpoint("api", "00000key", customEndpoint);
          expect(result).toBe(customEndpoint);
        });

        it("should preserve custom domain with fragments", async () => {
          const customEndpoint = "https://custom.domain.com/api#section";
          const result = client.getEndpoint("api", "00000key", customEndpoint);
          expect(result).toBe(customEndpoint);
        });
      });

      // Regression coverage for HackerOne #4047802: a custom `endpoint`
      // (the Bugsnag-Endpoint header) was previously used verbatim as the
      // outbound request's base URL, letting a caller redirect server
      // requests to internal/cloud-metadata addresses.
      describe("SSRF protection on custom endpoints", () => {
        // These exercise the only path the reported exploit used: an HTTP
        // request supplying `endpoint` (e.g. via the Bugsnag-Endpoint
        // header), where `getRequestContext()` is active. See the "outside
        // a request context" tests below for the local/stdio case.
        describe("over HTTP (per-request, untrusted)", () => {
          const withHttpRequest = <T>(fn: () => T): T =>
            requestContextStorage.run({ headers: {} }, fn);

          it.each([
            "https://[::ffff:127.0.0.1]",
            "https://[::ffff:169.254.169.254]",
            "https://[::ffff:7f00:1]",
            "https://[::ffff:a9fe:a9fe]",
            "https://[0:0:0:0:0:ffff:7f00:1]",
            "https://[::ffff:0:127.0.0.1]",
            "https://[::127.0.0.1]",
            "https://[::7f00:1]",
            "https://[64:ff9b::169.254.169.254]",
            "https://[64:ff9b:1::a9fe:a9fe]",
            // 64:ff9b:1::/48 local-use NAT64 under /48, /56 and /64
            // translator prefixes (RFC 6052 layouts), all -> 169.254.169.254
            "https://[64:ff9b:1:a9fe:a9:fe00::]",
            "https://[64:ff9b:1:a9:fe:a9fe::]",
            "https://[64:ff9b:1:0:a9:fea9:fe00:0]",
            "https://[64:ff9b:1:0:7f:0:100:0]",
            "https://[::ffff:100.100.100.200]",
            "https://[::ffff:0.0.0.0]",
            "https://[0:0:0:0:0:0:0:1]",
            "https://[fe80::1]",
            "https://[fd00:ec2::254]",
            "https://[fd00:ec2:0:0:0:0:0:254]",
            "https://[fd20:ce::254]",
            "https://[::]",
            "https://localhost./",
            "https://foo.localhost",
            "https://kubernetes.default.svc.",
            "https://a.svc.",
            "https://metadata.google.internal",
            "https://100.100.100.200",
            "https://2130706433",
          ])("should reject bypass form %s", (endpoint) => {
            expect(() =>
              withHttpRequest(() =>
                client.getEndpoint("api", "00000key", endpoint),
              ),
            ).toThrow(/Unsafe Bugsnag endpoint/);
          });

          it("should reject the cloud metadata address", () => {
            expect(() =>
              withHttpRequest(() =>
                client.getEndpoint(
                  "api",
                  "00000key",
                  "https://169.254.169.254/latest/meta-data",
                ),
              ),
            ).toThrow(/loopback, link-local or metadata address/);
          });

          it("should reject loopback addresses", () => {
            expect(() =>
              withHttpRequest(() =>
                client.getEndpoint("api", "00000key", "https://127.0.0.1:3000"),
              ),
            ).toThrow(/loopback, link-local or metadata address/);
            expect(() =>
              withHttpRequest(() =>
                client.getEndpoint("api", "00000key", "https://[::1]:3000"),
              ),
            ).toThrow(/loopback or link-local address/);
            expect(() =>
              withHttpRequest(() =>
                client.getEndpoint("api", "00000key", "https://localhost:3000"),
              ),
            ).toThrow(/localhost is not allowed/);
          });

          it("should reject Kubernetes-internal hostnames", () => {
            expect(() =>
              withHttpRequest(() =>
                client.getEndpoint(
                  "api",
                  "00000key",
                  "https://kubernetes.default.svc",
                ),
              ),
            ).toThrow(/not an allowed destination/);
            expect(() =>
              withHttpRequest(() =>
                client.getEndpoint(
                  "api",
                  "00000key",
                  "https://some-service.namespace.svc.cluster.local",
                ),
              ),
            ).toThrow(/not an allowed destination/);
          });

          // On-premise Bugsnag installations can legitimately sit on a
          // private address or behind plain HTTP internally — this client
          // has no way to distinguish that from an internal pivot target,
          // so (unlike the addresses above) these are intentionally still
          // allowed. Operators who want to lock a deployment down to a
          // specific endpoint can use MCP_ALLOWED_ENDPOINTS (client-registry.ts).
          it("should still allow RFC1918 private addresses (on-premise installs)", () => {
            expect(
              withHttpRequest(() =>
                client.getEndpoint(
                  "api",
                  "00000key",
                  "https://192.168.1.100:8080",
                ),
              ),
            ).toBe("https://192.168.1.100:8080");
            expect(
              withHttpRequest(() =>
                client.getEndpoint("api", "00000key", "https://10.0.5.20"),
              ),
            ).toBe("https://10.0.5.20");
          });

          it.each([
            "https://[2001:db8::1]",
            "https://[::ffff:10.0.5.20]",
            "https://[64:ff9b::8.8.8.8]",
            // Ordinary private (ULA) IPv6, like RFC1918 for IPv4
            "https://[fd12:3456:789a::20]",
            "https://[fd00:ec2::253]",
          ])("should still allow non-loopback/non-metadata IPv6 %s", (endpoint) => {
            expect(
              withHttpRequest(() =>
                client.getEndpoint("api", "00000key", endpoint),
              ),
            ).toBe(endpoint);
          });

          it("should still allow plain HTTP on a public custom domain (on-premise installs)", () => {
            expect(
              withHttpRequest(() =>
                client.getEndpoint(
                  "api",
                  "00000key",
                  "http://bugsnag.example-corp.com",
                ),
              ),
            ).toBe("http://bugsnag.example-corp.com");
          });
        });

        // In HTTP mode configure() always runs inside a request context and
        // falls back to the operator's BUGSNAG_ENDPOINT env var when no
        // header is sent, so that trusted value must not be blocked.
        describe("over HTTP with the operator's BUGSNAG_ENDPOINT", () => {
          const withHttpRequest = <T>(fn: () => T): T =>
            requestContextStorage.run({ headers: {} }, fn);

          afterEach(() => {
            vi.unstubAllEnvs();
          });

          it("allows a loopback BUGSNAG_ENDPOINT inside an HTTP request context", () => {
            vi.stubEnv("BUGSNAG_ENDPOINT", "http://localhost");
            expect(
              withHttpRequest(() =>
                client.getEndpoint("api", "00000key", "http://localhost"),
              ),
            ).toBe("http://localhost");
          });

          it("allows a cluster-internal BUGSNAG_ENDPOINT inside an HTTP request context", () => {
            vi.stubEnv(
              "BUGSNAG_ENDPOINT",
              "http://bugsnag.ns.svc.cluster.local",
            );
            expect(
              withHttpRequest(() =>
                client.getEndpoint(
                  "api",
                  "00000key",
                  "http://bugsnag.ns.svc.cluster.local",
                ),
              ),
            ).toBe("http://bugsnag.ns.svc.cluster.local");
          });

          it("still rejects a caller-supplied unsafe endpoint on a different origin", () => {
            vi.stubEnv("BUGSNAG_ENDPOINT", "http://localhost");
            expect(() =>
              withHttpRequest(() =>
                client.getEndpoint("api", "00000key", "http://localhost:9000"),
              ),
            ).toThrow(/localhost is not allowed/);
            expect(() =>
              withHttpRequest(() =>
                client.getEndpoint(
                  "api",
                  "00000key",
                  "http://169.254.169.254/latest/meta-data",
                ),
              ),
            ).toThrow(/Unsafe Bugsnag endpoint/);
          });
        });

        // Outside a request context — stdio transport (local Claude
        // Desktop/VS Code/Claude Code usage), or an HTTP server's one-time
        // startup configuration from its own env vars — `endpoint` can only
        // come from the operator's own configuration, never a per-request
        // caller. There is no untrusted party to defend against here, so
        // none of the HTTP-path restrictions apply: a developer pointing
        // BUGSNAG_ENDPOINT at a local or internal Bugsnag instance keeps
        // working exactly as before this change.
        describe("outside a request context (local/stdio development)", () => {
          it("allows loopback endpoints", () => {
            expect(
              client.getEndpoint("api", "00000key", "http://localhost:3000"),
            ).toBe("http://localhost:3000");
            expect(
              client.getEndpoint("api", "00000key", "http://127.0.0.1:4000"),
            ).toBe("http://127.0.0.1:4000");
          });

          it("allows the cloud metadata address and Kubernetes-internal hostnames too", () => {
            // Nothing stops an operator's own env var from naming these;
            // only the untrusted per-request path is restricted.
            expect(
              client.getEndpoint("api", "00000key", "https://169.254.169.254/"),
            ).toBe("https://169.254.169.254/");
            expect(
              client.getEndpoint(
                "api",
                "00000key",
                "https://kubernetes.default.svc",
              ),
            ).toBe("https://kubernetes.default.svc");
          });
        });
      });

      describe("edge cases", () => {
        it("should handle malformed custom endpoints gracefully", async () => {
          // This should throw due to invalid URL, which is expected behavior
          expect(() => {
            client.getEndpoint("api", "00000key", "not-a-valid-url");
          }).toThrow();
        });

        it("should preserve custom endpoints with userinfo", async () => {
          const customEndpoint = "https://user:pass@custom.domain.com";
          const result = client.getEndpoint("api", "00000key", customEndpoint);
          expect(result).toBe(customEndpoint);
        });

        it("should normalize known domains even with userinfo", async () => {
          const result = client.getEndpoint(
            "api",
            "00000key",
            "https://user:pass@app.bugsnag.smartbear.com",
          );
          expect(result).toBe("https://api.bugsnag.smartbear.com");
        });
      });
    });

    describe("subdomain validation", () => {
      it("should handle empty subdomain", async () => {
        const result = client.getEndpoint("", "00000key");
        expect(result).toBe("https://.bugsnag.smartbear.com");
      });

      it("should handle subdomain with special characters", async () => {
        const result = client.getEndpoint("test-api_v2", "00000key");
        expect(result).toBe("https://test-api_v2.bugsnag.smartbear.com");
      });

      it("should handle numeric subdomain", async () => {
        const result = client.getEndpoint("v1", "regular-key");
        expect(result).toBe("https://v1.bugsnag.com");
      });

      it("should handle very long subdomains", async () => {
        const longSubdomain = "very-long-subdomain-name-with-many-characters";
        const result = client.getEndpoint(longSubdomain, "00000key");
        expect(result).toBe(`https://${longSubdomain}.bugsnag.smartbear.com`);
      });
    });
  });

  describe("static utility methods", () => {
    // Test static methods if they exist in the class
    it("should have proper class structure", async () => {
      const client = new BugsnagClient();

      // Verify the client has expected methods
      expect(typeof client.configure).toBe("function");
      expect(typeof client.registerTools).toBe("function");
      expect(typeof client.registerResources).toBe("function");
    });
  });

  describe("error handling", () => {
    it("should handle invalid tokens gracefully during construction", async () => {
      expect(() => {
        new BugsnagClient();
      }).not.toThrow();

      expect(() => {
        new BugsnagClient();
      }).not.toThrow();
    });

    it("should handle special characters in project API key", async () => {
      expect(() => {
        new BugsnagClient();
      }).not.toThrow();
    });
  });

  describe("configuration validation", () => {
    it("should pass correct authToken to Configuration", async () => {
      const { Configuration } = await import("./client/api/index.js");
      const MockedConfiguration = vi.mocked(Configuration);
      const testToken = "super-secret-token-123";

      await createConfiguredClient(testToken);

      expect(MockedConfiguration).toHaveBeenCalledWith(
        expect.objectContaining({
          apiKey: expect.any(Function),
        }),
      );

      // Verify the apiKey function returns the expected token
      const configCall = MockedConfiguration.mock.calls.find(
        (call) =>
          (call[0] as any).basePath === "https://api.bugsnag.com" &&
          typeof (call[0] as any).apiKey === "function",
      )?.[0];
      expect(configCall).toBeDefined();
      const apiKeyFunc = configCall?.apiKey as (name: string) => string;
      expect(apiKeyFunc("any")).toBe(`token ${testToken}`);
    });

    it("should include all required headers", async () => {
      const { Configuration } = await import("./client/api/index.js");
      const MockedConfiguration = vi.mocked(Configuration);

      await createConfiguredClient("test-token");

      const configCall = MockedConfiguration.mock.calls[0][0];
      expect(configCall?.headers).toEqual({
        "User-Agent": USER_AGENT,
        "Content-Type": "application/json",
        "X-Bugsnag-API": "true",
        "X-Version": "2",
      });
    });
  });

  describe("API client initialization", () => {
    it("should initialize all required API clients", async () => {
      const { CurrentUserAPI, ErrorAPI, ProjectAPI } = await import(
        "./client/api/index.js"
      );

      const MockedCurrentUserAPI = vi.mocked(CurrentUserAPI);
      const MockedErrorAPI = vi.mocked(ErrorAPI);
      const MockedProjectAPI = vi.mocked(ProjectAPI);

      // Clear previous calls from beforeEach and other tests
      MockedCurrentUserAPI.mockClear();
      MockedErrorAPI.mockClear();
      MockedProjectAPI.mockClear();

      await createConfiguredClient("test-token");

      expect(MockedCurrentUserAPI).toHaveBeenCalledOnce();
      expect(MockedErrorAPI).toHaveBeenCalledOnce();
      expect(MockedProjectAPI).toHaveBeenCalledOnce();
    });

    it("passes a redirect validator that blocks unsafe hops only during HTTP requests", async () => {
      const { Configuration } = await import("./client/api/index.js");
      const MockedConfiguration = vi.mocked(Configuration);
      MockedConfiguration.mockClear();

      await createConfiguredClient("test-token");

      const validateRequestUrl = MockedConfiguration.mock.calls[0][0]
        .validateRequestUrl as (url: URL) => void;
      expect(validateRequestUrl).toBeTypeOf("function");

      const metadata = new URL("http://169.254.169.254/latest/meta-data");
      const loopback = new URL("http://[::ffff:7f00:1]/");
      const publicHost = new URL("https://bugsnag.example-corp.com/x");

      requestContextStorage.run({ headers: {} }, () => {
        expect(() => validateRequestUrl(metadata)).toThrow(
          /Unsafe Bugsnag endpoint/,
        );
        expect(() => validateRequestUrl(loopback)).toThrow(
          /Unsafe Bugsnag endpoint/,
        );
        expect(() => validateRequestUrl(publicHost)).not.toThrow();
      });

      // Outside a request context (stdio / operator config) nothing is enforced.
      expect(() => validateRequestUrl(loopback)).not.toThrow();
    });

    it("lets the redirect validator follow hops within the operator's BUGSNAG_ENDPOINT during HTTP requests", async () => {
      vi.stubEnv("BUGSNAG_ENDPOINT", "http://localhost");
      try {
        const { Configuration } = await import("./client/api/index.js");
        const MockedConfiguration = vi.mocked(Configuration);
        MockedConfiguration.mockClear();

        await requestContextStorage.run({ headers: {} }, () =>
          new BugsnagClient().configure({} as any, {
            auth_token: "test-token",
            endpoint: "http://localhost",
          }),
        );

        const validateRequestUrl = MockedConfiguration.mock.calls[0][0]
          .validateRequestUrl as (url: URL) => void;

        requestContextStorage.run({ headers: {} }, () => {
          // Same origin as the operator's endpoint: allowed.
          expect(() =>
            validateRequestUrl(new URL("http://localhost/user/organizations")),
          ).not.toThrow();
          // Any other unsafe origin is still refused.
          expect(() =>
            validateRequestUrl(new URL("http://localhost:9000/")),
          ).toThrow(/Unsafe Bugsnag endpoint/);
          expect(() =>
            validateRequestUrl(new URL("http://169.254.169.254/")),
          ).toThrow(/Unsafe Bugsnag endpoint/);
        });
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it("uses the shared cache, namespaced by the caller's identity", async () => {
      const client = new BugsnagClient();

      await client.configure({} as any, {
        auth_token: "test-token",
      });

      // Cache should be used in getProjects
      mockCache.get.mockReturnValueOnce(null); // No cached org
      mockCache.get.mockReturnValueOnce(null); // No cached projects

      const mockOrg = getMockOrganization("org-1", "Test Org");
      const mockProjects = [getMockProject("proj-1", "Project 1")];
      mockCurrentUserAPI.listUserOrganizations.mockResolvedValue({
        body: [mockOrg],
      });
      mockCurrentUserAPI.getOrganizationProjects.mockResolvedValue({
        body: mockProjects,
      });

      await client.getProjects();

      expect(mockCache.set).toHaveBeenCalledWith(
        nsKey(client, "bugsnag_org"),
        mockOrg,
        BUGSNAG_CACHE_TTL_SECONDS,
      );
      expect(mockCache.set).toHaveBeenCalledWith(
        nsKey(client, "bugsnag_projects"),
        mockProjects,
        BUGSNAG_CACHE_TTL_SECONDS,
      );
    });

    // Namespacing is the ONLY thing separating accounts in the shared cache
    // (see the comment above getSharedCache in client.ts), so these cover the
    // ways two accounts could end up on one key.
    it("gives two accounts different cache keys even when they share a project API key", async () => {
      // A BugSnag project API key arrives in a caller-supplied request header
      // and ships inside customer apps, so it identifies nothing. If it were
      // the namespace, anyone who knows a project key could read that
      // project's org and full project list — every project's api_key with it.
      const accountA = new BugsnagClient();
      await accountA.configure({} as any, {
        auth_token: "token-a",
        project_api_key: "shared-project-key",
      });
      const accountB = new BugsnagClient();
      await accountB.configure({} as any, {
        auth_token: "token-b",
        project_api_key: "shared-project-key",
      });

      for (const key of Object.values(cacheKeyNames)) {
        expect(nsKey(accountA, key)).not.toEqual(nsKey(accountB, key));
      }
      expect(nsKey(accountA, "bugsnag_org")).not.toContain(
        "shared-project-key",
      );
    });

    it("gives the same token different cache keys on different API authorities", async () => {
      const defaultClient = new BugsnagClient();
      await defaultClient.configure({} as any, {
        auth_token: "shared-token",
        project_api_key: "default-project-key",
      });
      const hubClient = new BugsnagClient();
      await hubClient.configure({} as any, {
        auth_token: "shared-token",
        project_api_key: "00000-hub-project-key",
      });

      for (const key of Object.values(cacheKeyNames)) {
        expect(nsKey(defaultClient, key)).not.toEqual(nsKey(hubClient, key));
      }
    });

    it("uses the request project key before the configured project key", async () => {
      const client = new BugsnagClient();
      await client.configure({} as any, {
        auth_token: "test-token",
        project_api_key: "configured-project-key",
      });
      const configuredProject = getMockProject(
        "project-1",
        "Configured project",
        "configured-project-key",
      );
      const requestProject = getMockProject(
        "project-2",
        "Request project",
        "request-project-key",
      );
      mockCache.get.mockReturnValueOnce([configuredProject, requestProject]);

      const result = await withRequestContext(
        {
          headers: { "bugsnag-project-api-key": "request-project-key" },
        } as any,
        () => client.getCurrentProject(),
      );

      expect(result).toEqual(requestProject);
      expect(mockCache.get).toHaveBeenCalledWith(
        nsKey(client, "bugsnag_projects"),
      );
      expect(mockCache.set).not.toHaveBeenCalled();
    });

    it("falls back to the configured project key when the request has no project key", async () => {
      const client = new BugsnagClient();
      await client.configure({} as any, {
        auth_token: "test-token",
        project_api_key: "configured-project-key",
      });
      const configuredProject = getMockProject(
        "project-1",
        "Configured project",
        "configured-project-key",
      );
      mockCache.get.mockReturnValueOnce([configuredProject]);

      const result = await withRequestContext({ headers: {} } as any, () =>
        client.getCurrentProject(),
      );

      expect(result).toEqual(configuredProject);
    });

    it("rejects a request project key that switches API authority", async () => {
      const client = new BugsnagClient();
      await client.configure({} as any, {
        auth_token: "test-token",
        project_api_key: "configured-project-key",
      });

      await expect(
        withRequestContext(
          { headers: { "bugsnag-project-api-key": "00000-hub-key" } } as any,
          () => client.getCurrentProject(),
        ),
      ).rejects.toThrow(
        "Bugsnag-Project-Api-Key cannot switch the API authority",
      );
      expect(mockCache.get).not.toHaveBeenCalled();
    });

    it("keeps explicitly selected projects isolated between sessions", async () => {
      const projectA = getMockProject("project-a", "Project A");
      const projectB = getMockProject("project-b", "Project B");
      const sessionA = new BugsnagClient();
      const sessionB = new BugsnagClient();
      await sessionA.configure({} as any, { auth_token: "shared-token" });
      await sessionB.configure({} as any, { auth_token: "shared-token" });
      mockCache.get
        .mockReturnValueOnce([projectA, projectB])
        .mockReturnValueOnce([projectA, projectB]);

      await sessionA.getInputProject(projectA.id);
      await sessionB.getInputProject(projectB.id);

      expect(await sessionA.getCurrentProject()).toEqual(projectA);
      expect(await sessionB.getCurrentProject()).toEqual(projectB);
    });

    it("bypasses the cache entirely when there is no credential to namespace by", async () => {
      // Without a credential there is no identity, so an unauthenticated
      // caller must not read from — or populate — a shared bucket.
      const client = new BugsnagClient();
      await client.configure({} as any, {} as any);

      expect(nsKey(client, "bugsnag_org")).toBeUndefined();

      mockCache.get.mockClear();
      mockCache.set.mockClear();
      mockCurrentUserAPI.listUserOrganizations.mockResolvedValueOnce({
        body: [getMockOrganization("org-a", "Account A Org")],
      });
      await client.getOrganization();

      expect(mockCache.get).not.toHaveBeenCalled();
      expect(mockCache.set).not.toHaveBeenCalled();
    });

    it("resolves each request to its own namespace from that request's auth header", async () => {
      // Every session gets its own client (ClientRegistry.cloneClient), but in
      // HTTP mode the auth header is resent per request and wins over the
      // configured token — so the namespace must follow the header, not the
      // instance field.
      const client = new BugsnagClient();
      await client.configure({} as any, { auth_token: "token-b" });

      const orgA = getMockOrganization("org-a", "Account A Org");
      const namespaceForA = createHmac("sha256", "bugsnag-cache-ns")
        .update("https://api.bugsnag.com")
        .update("\0")
        .update("token token-a")
        .digest("hex")
        .slice(0, 32);

      mockCache.get.mockReturnValueOnce(orgA);
      const resultForAccountA = await withRequestContext(
        { headers: { "bugsnag-auth-token": "token-a" } } as any,
        () => client.getOrganization(),
      );

      expect(resultForAccountA).toEqual(orgA);
      expect(mockCache.get).toHaveBeenCalledWith(
        `tok:${namespaceForA}:bugsnag_org`,
      );
    });
  });

  describe("initialization", () => {
    it("should initialize with API key", async () => {
      const client = new BugsnagClient();

      await client.configure({ getCache: () => mockCache } as any, {
        auth_token: "test-token",
        project_api_key: "project-api-key",
      });

      expect(client.isConfigured()).toBe(true);
    });
    it("should initialize without project API key", async () => {
      const client = new BugsnagClient();

      await client.configure({ getCache: () => mockCache } as any, {
        auth_token: "test-token",
      });

      expect(client.isConfigured()).toBe(true);
    });
  });

  describe("API methods", async () => {
    beforeEach(async () => {
      client = await createConfiguredClient("test-token", "test-project-key");
    });

    describe("getProjects", () => {
      const mockOrg = getMockOrganization("org-1", "Test Org");
      const mockProjects = [getMockProject("proj-1", "Project 1")];

      it("should return cached projects when available", async () => {
        mockCache.get.mockReturnValue(mockProjects);

        const result = await client.getProjects();

        expect(mockCache.get).toHaveBeenCalledWith(
          nsKey(client, "bugsnag_projects"),
        );
        expect(result).toEqual(mockProjects);
      });

      it("should fetch projects from API when not cached", async () => {
        mockCache.get
          .mockReturnValueOnce(null) // First call for projects
          .mockReturnValueOnce(mockOrg); // Second call for org
        mockCurrentUserAPI.getOrganizationProjects.mockResolvedValue({
          body: mockProjects,
        });

        const result = await client.getProjects();

        expect(mockCurrentUserAPI.getOrganizationProjects).toHaveBeenCalledWith(
          "org-1",
        );
        expect(mockCache.set).toHaveBeenCalledWith(
          nsKey(client, "bugsnag_projects"),
          mockProjects,
          BUGSNAG_CACHE_TTL_SECONDS,
        );
        expect(result).toEqual(mockProjects);
      });

      it("should return empty array when no projects found", async () => {
        mockCache.get
          .mockReturnValueOnce(null) // First call for projects
          .mockReturnValueOnce(mockOrg); // Second call for org
        mockCurrentUserAPI.getOrganizationProjects.mockResolvedValue({
          body: [],
        });

        await expect(client.getProjects()).resolves.toEqual([]);
      });
    });

    describe("getEventById", () => {
      const mockOrgs = [getMockOrganization("org-1", "Test Org")];
      const mockProjects = [
        getMockProject("proj-1", "Project 1"),
        getMockProject("proj-2", "Project 2"),
      ];
      it("should find event across multiple projects", async () => {
        const mockEvent = getMockEvent("event-1");

        mockCache.get.mockReturnValueOnce(mockProjects);
        mockCache.get.mockReturnValueOnce(mockOrgs);
        mockCurrentUserAPI.getOrganizationProjects.mockResolvedValue({
          body: mockProjects,
        });
        mockErrorAPI.viewEventById
          .mockRejectedValueOnce(new Error("Not found")) // proj-1
          .mockResolvedValueOnce({ body: mockEvent }); // proj-2

        const result = await client.getEvent("event-1");

        expect(mockErrorAPI.viewEventById).toHaveBeenCalledWith(
          "proj-1",
          "event-1",
        );
        expect(mockErrorAPI.viewEventById).toHaveBeenCalledWith(
          "proj-2",
          "event-1",
        );
        expect(result).toEqual(mockEvent);
      });

      it("should return null when event not found in any project", async () => {
        mockCurrentUserAPI.listUserOrganizations.mockResolvedValue({
          body: mockOrgs,
        });
        mockCurrentUserAPI.getOrganizationProjects.mockResolvedValue({
          body: mockProjects,
        });
        mockErrorAPI.viewEventById.mockRejectedValue(new Error("Not found"));

        const result = await client.getEvent("event-1");

        expect(result).toBeNull();
      });
    });
  });

  describe("tool registration", () => {
    let registerToolsSpy: any;
    let getInputFunctionSpy: any;

    beforeEach(() => {
      registerToolsSpy = vi.fn();
      getInputFunctionSpy = vi.fn();
    });

    it("should register common tools", async () => {
      client.registerTools(registerToolsSpy, getInputFunctionSpy);

      const registeredTools = registerToolsSpy.mock.calls.map(
        (call: any) => call[0].title,
      );
      expect(registeredTools).toContain("Get Current Project");
      expect(registeredTools).toContain("List Projects");
      expect(registeredTools).toContain("Get Error");
      expect(registeredTools).toContain("Get Event");
      expect(registeredTools).toContain("Get Event Details From Dashboard URL");
      expect(registeredTools).toContain("List Project Errors");
      expect(registeredTools).toContain("Get Events on an Error");
      expect(registeredTools).toContain("List Project Event Filters");
      expect(registeredTools).toContain("Update Error");
      expect(registeredTools).toContain("Get Build");
      expect(registeredTools).toContain("List Releases");
      expect(registeredTools).toContain("Get Release");
      expect(registeredTools).toContain("List Span Groups");
      expect(registeredTools).toContain("Get Span Group");
      expect(registeredTools).toContain("List Spans");
      expect(registeredTools).toContain("Get Trace");
      expect(registeredTools).toContain("List Trace Fields");
      expect(registeredTools).toContain("Get Network Endpoint Groupings");
      expect(registeredTools).toContain("Set Network Endpoint Groupings");
      expect(registeredTools).toContain("List Project Collaborators");
      expect(registeredTools.length).toBe(20);
    });
  });

  describe("resource registration", () => {
    let registerResourcesSpy: any;

    beforeEach(() => {
      registerResourcesSpy = vi.fn();
    });

    it("should register event resource", async () => {
      await client.registerResources(registerResourcesSpy);

      expect(registerResourcesSpy).toHaveBeenCalledWith(
        {
          title: "Event",
          path: "{id}",
          description: "Retrieve a specific event by its ID.",
        },
        expect.any(Function),
      );
    });
  });

  describe("tool handlers", () => {
    let registerToolsSpy: any;
    let getInputFunctionSpy: any;

    beforeEach(async () => {
      registerToolsSpy = vi.fn();
      getInputFunctionSpy = vi.fn();

      client = await createConfiguredClient("test-token", "test-project-key");
      clientWithNoApiKey = await createConfiguredClient("test-token");
    });

    describe("Setting the current project", () => {
      it("should set the current project for the next tool if no API key is configured", async () => {
        const mockProject = getMockProject("proj-1", "Project 1");
        const mockEventFields = {
          "proj-1": [
            getMockEventField("error.status"),
            getMockEventField("user.email"),
            getMockEventField("event.since"),
          ],
        };
        const mockErrors = [getMockError("error-1")];

        mockCache.get
          .mockReturnValueOnce([mockProject])
          .mockReturnValueOnce(mockEventFields); // event fields
        mockErrorAPI.listProjectErrors.mockResolvedValue({
          body: mockErrors,
          totalCount: 1,
        });

        clientWithNoApiKey.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Errors",
        )[1];

        await toolHandler({
          projectId: "proj-1",
        });

        expect(mockCache.set).not.toHaveBeenCalled();

        // The subsequent call should get a current project and not throw if a project ID is not provided

        mockCache.get.mockReturnValueOnce(mockEventFields);
        mockErrorAPI.listProjectErrors.mockResolvedValue({
          body: mockErrors,
          totalCount: 1,
        });

        await toolHandler({});
      });
    });

    describe("List Projects tool handler", () => {
      it("should return all projects", async () => {
        const mockProjects = [getMockProject("proj-1", "Project 1")];
        mockCache.get.mockReturnValue(mockProjects);

        clientWithNoApiKey.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Projects",
        )[1];

        const result = await toolHandler({});

        const expectedResult = {
          data: mockProjects,
          count: 1,
        };
        expect(result.content[0].text).toBe(JSON.stringify(expectedResult));
      });

      it("should handle no projects found", async () => {
        mockCache.get.mockReturnValue([]);

        clientWithNoApiKey.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Projects",
        )[1];

        await expect(toolHandler({})).rejects.toThrow(
          "No BugSnag projects found for the current user.",
        );
      });

      it("should filter projects by API key parameter", async () => {
        const mockProjects = [
          getMockProject("proj-1", "Project 1", "key-1"),
          getMockProject("proj-2", "Project 2", "key-2"),
        ];
        mockCache.get.mockReturnValue(mockProjects);

        clientWithNoApiKey.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Projects",
        )[1];

        const result = await toolHandler({ apiKey: "key-2" });
        const expectedResult = {
          data: [mockProjects[1]],
          count: 1,
        };
        expect(result.content[0].text).toBe(JSON.stringify(expectedResult));
      });

      it("should filter projects by apiKey parameter - no match", async () => {
        const mockProjects = [getMockProject("proj-1", "Project 1", "key-1")];
        mockCache.get.mockReturnValue(mockProjects);

        clientWithNoApiKey.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Projects",
        )[1];

        const result = await toolHandler({ apiKey: "key-x" });
        const expectedResult = {
          data: [],
          count: 0,
        };
        expect(result.content[0].text).toBe(JSON.stringify(expectedResult));
      });
    });

    describe("Get Error tool handler", () => {
      const mockOrg = getMockOrganization("org-1", "Test Org", "test-org");
      const mockProject = getMockProject("proj-1", "Project 1", "my-project");
      const mockError = getMockError("error-1");

      const defaultQueryString =
        "?filters[error][][type]=eq&filters[error][][value]=error-1";

      it("should get error details with project from cache", async () => {
        const mockEvents: EventApiView[] = [
          {
            ...getMockEvent("event-1"),
            threads: [{ name: "thread-1" }], // Threads should be removed in response
          },
        ];
        const mockPivots: PivotApiView[] = [
          { name: "test-pivot", event_field_display_id: "test" },
        ];

        mockCache.get
          .mockReturnValueOnce(configuredProjects(mockProject))
          .mockReturnValueOnce(mockOrg);
        mockProjectAPI.listProjectEventFields.mockResolvedValue({
          body: [
            getMockEventField("error"),
            getMockEventField("error.status"),
            getMockEventField("user.email"),
            getMockEventField("event.since"),
          ],
        });
        mockErrorAPI.viewErrorOnProject.mockResolvedValue({
          body: mockError,
        });
        mockErrorAPI.listEventsOnProject.mockResolvedValue({
          body: mockEvents,
        });
        mockErrorAPI.getPivotValuesOnAnError.mockResolvedValue({
          body: mockPivots,
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Error",
        )[1];

        const result = await toolHandler({ errorId: "error-1" });

        expect(mockErrorAPI.viewErrorOnProject).toHaveBeenCalledWith(
          "proj-1",
          "error-1",
        );
        expect(result.content[0].text).toBe(
          JSON.stringify({
            error_details: mockError,
            latest_event: getMockEvent("event-1"),
            pivots: mockPivots,
            url: `https://app.bugsnag.com/${mockOrg.slug}/${mockProject.slug}/errors/error-1${encodeURI(defaultQueryString)}`,
          }),
        );
      });

      it("should get error details without any latest events or pivots", async () => {
        mockCache.get
          .mockReturnValueOnce(configuredProjects(mockProject))
          .mockReturnValueOnce(mockOrg);
        mockProjectAPI.listProjectEventFields.mockResolvedValue({
          body: [
            getMockEventField("error"),
            getMockEventField("error.status"),
            getMockEventField("user.email"),
            getMockEventField("event.since"),
          ],
        });
        mockErrorAPI.viewErrorOnProject.mockResolvedValue({
          body: mockError,
        });
        mockErrorAPI.listEventsOnProject.mockResolvedValue({
          body: [],
        });
        mockErrorAPI.getPivotValuesOnAnError.mockResolvedValue({
          body: [],
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Error",
        )[1];

        const result = await toolHandler({ errorId: "error-1" });

        expect(mockErrorAPI.viewErrorOnProject).toHaveBeenCalledWith(
          "proj-1",
          "error-1",
        );
        expect(result.content[0].text).toBe(
          JSON.stringify({
            error_details: mockError,
            latest_event: null,
            pivots: [],
            url: `https://app.bugsnag.com/${mockOrg.slug}/${mockProject.slug}/errors/error-1${encodeURI(defaultQueryString)}`,
          }),
        );
      });

      it("should throw when error ID does not exist", async () => {
        mockCache.get
          .mockReturnValueOnce(configuredProjects(mockProject))
          .mockReturnValueOnce(mockOrg);
        mockErrorAPI.viewErrorOnProject.mockResolvedValue({ body: null });
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Error",
        )[1];
        await expect(
          toolHandler({ errorId: "non-existent-id" }),
        ).rejects.toThrow(
          "Error with ID non-existent-id not found in project proj-1.",
        );
      });
    });

    describe("Get Event Details tool handler", () => {
      it("should get event details from ID", async () => {
        const mockProjects = [
          getMockProject("proj-1", "My Project", undefined, {
            slug: "my-project",
          }),
        ];
        const mockEvent = getMockEvent("event-1");

        mockCache.get.mockReturnValue(mockProjects);

        mockErrorAPI.viewEventById.mockResolvedValue({ body: mockEvent });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Event",
        )[1];

        const result = await toolHandler({
          projectId: "proj-1",
          eventId: "event-1",
        });

        expect(mockErrorAPI.viewEventById).toHaveBeenCalledWith(
          "proj-1",
          "event-1",
        );
        expect(result.content[0].text).toBe(JSON.stringify(mockEvent));
      });
    });

    describe("Get Event Details From Dashboard URL tool handler", () => {
      it("should get event details from dashboard URL", async () => {
        const mockProjects = [
          getMockProject("proj-1", "My Project", undefined, {
            slug: "my-project",
          }),
        ];
        const mockEvent = getMockEvent("event-1");

        mockCache.get.mockReturnValue(mockProjects);

        mockErrorAPI.viewEventById.mockResolvedValue({ body: mockEvent });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) =>
            call[0].title === "Get Event Details From Dashboard URL",
        )[1];

        const result = await toolHandler({
          link: "https://app.bugsnag.com/my-org/my-project/errors/error-123?event_id=event-1",
        });

        expect(mockErrorAPI.viewEventById).toHaveBeenCalledWith(
          "proj-1",
          "event-1",
        );
        expect(result.content[0].text).toBe(JSON.stringify(mockEvent));
      });

      it("should throw error when link is invalid", async () => {
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) =>
            call[0].title === "Get Event Details From Dashboard URL",
        )[1];

        await expect(toolHandler({ link: "invalid-url" })).rejects.toThrow();
      });

      it("should throw error when project not found", async () => {
        mockCache.get.mockReturnValue([
          getMockProject("proj-1", "Other Project", "other-project"),
        ]);

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) =>
            call[0].title === "Get Event Details From Dashboard URL",
        )[1];

        await expect(
          toolHandler({
            link: "https://app.bugsnag.com/my-org/my-project/errors/error-123?event_id=event-1",
          }),
        ).rejects.toThrow("Project with the specified slug not found.");
      });

      it("should throw error when URL is missing required parameters", async () => {
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) =>
            call[0].title === "Get Event Details From Dashboard URL",
        )[1];

        await expect(
          toolHandler({
            link: "https://app.bugsnag.com/my-org/my-project/errors/error-123", // Missing event_id
          }),
        ).rejects.toThrow(
          "Both projectSlug and eventId must be present in the link",
        );
      });
    });

    describe("List Project Errors tool handler", () => {
      const mockProject = getMockProject("proj-1", "Project 1");

      it("should list project errors with supplied parameters", async () => {
        const mockEventFields: Record<string, EventField[]> = {
          "proj-1": [
            getMockEventField("error.status"),
            getMockEventField("user.email"),
            getMockEventField("event.since"),
          ],
        };
        const mockErrors: ErrorApiView[] = [
          { id: "error-1", message: "Test error" },
        ];
        const filters = {
          "error.status": [{ type: "eq" as const, value: "for_review" }],
          "event.since": [{ type: "eq", value: "7d" }],
        };

        mockCache.get
          .mockReturnValueOnce(configuredProjects(mockProject)) // projects
          .mockReturnValueOnce(mockEventFields); // event fields
        mockErrorAPI.listProjectErrors.mockResolvedValue({
          body: mockErrors,
          totalCount: 1,
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Errors",
        )[1];

        const result = await toolHandler({
          filters,
          sort: "last_seen",
          direction: "desc",
          perPage: 50,
        });

        expect(mockErrorAPI.listProjectErrors).toHaveBeenCalledWith(
          "proj-1",
          null,
          "last_seen",
          "desc",
          50,
          filters,
          undefined,
        );
        const expectedResult = {
          data: mockErrors,
          data_count: 1,
          total_count: 1,
        };
        expect(result.content[0].text).toBe(JSON.stringify(expectedResult));
      });

      it("should use default filters when not specified", async () => {
        const mockEventFields: Record<string, EventField[]> = {
          "proj-1": [
            getMockEventField("error.status"),
            getMockEventField("user.email"),
            getMockEventField("event.since"),
          ],
        };
        const mockErrors: ErrorApiView[] = [
          { id: "error-1", message: "Test error" },
        ];
        const defaultFilters = {
          "error.status": [{ type: "eq" as const, value: "open" }],
          "event.since": [{ type: "eq", value: "30d" }],
        };

        mockCache.get
          .mockReturnValueOnce(configuredProjects(mockProject)) // projects
          .mockReturnValueOnce(mockEventFields); // event fields
        mockErrorAPI.listProjectErrors.mockResolvedValue({
          body: mockErrors,
          totalCount: 3,
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Errors",
        )[1];

        const defaultFilterResult = await toolHandler({
          sort: "last_seen",
          direction: "desc",
          perPage: 50,
        });

        expect(mockErrorAPI.listProjectErrors).toHaveBeenCalledWith(
          "proj-1",
          null,
          "last_seen",
          "desc",
          50,
          defaultFilters,
          undefined,
        );
        const expectedResult = {
          data: mockErrors,
          data_count: 1,
          total_count: 3,
        };
        expect(defaultFilterResult.content[0].text).toBe(
          JSON.stringify(expectedResult),
        );
      });

      it("should validate filter keys against cached event fields", async () => {
        const mockEventFields: Record<string, EventField[]> = {
          "proj-1": [
            getMockEventField("error.status"),
            getMockEventField("event.since"),
          ],
        };
        const filters = {
          "invalid.field": [{ type: "eq" as const, value: "test" }],
        };

        mockCache.get
          .mockReturnValueOnce(configuredProjects(mockProject))
          .mockReturnValueOnce(mockEventFields);

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Errors",
        )[1];

        await expect(toolHandler({ filters })).rejects.toThrow(
          "Invalid filter key: invalid.field",
        );
      });

      it("should throw error when no project ID available", async () => {
        mockCache.get.mockReturnValueOnce(null);

        clientWithNoApiKey.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Errors",
        )[1];

        await expect(toolHandler({ projectId: "no-match" })).rejects.toThrow(
          "Project with ID no-match not found.",
        );
      });
    });

    describe("Get Events on an Error tool handler", () => {
      const mockProject = getMockProject("proj-1", "Project 1");

      it("should list error events with supplied parameters", async () => {
        const mockEvents: EventApiView[] = [
          getMockEvent("event-1"),
          getMockEvent("event-2"),
        ];
        const filters = {
          "event.since": [{ type: "eq" as const, value: "7d" }],
        };

        mockCache.get.mockReturnValueOnce(configuredProjects(mockProject)); // projects
        mockErrorAPI.listErrorEvents.mockResolvedValue({
          body: mockEvents,
          totalCount: 2,
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Events on an Error",
        )[1];

        const result = await toolHandler({
          errorId: "error-1",
          filters,
          direction: "desc",
          perPage: 50,
        });

        expect(mockErrorAPI.listErrorEvents).toHaveBeenCalledWith(
          "proj-1",
          "error-1",
          undefined,
          "timestamp",
          "desc",
          50,
          filters,
          undefined,
        );
        const expectedResult = {
          data: mockEvents,
          data_count: 2,
          total_count: 2,
        };
        expect(result.content[0].text).toBe(JSON.stringify(expectedResult));
      });
    });

    describe("List Project Event Filters tool handler", () => {
      const mockProject = getMockProject("proj-1", "Project 1");

      it("should return cached event fields", async () => {
        const mockEventFields: Record<string, EventField[]> = {
          "proj-1": [
            getMockEventField("error.status"),
            getMockEventField("user.email"),
          ],
        };
        mockCache.get
          .mockReturnValueOnce(configuredProjects(mockProject))
          .mockReturnValueOnce(mockEventFields);

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Event Filters",
        )[1];

        const result = await toolHandler({});

        expect(result.content[0].text).toBe(
          JSON.stringify(mockEventFields["proj-1"]),
        );
      });
    });

    describe("Get Current Project tool handler", () => {
      it("should return the current project when configured", async () => {
        const mockProject = getMockProject(
          "proj-1",
          "Project 1",
          "test-project-key",
        );
        mockCache.get.mockReturnValueOnce(configuredProjects(mockProject));
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Current Project",
        )[1];
        const result = await toolHandler({});
        expect(result.content[0].text).toBe(JSON.stringify(mockProject));
      });

      it("should throw error when no current project is configured", async () => {
        mockCache.get.mockReturnValueOnce(null);
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Current Project",
        )[1];
        await expect(toolHandler({})).rejects.toThrow(ToolError);
      });
    });

    describe("Get Build tool handler", () => {
      const mockProjects = [
        getMockProject("proj-1", "Project 1", undefined, {
          target_stability: {
            value: 0.995,
          },
          critical_stability: {
            value: 0.85,
          },
          stability_target_type: "user",
        }),
        getMockProject("proj-2", "Project 2"),
      ];
      const mockBuild = getMockRelease("rel-1", {
        errors_introduced_count: 5,
        errors_seen_count: 10,
        total_sessions_count: 100,
        unhandled_sessions_count: 10,
        accumulative_daily_users_seen: 50,
        accumulative_daily_users_with_unhandled: 5,
      });
      it("should get build details", async () => {
        const basicBuild = getMockRelease("rel-1", {
          ...mockBuild,
          errors_introduced_count: 5,
          errors_seen_count: 10,
          total_sessions_count: 100,
          unhandled_sessions_count: 10,
          accumulative_daily_users_seen: 50,
          accumulative_daily_users_with_unhandled: 5,
        });

        // First get for the project, second for cached build (return null to call API)
        mockCache.get
          .mockReturnValueOnce(configuredProjects(mockProjects[0]))
          .mockReturnValueOnce([mockProjects[0]]);
        mockProjectAPI.getProjectReleaseById.mockResolvedValue({
          body: basicBuild,
        });
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Build",
        )[1];

        const result = await toolHandler({ buildId: "rel-1" });

        expect(mockProjectAPI.getProjectReleaseById).toHaveBeenCalledWith(
          "proj-1",
          "rel-1",
        );
        expect(result.content[0].text).toBe(
          JSON.stringify({
            ...basicBuild,
            user_stability: 0.9,
            session_stability: 0.9,
            stability_target_type: "user",
            target_stability: 0.995,
            critical_stability: 0.85,
            meets_target_stability: false,
            meets_critical_stability: true,
          }),
        );
      });

      it("should handle 0 daily users", async () => {
        const basicBuild = getMockRelease("rel-1", {
          ...mockBuild,
          accumulative_daily_users_seen: 0,
        });

        // First get for the project, second for cached build (return null to call API)
        mockCache.get
          .mockReturnValueOnce(configuredProjects(mockProjects[0]))
          .mockReturnValueOnce([mockProjects[0]]);
        mockProjectAPI.getProjectReleaseById.mockResolvedValue({
          body: basicBuild,
        });
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Build",
        )[1];

        const result = await toolHandler({ buildId: "rel-1" });

        expect(mockProjectAPI.getProjectReleaseById).toHaveBeenCalledWith(
          "proj-1",
          "rel-1",
        );
        expect(result.content[0].text).toBe(
          JSON.stringify({
            ...basicBuild,
            user_stability: 0,
            session_stability: 0.9,
            stability_target_type: "user",
            target_stability: 0.995,
            critical_stability: 0.85,
            meets_target_stability: false,
            meets_critical_stability: false,
          }),
        );
      });

      it("should handle 0 sessions", async () => {
        const mockProjectSessionStability = getMockProject(
          mockProjects[0].id,
          undefined,
          undefined,
          {
            ...mockProjects[0],
            stability_target_type: "session" as const,
          },
        );
        const basicBuild = getMockRelease("rel-1", {
          ...mockBuild,
          total_sessions_count: 0,
        });

        // First get for the project, second for cached build (return null to call API)
        mockCache.get
          .mockReturnValueOnce(configuredProjects(mockProjectSessionStability))
          .mockReturnValueOnce([mockProjectSessionStability]);
        mockProjectAPI.getProjectReleaseById.mockResolvedValue({
          body: basicBuild,
        });
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Build",
        )[1];

        const result = await toolHandler({ buildId: "rel-1" });

        expect(mockProjectAPI.getProjectReleaseById).toHaveBeenCalledWith(
          "proj-1",
          "rel-1",
        );
        expect(result.content[0].text).toBe(
          JSON.stringify({
            ...basicBuild,
            user_stability: 0.9,
            session_stability: 0,
            stability_target_type: "session",
            target_stability: 0.995,
            critical_stability: 0.85,
            meets_target_stability: false,
            meets_critical_stability: false,
          }),
        );
      });

      it("should get build with explicit project ID", async () => {
        const basicBuild = getMockRelease("rel-1", {
          ...mockBuild,
          total_sessions_count: 50,
          unhandled_sessions_count: 5,
          accumulative_daily_users_seen: 30,
          accumulative_daily_users_with_unhandled: 3,
        });

        mockCache.get
          .mockReturnValueOnce(mockProjects)
          .mockReturnValueOnce(mockProjects);
        mockProjectAPI.getProjectReleaseById.mockResolvedValue({
          body: basicBuild,
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Build",
        )[1];

        const result = await toolHandler({
          projectId: "proj-1",
          buildId: "rel-1",
        });

        expect(mockProjectAPI.getProjectReleaseById).toHaveBeenCalledWith(
          "proj-1",
          "rel-1",
        );
        expect(result.content[0].text).toBe(
          JSON.stringify({
            ...basicBuild,
            user_stability: 0.9,
            session_stability: 0.9,
            stability_target_type: "user",
            target_stability: 0.995,
            critical_stability: 0.85,
            meets_target_stability: false,
            meets_critical_stability: true,
          }),
        );
      });

      it("should throw error when build not found", async () => {
        mockCache.get
          .mockReturnValueOnce(configuredProjects(mockProjects[0]))
          .mockReturnValueOnce([mockProjects[0]]);
        mockProjectAPI.getProjectReleaseById.mockResolvedValue({ body: null });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Build",
        )[1];

        await expect(
          toolHandler({ buildId: "non-existent-release-id" }),
        ).rejects.toThrow("No build for non-existent-release-id found.");
      });

      it("should throw error when no project ID available", async () => {
        mockCache.get.mockReturnValue(null);

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Build",
        )[1];

        await expect(toolHandler({ buildId: "rel-1" })).rejects.toThrow(
          "No current project found. Please provide a projectId or configure a project API key.",
        );
      });
    });

    describe("List Releases tool handler", () => {
      const mockProjects = [
        getMockProject("proj-1", "Project 1"),
        getMockProject("proj-2", "Project 2", undefined, {
          target_stability: {
            value: 0.995,
          },
          critical_stability: {
            value: 0.85,
          },
          stability_target_type: "user" as const,
        }),
      ];
      it("should list releases with project from cache", async () => {
        const mockReleases = [
          getMockRelease("rel-group-1", {
            app_version: "1.0.0",
            total_sessions_count: 50,
            unhandled_sessions_count: 5,
            accumulative_daily_users_seen: 30,
            accumulative_daily_users_with_unhandled: 3,
          }),
        ];

        // Mock project cache to return the project
        mockCache.get
          .mockReturnValueOnce(configuredProjects(mockProjects[1]))
          .mockReturnValueOnce([mockProjects[1]]);
        mockProjectAPI.listProjectReleaseGroups.mockResolvedValue({
          body: mockReleases,
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Releases",
        )[1];

        const result = await toolHandler({
          releaseStage: "production",
          visibleOnly: true,
        });

        expect(mockProjectAPI.listProjectReleaseGroups).toHaveBeenCalledWith(
          "proj-2",
          "production",
          false,
          true,
          30,
          undefined,
        );
        expect(result.content[0].text).toBe(
          JSON.stringify({
            data: [
              {
                ...mockReleases[0],
                user_stability: 0.9,
                session_stability: 0.9,
                stability_target_type: "user",
                target_stability: 0.995,
                critical_stability: 0.85,
                meets_target_stability: false,
                meets_critical_stability: true,
              },
            ],
            data_count: 1,
          }),
        );
      });

      it("should list releases with explicit project ID", async () => {
        const mockReleases = [
          getMockRelease("rel-group-2", {
            app_version: "1.0.0",
            total_sessions_count: 50,
            unhandled_sessions_count: 5,
            accumulative_daily_users_seen: 30,
            accumulative_daily_users_with_unhandled: 3,
          }),
        ];

        // Mock projects cache to return the projects list
        mockCache.get
          .mockReturnValueOnce(mockProjects)
          .mockReturnValueOnce(mockProjects);
        mockProjectAPI.listProjectReleaseGroups.mockResolvedValue({
          body: mockReleases,
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Releases",
        )[1];

        const result = await toolHandler({
          projectId: "proj-2",
          releaseStage: "staging",
          visibleOnly: false,
        });

        expect(mockProjectAPI.listProjectReleaseGroups).toHaveBeenCalledWith(
          "proj-2",
          "staging",
          false,
          false,
          30,
          undefined,
        );
        expect(result.content[0].text).toBe(
          JSON.stringify({
            data: [
              {
                ...mockReleases[0],
                user_stability: 0.9,
                session_stability: 0.9,
                stability_target_type: "user",
                target_stability: 0.995,
                critical_stability: 0.85,
                meets_target_stability: false,
                meets_critical_stability: true,
              },
            ],
            data_count: 1,
          }),
        );
      });

      it("should handle empty releases list", async () => {
        // Mock project cache to return the project
        mockCache.get.mockReturnValueOnce(configuredProjects(mockProjects[0]));
        mockProjectAPI.listProjectReleaseGroups.mockResolvedValue({ body: [] });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Releases",
        )[1];

        const result = await toolHandler({
          visibleOnly: true,
        });

        expect(mockProjectAPI.listProjectReleaseGroups).toHaveBeenCalledWith(
          "proj-1",
          "production",
          false,
          true,
          30,
          undefined,
        );
        expect(result.content[0].text).toBe(
          JSON.stringify({ data: [], data_count: 0 }),
        );
      });

      it("should throw error when no project ID available", async () => {
        mockCache.get.mockReturnValue(null);

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Releases",
        )[1];

        await expect(toolHandler({})).rejects.toThrow(
          "No current project found. Please provide a projectId or configure a project API key.",
        );
      });
    });

    describe("Get Release tool handler", () => {
      const mockProjects = [
        getMockProject("proj-1", "Project 1"),
        getMockProject("proj-2", "Project 2", undefined, {
          target_stability: {
            value: 0.995,
          },
          critical_stability: {
            value: 0.85,
          },
          stability_target_type: "user" as const,
        }),
      ];
      it("should get release with explicit project ID", async () => {
        const mockRelease = getMockRelease("rel-group-2", {
          project_id: "proj-2",
          app_version: "1.0.0",
          total_sessions_count: 50,
          unhandled_sessions_count: 5,
          accumulative_daily_users_seen: 30,
          accumulative_daily_users_with_unhandled: 3,
        });

        const mockBuildsInRelease = [
          getMockRelease("build-1", {
            release_time: "2023-01-01T00:00:00Z",
            app_version: "1.0.0",
            total_sessions_count: 100,
            unhandled_sessions_count: 10,
            accumulative_daily_users_seen: 5,
            accumulative_daily_users_with_unhandled: 1,
          }),
        ];

        mockCache.get
          .mockReturnValueOnce(mockProjects)
          .mockReturnValueOnce(mockProjects)
          .mockReturnValueOnce(mockProjects);
        mockProjectAPI.getReleaseGroup.mockResolvedValue({
          body: mockRelease,
        });

        mockProjectAPI.listBuildsInRelease.mockResolvedValue({
          body: mockBuildsInRelease,
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Release",
        )[1];

        const result = await toolHandler({
          projectId: "proj-2",
          releaseId: "rel-group-2",
        });

        expect(mockProjectAPI.getReleaseGroup).toHaveBeenCalledWith(
          "rel-group-2",
        );
        expect(result.content[0].text).toBe(
          JSON.stringify({
            release: {
              ...mockRelease,
              user_stability: 0.9,
              session_stability: 0.9,
              stability_target_type: "user",
              target_stability: 0.995,
              critical_stability: 0.85,
              meets_target_stability: false,
              meets_critical_stability: true,
            },
            builds: [
              {
                ...mockBuildsInRelease[0],
                user_stability: 0.8,
                session_stability: 0.9,
                stability_target_type: "user",
                target_stability: 0.995,
                critical_stability: 0.85,
                meets_target_stability: false,
                meets_critical_stability: false,
              },
            ],
          }),
        );
      });

      it("should throw error when release not found", async () => {
        mockCache.get
          .mockReturnValueOnce(configuredProjects(mockProjects[0]))
          .mockReturnValueOnce(null);
        mockProjectAPI.getReleaseGroup.mockResolvedValue({ body: null });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Release",
        )[1];

        await expect(
          toolHandler({ releaseId: "non-existent-release-id" }),
        ).rejects.toThrow("No release for non-existent-release-id found.");
      });
    });

    describe("Update Error tool handler", () => {
      const mockProject = getMockProject("proj-1", "Project 1");

      it("should link a Jira issue to an error (link_issue)", async () => {
        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockErrorAPI.updateErrorOnProject.mockResolvedValue({ status: 200 });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Update Error",
        )[1];

        const result = await toolHandler({
          errorId: "error-1",
          operation: "link_issue",
          issue_url: "https://jira.example.com/browse/ISSUE-123",
        });

        expect(mockErrorAPI.updateErrorOnProject).toHaveBeenCalledWith(
          "proj-1",
          "error-1",
          {
            operation: "link_issue",
            issue_url: "https://jira.example.com/browse/ISSUE-123",
            verify_issue_url: true,
          },
        );
        expect(result.content[0].text).toBe(JSON.stringify({ success: true }));
      });

      it("should unlink a Jira issue from an error (unlink_issue)", async () => {
        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockErrorAPI.updateErrorOnProject.mockResolvedValue({ status: 200 });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Update Error",
        )[1];

        const result = await toolHandler({
          errorId: "error-1",
          operation: "unlink_issue",
        });

        expect(mockErrorAPI.updateErrorOnProject).toHaveBeenCalledWith(
          "proj-1",
          "error-1",
          {
            operation: "unlink_issue",
          },
        );
        expect(result.content[0].text).toBe(JSON.stringify({ success: true }));
      });

      it("should update error status to snooze for 1 hour with project from cache", async () => {
        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockErrorAPI.updateErrorOnProject.mockResolvedValue({ status: 200 });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Update Error",
        )[1];

        const result = await toolHandler({
          errorId: "error-1",
          operation: "snooze",
          reopenRules: {
            reopenIf: "occurs_after",
            seconds: 3600,
          },
        });

        expect(mockErrorAPI.updateErrorOnProject).toHaveBeenCalledWith(
          "proj-1",
          "error-1",
          {
            operation: "snooze",
            reopen_rules: {
              reopen_if: "occurs_after",
              seconds: 3600,
            },
          },
        );
        expect(result.content[0].text).toBe(JSON.stringify({ success: true }));
      });

      it("should update error status to snooze until 10 additional users affected", async () => {
        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockErrorAPI.updateErrorOnProject.mockResolvedValue({ status: 200 });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Update Error",
        )[1];

        const result = await toolHandler({
          errorId: "error-1",
          operation: "snooze",
          reopenRules: {
            reopenIf: "n_additional_users",
            additionalUsers: 10,
          },
        });

        expect(mockErrorAPI.updateErrorOnProject).toHaveBeenCalledWith(
          "proj-1",
          "error-1",
          {
            operation: "snooze",
            reopen_rules: {
              reopen_if: "n_additional_users",
              additional_users: 10,
            },
          },
        );
        expect(result.content[0].text).toBe(JSON.stringify({ success: true }));
      });

      it("should update error status to snooze until 10 additional occurrences", async () => {
        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockErrorAPI.updateErrorOnProject.mockResolvedValue({ status: 200 });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Update Error",
        )[1];

        const result = await toolHandler({
          errorId: "error-1",
          operation: "snooze",
          reopenRules: {
            reopenIf: "n_additional_occurrences",
            additionalOccurrences: 10,
          },
        });

        expect(mockErrorAPI.updateErrorOnProject).toHaveBeenCalledWith(
          "proj-1",
          "error-1",
          {
            operation: "snooze",
            reopen_rules: {
              reopen_if: "n_additional_occurrences",
              additional_occurrences: 10,
            },
          },
        );
        expect(result.content[0].text).toBe(JSON.stringify({ success: true }));
      });

      it("should update error status to snooze until 10 occurrences in 2 hours", async () => {
        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockErrorAPI.updateErrorOnProject.mockResolvedValue({ status: 200 });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Update Error",
        )[1];

        const result = await toolHandler({
          errorId: "error-1",
          operation: "snooze",
          reopenRules: {
            reopenIf: "n_occurrences_in_m_hours",
            occurrences: 10,
            hours: 2,
          },
        });

        expect(mockErrorAPI.updateErrorOnProject).toHaveBeenCalledWith(
          "proj-1",
          "error-1",
          {
            operation: "snooze",
            reopen_rules: {
              reopen_if: "n_occurrences_in_m_hours",
              occurrences: 10,
              hours: 2,
            },
          },
        );
        expect(result.content[0].text).toBe(JSON.stringify({ success: true }));
      });

      it("should update error successfully with project from cache", async () => {
        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockErrorAPI.updateErrorOnProject.mockResolvedValue({ status: 200 });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Update Error",
        )[1];

        const result = await toolHandler({
          errorId: "error-1",
          operation: "fix",
        });

        expect(mockErrorAPI.updateErrorOnProject).toHaveBeenCalledWith(
          "proj-1",
          "error-1",
          { operation: "fix" },
        );
        expect(result.content[0].text).toBe(JSON.stringify({ success: true }));
      });

      it("should update error successfully with explicit project ID", async () => {
        const mockProjects = [
          getMockProject("proj-1", "Project 1"),
          getMockProject("proj-2", "Project 2"),
        ];
        mockCache.get.mockReturnValue(mockProjects);
        mockErrorAPI.updateErrorOnProject.mockResolvedValue({ status: 204 });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Update Error",
        )[1];

        const result = await toolHandler({
          projectId: "proj-1",
          errorId: "error-1",
          operation: "ignore",
        });

        expect(mockErrorAPI.updateErrorOnProject).toHaveBeenCalledWith(
          "proj-1",
          "error-1",
          { operation: "ignore" },
        );
        expect(result.content[0].text).toBe(JSON.stringify({ success: true }));
      });

      it("should handle all permitted operations", async () => {
        // Test all operations except override_severity which requires special elicitInput handling
        const operations = ["open", "fix", "ignore", "discard", "undiscard"];

        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockErrorAPI.updateErrorOnProject.mockResolvedValue({ status: 200 });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Update Error",
        )[1];

        for (const operation of operations) {
          await toolHandler({
            errorId: "error-1",
            operation: operation as any,
          });

          expect(mockErrorAPI.updateErrorOnProject).toHaveBeenCalledWith(
            "proj-1",
            "error-1",
            { operation, severity: undefined },
          );
        }

        expect(mockErrorAPI.updateErrorOnProject).toHaveBeenCalledTimes(
          operations.length,
        );
      });

      it("should handle override_severity operation with elicitInput", async () => {
        getInputFunctionSpy.mockResolvedValue({
          action: "accept",
          content: { severity: "warning" },
        });

        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockErrorAPI.updateErrorOnProject.mockResolvedValue({ status: 200 });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Update Error",
        )[1];

        const result = await toolHandler({
          errorId: "error-1",
          operation: "override_severity",
        });

        expect(getInputFunctionSpy).toHaveBeenCalledWith({
          message:
            "Please provide the new severity for the error (e.g. 'info', 'warning', 'error', 'critical')",
          requestedSchema: {
            type: "object",
            properties: {
              severity: {
                type: "string",
                enum: ["info", "warning", "error"],
                description: "The new severity level for the error",
              },
            },
            required: ["severity"],
          },
        });

        expect(mockErrorAPI.updateErrorOnProject).toHaveBeenCalledWith(
          "proj-1",
          "error-1",
          { operation: "override_severity", severity: "warning" },
        );
        expect(result.content[0].text).toBe(JSON.stringify({ success: true }));
      });

      it("should handle override_severity operation when elicitInput is rejected", async () => {
        getInputFunctionSpy.mockResolvedValue({
          action: "reject",
        });

        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockErrorAPI.updateErrorOnProject.mockResolvedValue({ status: 200 });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Update Error",
        )[1];

        const result = await toolHandler({
          errorId: "error-1",
          operation: "override_severity",
        });

        expect(mockErrorAPI.updateErrorOnProject).toHaveBeenCalledWith(
          "proj-1",
          "error-1",
          { operation: "override_severity", severity: undefined },
        );
        expect(result.content[0].text).toBe(JSON.stringify({ success: true }));
      });

      it("should return false when API returns non-success status", async () => {
        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockErrorAPI.updateErrorOnProject.mockResolvedValue({ status: 400 });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Update Error",
        )[1];

        const result = await toolHandler({
          errorId: "error-1",
          operation: "fix",
        });

        expect(result.content[0].text).toBe(JSON.stringify({ success: false }));
      });

      it("should throw error when no project found", async () => {
        mockCache.get.mockReturnValue(null);

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Update Error",
        )[1];

        await expect(
          toolHandler({
            errorId: "error-1",
            operation: "fix",
          }),
        ).rejects.toThrow(
          "No current project found. Please provide a projectId or configure a project API key.",
        );
      });

      it("should throw error when project ID not found", async () => {
        const mockOrg = getMockOrganization("org-1", "Org 1", "org-1");

        mockCache.get.mockReturnValueOnce(null).mockReturnValueOnce(mockOrg);

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Update Error",
        )[1];

        await expect(
          toolHandler({
            projectId: "non-existent-project",
            errorId: "error-1",
            operation: "fix",
          }),
        ).rejects.toThrow("Project with ID non-existent-project not found.");
      });
    });

    describe("List Span Groups tool handler", () => {
      const mockProject = getMockProject("proj-1", "Project 1");

      it("should list span groups with default parameters", async () => {
        const mockSpanGroups: SpanGroup[] = [
          getMockSpanGroup(1, "GET /api/users", "app_start"),
          getMockSpanGroup(2, "POST /api/login", "http_request"),
        ];

        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockProjectAPI.listProjectSpanGroups.mockResolvedValue({
          body: mockSpanGroups,
          nextUrl: null,
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);

        const listSpanGroupsHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Span Groups",
        )[1];

        const result = await listSpanGroupsHandler({});

        expect(mockProjectAPI.listProjectSpanGroups).toHaveBeenCalledWith(
          "proj-1",
          undefined,
          "desc",
          30,
          undefined,
          {
            "span.since": [
              {
                type: "eq",
                value: "7d",
              },
            ],
          },
          undefined,
          undefined,
        );
        expect(result).toEqual({
          content: [
            {
              type: "text",
              text: JSON.stringify({
                data: mockSpanGroups,
                next_url: null,
                count: 2,
              }),
            },
          ],
        });
      });

      it("should list span groups with sorting and filtering", async () => {
        const mockSpanGroups: SpanGroup[] = [
          getMockSpanGroup(1, "GET /api/users", "http_request"),
        ];
        const filters = {
          "span_group.category": [{ type: "eq", value: "http_request" }],
        };

        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockProjectAPI.listProjectSpanGroups.mockResolvedValue({
          body: mockSpanGroups,
          nextUrl: "/next",
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);

        const listSpanGroupsHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Span Groups",
        )[1];

        const result = await listSpanGroupsHandler({
          sort: "duration_p95",
          direction: "desc",
          perPage: 10,
          starredOnly: true,
          filters: filters,
        });

        expect(mockProjectAPI.listProjectSpanGroups).toHaveBeenCalledWith(
          "proj-1",
          "duration_p95",
          "desc",
          10,
          undefined,
          filters,
          true,
          undefined,
        );
        expect(result).toEqual({
          content: [
            {
              type: "text",
              text: JSON.stringify({
                data: mockSpanGroups,
                next_url: "/next",
                count: 1,
              }),
            },
          ],
        });
      });
    });

    describe("Get Span Group tool handler", () => {
      const mockProject = getMockProject("proj-1", "Project 1");

      it("should get span group with timeline and distribution", async () => {
        const mockSpanGroup: SpanGroup = getMockSpanGroup(
          1,
          "GET /api/users",
          "http_request",
        );
        const mockTimeline = {
          buckets: [{ timestamp: "2024-01-01", p95: 450 }],
        };
        const mockDistribution = { buckets: [{ range: "0-100ms", count: 50 }] };

        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockProjectAPI.getProjectSpanGroup.mockResolvedValue({
          body: mockSpanGroup,
        });
        mockProjectAPI.getProjectSpanGroupTimeline.mockResolvedValue({
          body: mockTimeline,
        });
        mockProjectAPI.getProjectSpanGroupDistribution.mockResolvedValue({
          body: mockDistribution,
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);

        const getSpanGroupHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Span Group",
        )[1];

        const result = await getSpanGroupHandler({
          spanGroupId: "span-group-1",
        });

        expect(mockProjectAPI.getProjectSpanGroup).toHaveBeenCalledWith(
          "proj-1",
          "span-group-1",
          {
            "span.since": [
              {
                type: "eq",
                value: "7d",
              },
            ],
          },
        );
        expect(mockProjectAPI.getProjectSpanGroupTimeline).toHaveBeenCalledWith(
          "proj-1",
          "span-group-1",
          {
            "span.since": [
              {
                type: "eq",
                value: "7d",
              },
            ],
          },
        );
        expect(
          mockProjectAPI.getProjectSpanGroupDistribution,
        ).toHaveBeenCalledWith("proj-1", "span-group-1", {
          "span.since": [
            {
              type: "eq",
              value: "7d",
            },
          ],
        });
        expect(result).toEqual({
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ...mockSpanGroup,
                timeline: mockTimeline,
                distribution: mockDistribution,
              }),
            },
          ],
        });
      });
    });

    describe("List Spans tool handler", () => {
      const mockProject = getMockProject("proj-1", "Project 1");

      it("should list spans for a span group", async () => {
        const mockSpans: Span[] = [
          getMockSpan("trace-def", 1, "GET /api/users", "http_request"),
          getMockSpan("trace-def", 2, "POST /api/login", "http_request"),
        ];

        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockProjectAPI.listSpansBySpanGroupId.mockResolvedValue({
          body: mockSpans,
          nextUrl: null,
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);

        const listSpansHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Spans",
        )[1];

        const result = await listSpansHandler({
          spanGroupId: "span-group-1",
          sort: "duration",
          direction: "desc",
          perPage: 20,
        });

        expect(mockProjectAPI.listSpansBySpanGroupId).toHaveBeenCalledWith(
          "proj-1",
          "span-group-1",
          {
            "span.since": [
              {
                type: "eq",
                value: "7d",
              },
            ],
          },
          "duration",
          "desc",
          20,
          undefined,
        );
        expect(result).toEqual({
          content: [
            {
              type: "text",
              text: JSON.stringify({
                data: mockSpans,
                next_url: null,
                count: 2,
              }),
            },
          ],
        });
      });
    });

    describe("Get Trace tool handler", () => {
      const mockProject = getMockProject("proj-1", "Project 1");

      it("should get all spans for a trace", async () => {
        const mockSpans: Span[] = [
          getMockSpan("trace-abc", 1, "GET /api/users", "http_request"),
          getMockSpan("trace-abc", 2, "POST /api/login", "http_request"),
        ];

        mockCache.get.mockReturnValue(configuredProjects(mockProject));
        mockProjectAPI.listSpansByTraceId.mockResolvedValue({
          body: mockSpans,
          nextUrl: null,
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);

        const getTraceHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Trace",
        )[1];

        const result = await getTraceHandler({
          traceId: "trace-abc",
          from: "2024-01-01T00:00:00Z",
          to: "2024-01-01T23:59:59Z",
          targetSpanId: "span-1",
          perPage: 50,
        });

        expect(mockProjectAPI.listSpansByTraceId).toHaveBeenCalledWith(
          "proj-1",
          "trace-abc",
          "2024-01-01T00:00:00Z",
          "2024-01-01T23:59:59Z",
          "span-1",
          50,
          undefined,
        );
        expect(result).toEqual({
          content: [
            {
              type: "text",
              text: JSON.stringify({
                data: mockSpans,
                next_url: null,
                count: 2,
              }),
            },
          ],
        });
      });
    });

    describe("List Trace Fields tool handler", () => {
      const mockProject = getMockProject("proj-1", "Project 1");

      it("should list available trace fields", async () => {
        const mockTraceFields = [
          getMockTrace("user.id", "string"),
          getMockTrace("device.type", "string"),
          getMockTrace("app.version", "string"),
        ];

        mockCache.get.mockImplementation((key: string) => {
          if (key === nsKey(client, "bugsnag_projects")) {
            return configuredProjects(mockProject);
          }
          return undefined;
        });
        mockProjectAPI.listProjectTraceFields.mockResolvedValue({
          body: mockTraceFields,
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);

        const listTraceFieldsHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Trace Fields",
        )[1];

        const result = await listTraceFieldsHandler({});

        expect(mockProjectAPI.listProjectTraceFields).toHaveBeenCalledWith(
          "proj-1",
        );
        expect(mockCache.set).toHaveBeenCalledWith(
          nsKey(client, "bugsnag_project_trace_fields"),
          { "proj-1": mockTraceFields },
          BUGSNAG_CACHE_TTL_SECONDS,
        );
        expect(result).toEqual({
          content: [
            {
              type: "text",
              text: JSON.stringify(mockTraceFields),
            },
          ],
        });
      });

      it("should use cached trace fields when available", async () => {
        const mockProject = { id: "proj-1", name: "Project 1" };
        const mockPerformanceFilters: TraceField[] = [
          getMockTrace("cached.field", "string"),
          getMockTrace("another.field", "number"),
        ];
        const mockCachedFilters = { "proj-1": mockPerformanceFilters };

        mockCache.get.mockImplementation((key: string) => {
          if (key === nsKey(client, "bugsnag_project_trace_fields")) {
            return mockCachedFilters;
          }
          if (key === nsKey(client, "bugsnag_projects")) {
            return configuredProjects(mockProject);
          }
          return undefined;
        });

        client.registerTools(registerToolsSpy, getInputFunctionSpy);

        const listTraceFieldsHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Trace Fields",
        )[1];

        const result = await listTraceFieldsHandler({});

        // Should use cache and not call API
        expect(mockProjectAPI.listProjectTraceFields).not.toHaveBeenCalled();
        expect(result).toEqual({
          content: [
            {
              type: "text",
              text: JSON.stringify(mockPerformanceFilters),
            },
          ],
        });
      });

      it("should work with explicit projectId", async () => {
        const mockProjects = [
          getMockProject("proj-1", "Project 1"),
          getMockProject("proj-2", "Project 2"),
        ];
        const mockTraceFields: TraceField[] = [
          getMockTrace("cached.field", "string"),
        ];

        mockCache.get.mockImplementation((key: string) => {
          if (key === nsKey(clientWithNoApiKey, "bugsnag_projects")) {
            return mockProjects;
          }
          return undefined;
        });
        mockProjectAPI.listProjectTraceFields.mockResolvedValue({
          body: mockTraceFields,
        });

        clientWithNoApiKey.registerTools(registerToolsSpy, getInputFunctionSpy);

        const listTraceFieldsHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Trace Fields",
        )[1];

        const result = await listTraceFieldsHandler({
          projectId: "proj-2",
        });

        expect(mockProjectAPI.listProjectTraceFields).toHaveBeenCalledWith(
          "proj-2",
        );
        expect(mockCache.set).toHaveBeenCalledWith(
          nsKey(clientWithNoApiKey, "bugsnag_project_trace_fields"),
          {
            "proj-2": mockTraceFields,
          },
          BUGSNAG_CACHE_TTL_SECONDS,
        );
        expect(result).toEqual({
          content: [
            {
              type: "text",
              text: JSON.stringify(mockTraceFields),
            },
          ],
        });
      });
    });

    describe("Get Network Endpoint Groupings tool handler", () => {
      it("should get network grouping rules with project from cache", async () => {
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const getNetworkGroupingHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Network Endpoint Groupings",
        )?.[1];

        const mockProject = { id: "proj-1", name: "Project 1" };
        const mockRuleset = {
          projectId: "proj-1",
          endpoints: [
            "/api/users/{userId}",
            "/api/products/{productId}",
            "https://*.example.com/api/{version}",
          ],
        };

        mockCache.get.mockReturnValueOnce(configuredProjects(mockProject));
        mockProjectAPI.getProjectNetworkGroupingRuleset.mockResolvedValue({
          body: mockRuleset,
        });

        const result = await getNetworkGroupingHandler({}, {});

        expect(
          mockProjectAPI.getProjectNetworkGroupingRuleset,
        ).toHaveBeenCalledWith("proj-1");
        expect(JSON.parse(result.content[0].text)).toEqual(
          mockRuleset.endpoints,
        );
      });

      it("should get network grouping rules with explicit project ID", async () => {
        clientWithNoApiKey.registerTools(registerToolsSpy, getInputFunctionSpy);
        const getNetworkGroupingHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Network Endpoint Groupings",
        )?.[1];

        const mockProjects = [
          { id: "proj-1", name: "Project 1" },
          { id: "proj-2", name: "Project 2" },
        ];
        const mockRuleset = {
          projectId: "proj-2",
          endpoints: ["/api/{version}/items/{itemId}"],
        };

        mockCache.get.mockReturnValueOnce(mockProjects);
        mockProjectAPI.getProjectNetworkGroupingRuleset.mockResolvedValue({
          body: mockRuleset,
        });

        const result = await getNetworkGroupingHandler(
          { projectId: "proj-2" },
          {},
        );

        expect(
          mockProjectAPI.getProjectNetworkGroupingRuleset,
        ).toHaveBeenCalledWith("proj-2");
        expect(JSON.parse(result.content[0].text)).toEqual(
          mockRuleset.endpoints,
        );
      });

      it("should return empty array when no endpoints configured", async () => {
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const getNetworkGroupingHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Network Endpoint Groupings",
        )?.[1];

        const mockProject = { id: "proj-1", name: "Project 1" };
        const mockRuleset = {
          projectId: "proj-1",
          endpoints: [],
        };

        mockCache.get.mockReturnValueOnce(configuredProjects(mockProject));
        mockProjectAPI.getProjectNetworkGroupingRuleset.mockResolvedValue({
          body: mockRuleset,
        });

        const result = await getNetworkGroupingHandler({}, {});

        expect(JSON.parse(result.content[0].text)).toEqual([]);
      });

      it("should throw error when no project ID available", async () => {
        clientWithNoApiKey.registerTools(registerToolsSpy, getInputFunctionSpy);
        const getNetworkGroupingHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Get Network Endpoint Groupings",
        )?.[1];

        mockCache.get.mockReturnValueOnce(null);

        await expect(getNetworkGroupingHandler({}, {})).rejects.toThrow(
          "No current project found",
        );
      });
    });

    describe("Set Network Endpoint Groupings tool handler", () => {
      it("should update network grouping rules with project from cache", async () => {
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const setNetworkGroupingHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Set Network Endpoint Groupings",
        )?.[1];

        const mockProject = { id: "proj-1", name: "Project 1" };
        const endpoints = [
          "/api/users/{userId}",
          "/api/products/{productId}",
          "https://*.example.com/api/{version}",
        ];
        const mockRuleset = {
          projectId: "proj-1",
          endpoints: endpoints,
        };

        mockCache.get.mockReturnValueOnce(configuredProjects(mockProject));
        mockProjectAPI.updateProjectNetworkGroupingRuleset.mockResolvedValue({
          status: 200,
          body: mockRuleset,
        });

        const result = await setNetworkGroupingHandler({ endpoints }, {});

        expect(
          mockProjectAPI.updateProjectNetworkGroupingRuleset,
        ).toHaveBeenCalledWith("proj-1", endpoints);
        const response = JSON.parse(result.content[0].text);
        expect(response.success).toBe(true);
        expect(response.projectId).toBe("proj-1");
        expect(response.endpoints).toEqual(endpoints);
      });

      it("should update network grouping rules with explicit project ID", async () => {
        clientWithNoApiKey.registerTools(registerToolsSpy, getInputFunctionSpy);
        const setNetworkGroupingHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Set Network Endpoint Groupings",
        )?.[1];

        const mockProjects = [
          { id: "proj-1", name: "Project 1" },
          { id: "proj-2", name: "Project 2" },
        ];
        const endpoints = [
          "/{organizationSlug}/{projectSlug}/performance/view-load",
        ];
        const mockRuleset = {
          projectId: "proj-2",
          endpoints: endpoints,
        };

        mockCache.get.mockReturnValueOnce(mockProjects);
        mockProjectAPI.updateProjectNetworkGroupingRuleset.mockResolvedValue({
          status: 200,
          body: mockRuleset,
        });

        const result = await setNetworkGroupingHandler(
          { projectId: "proj-2", endpoints },
          {},
        );

        expect(
          mockProjectAPI.updateProjectNetworkGroupingRuleset,
        ).toHaveBeenCalledWith("proj-2", endpoints);
        const response = JSON.parse(result.content[0].text);
        expect(response.success).toBe(true);
        expect(response.projectId).toBe("proj-2");
        expect(response.endpoints).toEqual(endpoints);
      });

      it("should handle 204 status as success", async () => {
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const setNetworkGroupingHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Set Network Endpoint Groupings",
        )?.[1];

        const mockProject = { id: "proj-1", name: "Project 1" };
        const endpoints = ["/api/{version}/items/{itemId}"];

        mockCache.get.mockReturnValueOnce(configuredProjects(mockProject));
        mockProjectAPI.updateProjectNetworkGroupingRuleset.mockResolvedValue({
          status: 204,
          body: { projectId: "proj-1", endpoints },
        });

        const result = await setNetworkGroupingHandler({ endpoints }, {});

        const response = JSON.parse(result.content[0].text);
        expect(response.success).toBe(true);
      });

      it("should update with empty endpoints array", async () => {
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const setNetworkGroupingHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Set Network Endpoint Groupings",
        )?.[1];

        const mockProject = { id: "proj-1", name: "Project 1" };
        const endpoints: string[] = [];

        mockCache.get.mockReturnValueOnce(configuredProjects(mockProject));
        mockProjectAPI.updateProjectNetworkGroupingRuleset.mockResolvedValue({
          status: 200,
          body: { projectId: "proj-1", endpoints },
        });

        const result = await setNetworkGroupingHandler({ endpoints }, {});

        expect(
          mockProjectAPI.updateProjectNetworkGroupingRuleset,
        ).toHaveBeenCalledWith("proj-1", []);
        const response = JSON.parse(result.content[0].text);
        expect(response.success).toBe(true);
        expect(response.endpoints).toEqual([]);
      });

      it("should handle complex endpoint patterns", async () => {
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const setNetworkGroupingHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Set Network Endpoint Groupings",
        )?.[1];

        const mockProject = { id: "proj-1", name: "Project 1" };
        const endpoints = [
          "https://*.example.com/api/v1/{resourceId}",
          "https://api.example.com/v2/users/{userId}",
          "/api/orders/{orderId}/items/{itemId}",
          "/graphql",
        ];

        mockCache.get.mockReturnValueOnce(configuredProjects(mockProject));
        mockProjectAPI.updateProjectNetworkGroupingRuleset.mockResolvedValue({
          status: 200,
          body: { projectId: "proj-1", endpoints },
        });

        const result = await setNetworkGroupingHandler({ endpoints }, {});

        expect(
          mockProjectAPI.updateProjectNetworkGroupingRuleset,
        ).toHaveBeenCalledWith("proj-1", endpoints);
        const response = JSON.parse(result.content[0].text);
        expect(response.endpoints).toEqual(endpoints);
      });

      it("should throw error when no project ID available", async () => {
        clientWithNoApiKey.registerTools(registerToolsSpy, getInputFunctionSpy);
        const setNetworkGroupingHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "Set Network Endpoint Groupings",
        )?.[1];

        mockCache.get.mockReturnValueOnce(null);

        await expect(
          setNetworkGroupingHandler({ endpoints: ["/api/{id}"] }, {}),
        ).rejects.toThrow("No current project found");
      });
    });

    describe("List Project Collaborators tool handler", () => {
      it("should list all collaborators for a project", async () => {
        const mockCollaborators = [
          getMockCollaborator("collab-1", "Alice Smith", "alice@example.com", {
            is_admin: true,
          }),
          getMockCollaborator("collab-2", "Bob Johnson", "bob@example.com"),
          getMockCollaborator("collab-3", "Carol White", "carol@example.com"),
        ];

        mockProjectAPI.listProjectCollaborators.mockResolvedValue({
          body: mockCollaborators,
        });

        mockCache.get.mockReturnValueOnce([
          getMockProject("proj-1", "Project 1"),
        ]);
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Collaborators",
        )?.[1];

        const result = await toolHandler({ projectId: "proj-1" });

        expect(mockProjectAPI.listProjectCollaborators).toHaveBeenCalledWith(
          "proj-1",
          undefined,
        );
        const expectedResult = {
          data: mockCollaborators,
          count: 3,
          filtered: false,
        };
        expect(result.content[0].text).toBe(JSON.stringify(expectedResult));
      });

      it("should filter collaborators by name", async () => {
        const mockCollaborators = [
          getMockCollaborator("collab-1", "Alice Smith", "alice@example.com"),
        ];

        mockProjectAPI.listProjectCollaborators.mockResolvedValue({
          body: mockCollaborators,
        });

        mockCache.get.mockReturnValueOnce([
          getMockProject("proj-1", "Project 1"),
        ]);
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Collaborators",
        )?.[1];

        const result = await toolHandler({
          projectId: "proj-1",
          collaboratorNameEmailOrId: "Alice",
        });

        expect(mockProjectAPI.listProjectCollaborators).toHaveBeenCalledWith(
          "proj-1",
          "Alice",
        );
        const expectedResult = {
          data: mockCollaborators,
          count: 1,
          filtered: true,
        };
        expect(result.content[0].text).toBe(JSON.stringify(expectedResult));
      });

      it("should filter collaborators by ID", async () => {
        const mockCollaborators = [
          getMockCollaborator("collab-2", "Bob Johnson", "bob@example.com"),
        ];

        mockProjectAPI.listProjectCollaborators.mockResolvedValue({
          body: mockCollaborators,
        });

        mockCache.get.mockReturnValueOnce([
          getMockProject("proj-1", "Project 1"),
        ]);
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Collaborators",
        )?.[1];

        const result = await toolHandler({
          projectId: "proj-1",
          collaboratorNameEmailOrId: "collab-2",
        });

        expect(mockProjectAPI.listProjectCollaborators).toHaveBeenCalledWith(
          "proj-1",
          "collab-2",
        );
        const expectedResult = {
          data: mockCollaborators,
          count: 1,
          filtered: true,
        };
        expect(result.content[0].text).toBe(JSON.stringify(expectedResult));
      });

      it("should trim whitespace around the filter before matching", async () => {
        mockProjectAPI.listProjectCollaborators.mockResolvedValue({
          body: [],
        });

        mockCache.get.mockReturnValueOnce([
          getMockProject("proj-1", "Project 1"),
        ]);
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Collaborators",
        )?.[1];

        await toolHandler({
          projectId: "proj-1",
          collaboratorNameEmailOrId: "  alice ",
        });

        expect(mockProjectAPI.listProjectCollaborators).toHaveBeenCalledWith(
          "proj-1",
          "alice",
        );
      });

      it.each([
        ["an empty", ""],
        ["a whitespace-only", "   "],
      ])("should reject %s filter", async (_, filter) => {
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Collaborators",
        )?.[1];

        await expect(
          toolHandler({
            projectId: "proj-1",
            collaboratorNameEmailOrId: filter,
          }),
        ).rejects.toThrow();
        expect(mockProjectAPI.listProjectCollaborators).not.toHaveBeenCalled();
      });

      it("should return empty message when no collaborators found", async () => {
        mockProjectAPI.listProjectCollaborators.mockResolvedValue({
          body: [],
        });

        mockCache.get.mockReturnValueOnce([
          getMockProject("proj-1", "Project 1"),
        ]);
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Collaborators",
        )?.[1];

        const result = await toolHandler({ projectId: "proj-1" });

        expect(mockProjectAPI.listProjectCollaborators).toHaveBeenCalledWith(
          "proj-1",
          undefined,
        );
        const expectedResult = {
          data: [],
          count: 0,
          filtered: false,
        };
        expect(result.content[0].text).toBe(JSON.stringify(expectedResult));
      });

      it("should return filtered empty message when no matches found", async () => {
        mockProjectAPI.listProjectCollaborators.mockResolvedValue({
          body: [],
        });

        mockCache.get.mockReturnValueOnce([
          getMockProject("proj-1", "Project 1"),
        ]);
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Collaborators",
        )?.[1];

        const result = await toolHandler({
          projectId: "proj-1",
          collaboratorNameEmailOrId: "NonExistent",
        });

        expect(mockProjectAPI.listProjectCollaborators).toHaveBeenCalledWith(
          "proj-1",
          "NonExistent",
        );
        const expectedResult = {
          data: [],
          count: 0,
          filtered: true,
        };
        expect(result.content[0].text).toBe(JSON.stringify(expectedResult));
      });

      it("should handle API errors gracefully", async () => {
        mockProjectAPI.listProjectCollaborators.mockRejectedValue(
          new Error("API request failed"),
        );

        mockCache.get.mockReturnValueOnce([
          getMockProject("proj-1", "Project 1"),
        ]);
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Collaborators",
        )?.[1];

        await expect(toolHandler({ projectId: "proj-1" })).rejects.toThrow(
          "Failed to list collaborators for project proj-1: API request failed",
        );
      });

      it("should handle null response from API", async () => {
        mockProjectAPI.listProjectCollaborators.mockResolvedValue({
          body: null,
        });

        mockCache.get.mockReturnValueOnce([
          getMockProject("proj-1", "Project 1"),
        ]);
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Collaborators",
        )?.[1];

        const result = await toolHandler({ projectId: "proj-1" });

        const expectedResult = {
          data: [],
          count: 0,
          filtered: false,
        };
        expect(result.content[0].text).toBe(JSON.stringify(expectedResult));
      });

      it("should name the current project when the API fails without a projectId", async () => {
        mockCache.get.mockReturnValueOnce(
          configuredProjects({ id: "proj-current", name: "Current" }),
        );
        mockProjectAPI.listProjectCollaborators.mockRejectedValue(
          new Error("Request failed with status 403"),
        );

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Collaborators",
        )?.[1];

        await expect(toolHandler({})).rejects.toThrow(
          "Failed to list collaborators for project proj-current: Request failed with status 403",
        );
      });

      it("should surface an unknown projectId without wrapping it as a fetch failure", async () => {
        mockCache.get.mockReturnValueOnce([
          getMockProject("proj-1", "Project 1"),
        ]);

        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Collaborators",
        )?.[1];

        const call = toolHandler({ projectId: "bad-id" });
        await expect(call).rejects.toThrow("Project with ID bad-id not found.");
        await expect(call).rejects.not.toThrow("Failed to list collaborators");
        expect(mockProjectAPI.listProjectCollaborators).not.toHaveBeenCalled();
      });

      it("should surface a missing current project without wrapping it", async () => {
        clientWithNoApiKey.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Collaborators",
        )?.[1];
        mockCache.get.mockReturnValueOnce(null);

        const call = toolHandler({});
        await expect(call).rejects.toThrow(
          "No current project found. Please provide a projectId or configure a project API key.",
        );
        await expect(call).rejects.not.toThrow("Failed to list collaborators");
      });

      it("should validate required projectId parameter", async () => {
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Collaborators",
        )?.[1];

        await expect(toolHandler({ projectId: "" })).rejects.toThrow();
      });

      it("should handle large number of collaborators", async () => {
        const manyCollaborators = Array.from({ length: 100 }, (_, i) =>
          getMockCollaborator(
            `collab-${i}`,
            `User ${i}`,
            `user${i}@example.com`,
          ),
        );

        mockProjectAPI.listProjectCollaborators.mockResolvedValue({
          body: manyCollaborators,
        });

        mockCache.get.mockReturnValueOnce([
          getMockProject("proj-1", "Project 1"),
        ]);
        client.registerTools(registerToolsSpy, getInputFunctionSpy);
        const toolHandler = registerToolsSpy.mock.calls.find(
          (call: any) => call[0].title === "List Project Collaborators",
        )?.[1];

        const result = await toolHandler({ projectId: "proj-1" });

        const response = JSON.parse(result.content[0].text);
        expect(response.count).toBe(100);
        expect(response.data.length).toBe(100);
      });
    });
  });

  describe("resource handlers", () => {
    let registerResourcesSpy: any;

    beforeEach(() => {
      registerResourcesSpy = vi.fn();
    });

    describe("Event resource handler", () => {
      it("should find event by ID across projects", async () => {
        const mockEvent = getMockEvent("event-1");
        const mockProjects = [getMockProject("proj-1", "Project 1")];

        mockCache.get.mockReturnValueOnce(mockProjects);
        mockErrorAPI.viewEventById.mockResolvedValue({ body: mockEvent });

        await client.registerResources(registerResourcesSpy);
        const resourceHandler = registerResourcesSpy.mock.calls[0][1];

        const result = await resourceHandler(
          { href: "bugsnag://event/event-1" },
          { id: "event-1" },
        );

        expect(result.contents[0].uri).toBe("bugsnag://event/event-1");
        expect(result.contents[0].text).toBe(JSON.stringify(mockEvent));
      });
    });
  });
});
