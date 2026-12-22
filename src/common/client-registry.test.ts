import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { clientRegistry, isUrlConfigType } from "./client-registry";
import {
  assertSafeOutboundUrl,
  clearTrustedOutboundOrigins,
  installOutboundFetchGuard,
  OutboundUrlError,
  trustOutboundOrigin,
} from "./outbound-url";
import type { SmartBearMcpServer } from "./server";
import type { Client } from "./types";

class StatefulClient implements Client {
  name = "stateful";
  capabilityPrefix = "stateful";
  configPrefix = "Stateful";
  config = z.object({ endpoint: z.url() });

  endpoint?: string;
  configured = false;

  async configure(_server: SmartBearMcpServer, config: any): Promise<void> {
    this.endpoint = config.endpoint;
    this.configured = true;
  }

  isConfigured(): boolean {
    return this.configured;
  }

  registerTools(): Promise<void> {
    return Promise.resolve();
  }
}

describe("ClientRegistry", () => {
  let mockServer: SmartBearMcpServer;
  let mockClient: Client;
  let consoleWarnSpy: any;

  beforeEach(() => {
    // Clear the registry before each test
    clientRegistry.clear();

    // Mock server
    mockServer = {
      addClient: vi.fn(),
      isClientEnabled: vi.fn().mockReturnValue(true),
    } as any;

    // Spy on console.warn to verify warning messages
    consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    // Clear environment variables
    delete process.env.MCP_ALLOWED_ENDPOINTS;
  });

  afterEach(() => {
    consoleWarnSpy.mockRestore();
  });

  /**
   * Helper to create a mock client with all required Client properties
   */
  function createMockClient(
    name: string,
    configSchema: z.ZodObject<any>,
  ): Client {
    return {
      name,
      capabilityPrefix: name,
      configPrefix: name,
      config: configSchema,
      configure: vi.fn().mockResolvedValue(true),
      isConfigured: vi.fn().mockReturnValue(true),
      registerTools: vi.fn(),
    };
  }

  describe("configure", () => {
    it("configures and counts multiple clients correctly", async () => {
      const clientA = createMockClient(
        "client-a",
        z.object({ keyA: z.string() }),
      );
      const clientB = createMockClient(
        "client-b",
        z.object({ keyB: z.string() }),
      );
      clientRegistry.register(clientA);
      clientRegistry.register(clientB);
      await expect(
        clientRegistry.configure(mockServer, () => "https://example.com"),
      ).resolves.toBe(2);
    });

    it("doesn't count non-configured clients", async () => {
      const clientA = createMockClient(
        "client-a",
        z.object({ keyA: z.string() }),
      );
      const clientB = createMockClient(
        "client-b",
        z.object({ keyB: z.string() }),
      );
      clientB.isConfigured = vi.fn().mockReturnValue(false);
      clientRegistry.register(clientA);
      clientRegistry.register(clientB);
      await expect(
        clientRegistry.configure(mockServer, () => "https://example.com"),
      ).resolves.toBe(1);
    });

    it("skips clients missing required config by default (stdio mode)", async () => {
      const clientA = createMockClient(
        "client-a",
        z.object({ keyA: z.string() }),
      );
      clientRegistry.register(clientA);
      await expect(
        clientRegistry.configure(mockServer, (_, __) => null),
      ).resolves.toBe(0);
      expect(clientA.configure).not.toHaveBeenCalled();
    });

    it("doesn't skip clients missing optional config", async () => {
      const clientA = createMockClient(
        "client-a",
        z.object({ keyA: z.string().optional(), keyB: z.number().default(42) }),
      );
      clientRegistry.register(clientA);
      await expect(
        clientRegistry.configure(mockServer, (_, __) => null),
      ).resolves.toBe(1);
      expect(clientA.configure).toHaveBeenCalled();
    });

    it("configures clients missing required config when ignoreMissingRequiredConfigs is true (http mode)", async () => {
      const clientA = createMockClient(
        "client-a",
        z.object({ keyA: z.string() }),
      );
      clientRegistry.register(clientA);
      await expect(
        clientRegistry.configure(mockServer, (_, __) => null, true),
      ).resolves.toBe(1);
      expect(clientA.configure).toHaveBeenCalledWith(mockServer, {});
    });

    it("configures multiple clients missing required config when ignoreMissingRequiredConfigs is true", async () => {
      const clientA = createMockClient(
        "client-a",
        z.object({ keyA: z.string() }),
      );
      const clientB = createMockClient(
        "client-b",
        z.object({ keyB: z.string() }),
      );
      clientRegistry.register(clientA);
      clientRegistry.register(clientB);
      await expect(
        clientRegistry.configure(mockServer, (_, __) => null, true),
      ).resolves.toBe(2);
      expect(clientA.configure).toHaveBeenCalledWith(mockServer, {});
      expect(clientB.configure).toHaveBeenCalledWith(mockServer, {});
    });

    it("skips multiple clients missing required config when ignoreMissingRequiredConfigs is false", async () => {
      const clientA = createMockClient(
        "client-a",
        z.object({ keyA: z.string() }),
      );
      const clientB = createMockClient(
        "client-b",
        z.object({ keyB: z.string() }),
      );
      clientRegistry.register(clientA);
      clientRegistry.register(clientB);
      await expect(
        clientRegistry.configure(mockServer, (_, __) => null, false),
      ).resolves.toBe(0);
      expect(clientA.configure).not.toHaveBeenCalled();
      expect(clientB.configure).not.toHaveBeenCalled();
    });
  });

  describe("validateAllowedEndpoint", () => {
    describe("with no MCP_ALLOWED_ENDPOINTS set", () => {
      it("should allow any URL when MCP_ALLOWED_ENDPOINTS is not set", async () => {
        mockClient = createMockClient(
          "test-client",
          z.object({
            api_url: z.url(),
          }),
        );

        clientRegistry.register(mockClient);

        const result = await clientRegistry.configure(
          mockServer,
          () => "https://example.com/api",
        );

        expect(result).toBe(1);
        expect(mockClient.configure).toHaveBeenCalledWith(mockServer, {
          api_url: "https://example.com/api",
        });
      });
    });

    describe("with exact URL matching", () => {
      it("should allow URL that matches exactly", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS = "https://api.bugsnag.com";

        mockClient = createMockClient(
          "test-client",
          z.object({
            base_url: z.url(),
          }),
        );

        clientRegistry.register(mockClient);

        const result = await clientRegistry.configure(
          mockServer,
          () => "https://api.bugsnag.com",
        );

        expect(result).toBe(1);
        expect(mockClient.configure).toHaveBeenCalledWith(mockServer, {
          base_url: "https://api.bugsnag.com",
        });
      });

      it("should allow URL that matches one of multiple exact endpoints", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS =
          "https://api.bugsnag.com,https://api.swaggerhub.com";

        mockClient = createMockClient(
          "test-client",
          z.object({
            endpoint: z.url(),
          }),
        );

        clientRegistry.register(mockClient);

        const result = await clientRegistry.configure(
          mockServer,
          () => "https://api.swaggerhub.com",
        );

        expect(result).toBe(1);
        expect(mockClient.configure).toHaveBeenCalled();
      });

      it("should handle whitespace in MCP_ALLOWED_ENDPOINTS", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS =
          "  https://api.bugsnag.com  ,  https://api.swaggerhub.com  ";

        mockClient = createMockClient(
          "test-client",
          z.object({
            api_url: z.url(),
          }),
        );

        clientRegistry.register(mockClient);

        const result = await clientRegistry.configure(
          mockServer,
          () => "https://api.bugsnag.com",
        );

        expect(result).toBe(1);
        expect(mockClient.configure).toHaveBeenCalled();
      });

      it("should throw error when URL does not match any allowed endpoint", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS = "https://api.bugsnag.com";

        mockClient = createMockClient(
          "test-client",
          z.object({
            base_url: z.url(),
          }),
        );

        clientRegistry.register(mockClient);

        await expect(
          clientRegistry.configure(mockServer, () => "https://evil.com"),
        ).rejects.toThrow("URL https://evil.com is not allowed");

        expect(mockClient.configure).not.toHaveBeenCalled();
      });
    });

    describe("with regex patterns", () => {
      it("should allow URL matching simple regex pattern", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS =
          "/^https:\\/\\/.*\\.bugsnag\\.com$/";

        mockClient = createMockClient(
          "test-client",
          z.object({
            api_url: z.url(),
          }),
        );

        clientRegistry.register(mockClient);

        const result = await clientRegistry.configure(
          mockServer,
          () => "https://api.bugsnag.com",
        );

        expect(result).toBe(1);
        expect(mockClient.configure).toHaveBeenCalled();
      });

      it("should allow URL matching regex with subdomain wildcard", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS =
          "/^https:\\/\\/.*\\.example\\.com$/";

        mockClient = createMockClient(
          "test-client",
          z.object({
            endpoint: z.url(),
          }),
        );

        clientRegistry.register(mockClient);

        const result = await clientRegistry.configure(
          mockServer,
          () => "https://api.example.com",
        );

        expect(result).toBe(1);
        expect(mockClient.configure).toHaveBeenCalled();
      });

      it("should allow URL matching regex with alternatives", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS =
          "/^https:\\/\\/api\\.(bugsnag|swaggerhub|pactflow)\\.com$/";

        mockClient = createMockClient(
          "test-client",
          z.object({
            base_url: z.url(),
          }),
        );

        clientRegistry.register(mockClient);

        const result = await clientRegistry.configure(
          mockServer,
          () => "https://api.pactflow.com",
        );

        expect(result).toBe(1);
        expect(mockClient.configure).toHaveBeenCalled();
      });

      it("should allow URL matching regex with path pattern", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS =
          "/^https:\\/\\/api\\.example\\.com\\/v[12]\\/.*$/";

        mockClient = createMockClient(
          "test-client",
          z.object({
            api_url: z.url(),
          }),
        );

        clientRegistry.register(mockClient);

        const result = await clientRegistry.configure(
          mockServer,
          () => "https://api.example.com/v2/users",
        );

        expect(result).toBe(1);
        expect(mockClient.configure).toHaveBeenCalled();
      });

      it("should reject URL that doesn't match due to unescaped dots", async () => {
        // Pattern without proper escaping would match any character instead of literal dot
        process.env.MCP_ALLOWED_ENDPOINTS =
          "/^https:\\/\\/api\\.example\\.com$/";

        mockClient = createMockClient(
          "test-client",
          z.object({
            endpoint: z.url(),
          }),
        );

        clientRegistry.register(mockClient);

        // This should NOT match because dots are properly escaped
        await expect(
          clientRegistry.configure(mockServer, () => "https://apiaexampleacom"),
        ).rejects.toThrow("URL https://apiaexampleacom is not allowed");

        expect(mockClient.configure).not.toHaveBeenCalled();
      });

      it("should throw error when URL does not match regex pattern", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS =
          "/^https:\\/\\/.*\\.bugsnag\\.com$/";

        mockClient = createMockClient(
          "test-client",
          z.object({
            endpoint: z.url(),
          }),
        );

        clientRegistry.register(mockClient);

        await expect(
          clientRegistry.configure(mockServer, () => "https://evil.com"),
        ).rejects.toThrow("URL https://evil.com is not allowed");

        expect(mockClient.configure).not.toHaveBeenCalled();
      });

      it("should handle invalid regex pattern gracefully", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS = "/[invalid(/";

        mockClient = createMockClient(
          "test-client",
          z.object({
            api_url: z.url(),
          }),
        );

        clientRegistry.register(mockClient);

        await expect(
          clientRegistry.configure(mockServer, () => "https://api.bugsnag.com"),
        ).rejects.toThrow("URL https://api.bugsnag.com is not allowed");

        expect(consoleWarnSpy).toHaveBeenCalledWith(
          expect.stringContaining(
            "Invalid regex pattern in MCP_ALLOWED_ENDPOINTS",
          ),
        );
        expect(mockClient.configure).not.toHaveBeenCalled();
      });
    });

    describe("with mixed exact and regex patterns", () => {
      it("should allow URL matching either exact or regex", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS =
          "https://exact-match.com,/^https:\\/\\/.*\\.example\\.com$/";

        mockClient = createMockClient(
          "test-client",
          z.object({
            api_url: z.url(),
          }),
        );

        clientRegistry.register(mockClient);

        // Test exact match
        let result = await clientRegistry.configure(
          mockServer,
          () => "https://exact-match.com",
        );
        expect(result).toBe(1);

        // Reset for next test
        vi.mocked(mockClient.configure).mockClear();
        vi.mocked(mockServer.addClient).mockClear();

        // Test regex match
        result = await clientRegistry.configure(
          mockServer,
          () => "https://api.example.com",
        );
        expect(result).toBe(1);
      });

      it("should throw error when URL matches neither exact nor regex", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS =
          "https://exact-match.com,/^https:\\/\\/.*\\.example\\.com$/";

        mockClient = createMockClient(
          "test-client",
          z.object({
            endpoint: z.url(),
          }),
        );

        clientRegistry.register(mockClient);

        await expect(
          clientRegistry.configure(mockServer, () => "https://evil.com"),
        ).rejects.toThrow("URL https://evil.com is not allowed");
      });
    });

    describe("with optional URL fields", () => {
      it("should allow optional URL fields that are not provided", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS = "https://api.bugsnag.com";

        mockClient = createMockClient(
          "test-client",
          z.object({
            api_url: z.url().optional(),
            api_key: z.string(),
          }),
        );

        clientRegistry.register(mockClient);

        const result = await clientRegistry.configure(
          mockServer,
          (_client, key) => (key === "api_key" ? "test-key" : null),
        );

        expect(result).toBe(1);
        expect(mockClient.configure).toHaveBeenCalledWith(mockServer, {
          api_key: "test-key",
        });
      });

      it("should validate optional URL fields when provided", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS = "https://api.bugsnag.com";

        mockClient = createMockClient(
          "test-client",
          z.object({
            api_url: z.url().optional(),
          }),
        );

        clientRegistry.register(mockClient);

        await expect(
          clientRegistry.configure(mockServer, () => "https://evil.com"),
        ).rejects.toThrow("URL https://evil.com is not allowed");

        expect(mockClient.configure).not.toHaveBeenCalled();
      });
    });

    describe("with non-URL fields", () => {
      it("should not validate non-URL string fields", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS = "https://api.bugsnag.com";

        mockClient = createMockClient(
          "test-client",
          z.object({
            api_key: z.string(),
            username: z.string(),
          }),
        );

        clientRegistry.register(mockClient);

        const result = await clientRegistry.configure(
          mockServer,
          (_client, key) => (key === "api_key" ? "test-key" : "test-user"),
        );

        expect(result).toBe(1);
        expect(mockClient.configure).toHaveBeenCalledWith(mockServer, {
          api_key: "test-key",
          username: "test-user",
        });
      });
    });

    describe("with multiple clients", () => {
      it("should validate URLs independently and skip invalid clients", async () => {
        process.env.MCP_ALLOWED_ENDPOINTS = "https://api.bugsnag.com";

        const validClient = createMockClient(
          "valid-client",
          z.object({
            api_url: z.url(),
          }),
        );

        const invalidClient = createMockClient(
          "invalid-client",
          z.object({
            base_url: z.url(),
          }),
        );

        clientRegistry.register(validClient);
        clientRegistry.register(invalidClient);

        // The configure method will process both clients
        // Valid client should be configured, invalid one should be skipped
        await expect(
          clientRegistry.configure(mockServer, (client) =>
            client.name === "valid-client"
              ? "https://api.bugsnag.com"
              : "https://evil.com",
          ),
        ).rejects.toThrow("URL https://evil.com is not allowed");

        // Valid client should be configured before the error
        expect(validClient.configure).toHaveBeenCalledWith(mockServer, {
          api_url: "https://api.bugsnag.com",
        });
        // Invalid client should not be configured
        expect(invalidClient.configure).not.toHaveBeenCalled();
      });
    });

    it("clones class-based clients so each session gets its own state", async () => {
      const original = new StatefulClient();
      clientRegistry.register(original);

      const getConfig = vi
        .fn()
        .mockReturnValueOnce("https://first.example.com")
        .mockReturnValueOnce("https://second.example.com");

      const firstCount = await clientRegistry.configure(mockServer, getConfig);
      const secondCount = await clientRegistry.configure(mockServer, getConfig);

      expect(firstCount).toBe(1);
      expect(secondCount).toBe(1);

      const added = vi
        .mocked(mockServer.addClient)
        .mock.calls.map((call) => call[0] as StatefulClient);
      expect(added.length).toBe(2);
      expect(added[0]).not.toBe(original);
      expect(added[1]).not.toBe(original);
      expect(added[0]).not.toBe(added[1]);
      expect(added[0].endpoint).toBe("https://first.example.com");
      expect(added[1].endpoint).toBe("https://second.example.com");
      expect(original.endpoint).toBeUndefined();
    });
  });

  describe("isUrlConfigType", () => {
    it("detects z.url() and z.string().url() (zod v4 ZodString format)", () => {
      expect(isUrlConfigType(z.url())).toBe(true);
      expect(isUrlConfigType(z.url().optional())).toBe(true);
      expect(isUrlConfigType(z.string().url().optional())).toBe(true);
      expect(
        isUrlConfigType(z.string().url().optional().default("https://x.com")),
      ).toBe(true);
      expect(isUrlConfigType(z.string())).toBe(false);
      expect(isUrlConfigType(z.string().email())).toBe(false);
    });
  });

  describe("allowlist applies to z.string().url() config", () => {
    // Dot-free host: the allowlist entry is an exact match, not a regex.
    const allowed = "http://allowed-host:8080";

    it("rejects disallowed URL for z.string().url() fields", async () => {
      process.env.MCP_ALLOWED_ENDPOINTS = allowed;
      mockClient = createMockClient(
        "test-client",
        z.object({ endpoint: z.string().url().optional() }),
      );
      clientRegistry.register(mockClient);

      await expect(
        clientRegistry.configure(mockServer, () => "http://169.254.169.254/"),
      ).rejects.toThrow("is not allowed");
      expect(mockClient.configure).not.toHaveBeenCalled();
    });

    it("accepts an allowlisted URL for z.string().url() fields", async () => {
      process.env.MCP_ALLOWED_ENDPOINTS = allowed;
      mockClient = createMockClient(
        "test-client",
        z.object({ endpoint: z.string().url().optional() }),
      );
      clientRegistry.register(mockClient);

      await expect(
        clientRegistry.configure(mockServer, () => allowed),
      ).resolves.toBe(1);
    });
  });

  describe("SSRF protection when the outbound fetch guard is installed", () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      globalThis.fetch = vi.fn() as unknown as typeof fetch;
      installOutboundFetchGuard();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it.each([
      "http://169.254.169.254/latest/meta-data/iam/security-credentials/?",
      "http://127.0.0.1:2375",
      "http://localhost:2375",
      "https://api.example.com/?",
      "file:///etc/passwd",
    ])("rejects unsafe base URL %s", async (value) => {
      mockClient = createMockClient(
        "test-client",
        z.object({ endpoint: z.string().url().optional() }),
      );
      clientRegistry.register(mockClient);

      await expect(
        clientRegistry.configure(mockServer, () => value),
      ).rejects.toThrow();
      expect(mockClient.configure).not.toHaveBeenCalled();
    });

    it("does not check non-URL config values", async () => {
      mockClient = createMockClient(
        "test-client",
        z.object({ token: z.string() }),
      );
      clientRegistry.register(mockClient);

      await expect(
        clientRegistry.configure(mockServer, () => "http://127.0.0.1"),
      ).resolves.toBe(1);
    });

    describe("validateCallerUrl (DASH-10306)", () => {
      afterEach(() => {
        delete process.env.TEST_CLIENT_ENDPOINT;
      });

      function clientWithPolicy() {
        const client = createMockClient(
          "test-client",
          z.object({ endpoint: z.url().optional() }),
        );
        client.validateCallerUrl = vi.fn(() => {
          throw new OutboundUrlError("endpoint is not allowed");
        });
        clientRegistry.register(client);
        return client;
      }

      it("rejects a caller URL before resolving its host", async () => {
        const client = clientWithPolicy();
        // .invalid never resolves: if the host were looked up first, the
        // error would be "Unable to resolve host".
        await expect(
          clientRegistry.configure(
            mockServer,
            () => "https://internal-service.invalid",
          ),
        ).rejects.toThrow("endpoint is not allowed");
        expect(client.validateCallerUrl).toHaveBeenCalledWith(
          "endpoint",
          "https://internal-service.invalid",
        );
        expect(client.configure).not.toHaveBeenCalled();
      });

      it("reports the rejection through onRejected", async () => {
        clientWithPolicy();
        const onRejected = vi.fn();
        await expect(
          clientRegistry.configure(
            mockServer,
            () => "https://internal-service.invalid",
            false,
            onRejected,
          ),
        ).resolves.toBe(0);
        expect(onRejected.mock.calls[0][1].message).toBe(
          "endpoint is not allowed",
        );
      });

      it("is not applied to the operator's own environment value", async () => {
        process.env.TEST_CLIENT_ENDPOINT = "https://8.8.8.8";
        const client = clientWithPolicy();
        await expect(
          clientRegistry.configure(mockServer, () => "https://8.8.8.8"),
        ).resolves.toBe(1);
        expect(client.validateCallerUrl).not.toHaveBeenCalled();
      });
    });
  });

  describe("on-premise: operator-configured endpoints", () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      globalThis.fetch = vi.fn() as unknown as typeof fetch;
      installOutboundFetchGuard();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
      clearTrustedOutboundOrigins();
    });

    it("trusts URL env vars and exact allowlist entries, not regex entries or non-URL options", () => {
      clientRegistry.register(
        createMockClient(
          "Onprem",
          z.object({ base_url: z.url(), token: z.string() }),
        ),
      );
      const trusted = clientRegistry.trustOperatorConfiguredEndpoints({
        ONPREM_BASE_URL: "http://10.1.2.3:8080",
        ONPREM_TOKEN: "http://192.168.0.9",
        MCP_ALLOWED_ENDPOINTS:
          "https://broker.internal, /^https:\\/\\/.*\\.corp$/",
      });
      expect(trusted.sort()).toEqual([
        "http://10.1.2.3:8080",
        "https://broker.internal",
      ]);
    });

    it("does not trust invalid operator base URLs and warns by variable name", () => {
      clientRegistry.register({
        ...createMockClient(
          "Zephyr",
          z.object({ base_url: z.url().optional() }),
        ),
        operatorUrlEnvVars: ["ZEPHYR_CUSTOM_BASE_URL"],
      });
      expect(
        clientRegistry.trustOperatorConfiguredEndpoints({
          ZEPHYR_CUSTOM_BASE_URL: "http://zephyr.internal/api?tenant=1",
          ZEPHYR_BASE_URL: "http://user:secret@zephyr.internal/api",
        }),
      ).toEqual([]);
      const warnings = consoleWarnSpy.mock.calls.map((c: unknown[]) =>
        String(c[0]),
      );
      expect(warnings).toEqual(
        expect.arrayContaining([
          expect.stringContaining("ZEPHYR_CUSTOM_BASE_URL"),
          expect.stringContaining("ZEPHYR_BASE_URL"),
        ]),
      );
      expect(warnings.join("\n")).not.toContain("secret");
    });

    it("trusts extra base-URL env vars a client declares (e.g. ZEPHYR_CUSTOM_BASE_URL)", () => {
      clientRegistry.register({
        ...createMockClient(
          "Zephyr",
          z.object({ base_url: z.url().optional() }),
        ),
        operatorUrlEnvVars: ["ZEPHYR_CUSTOM_BASE_URL"],
      });
      expect(
        clientRegistry.trustOperatorConfiguredEndpoints({
          ZEPHYR_CUSTOM_BASE_URL: "http://zephyr.corp.local/v2",
        }),
      ).toEqual(["http://zephyr.corp.local"]);
    });

    it("configures a client whose env var base URL is on a private network", async () => {
      mockClient = createMockClient("Onprem", z.object({ base_url: z.url() }));
      clientRegistry.register(mockClient);
      clientRegistry.trustOperatorConfiguredEndpoints({
        ONPREM_BASE_URL: "http://10.1.2.3:8080",
      });

      await expect(
        clientRegistry.configure(mockServer, () => "http://10.1.2.3:8080"),
      ).resolves.toBe(1);
      expect(mockClient.configure).toHaveBeenCalled();
    });

    it("still rejects a caller-supplied private URL on a different host", async () => {
      mockClient = createMockClient("Onprem", z.object({ base_url: z.url() }));
      clientRegistry.register(mockClient);
      clientRegistry.trustOperatorConfiguredEndpoints({
        ONPREM_BASE_URL: "http://10.1.2.3:8080",
      });

      await expect(
        clientRegistry.configure(
          mockServer,
          () => "http://169.254.169.254/latest/",
        ),
      ).rejects.toThrow();
      expect(mockClient.configure).not.toHaveBeenCalled();
    });
  });

  describe("caller-supplied URLs with the operator's credentials", () => {
    const originalFetch = globalThis.fetch;
    const saved = { ...process.env };

    beforeEach(() => {
      globalThis.fetch = vi.fn() as unknown as typeof fetch;
      installOutboundFetchGuard();
      process.env.SECURED_AUTH_TOKEN = "operator-secret";
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
      clearTrustedOutboundOrigins();
      process.env = { ...saved };
    });

    function register() {
      mockClient = createMockClient(
        "Secured",
        z.object({ auth_token: z.string(), endpoint: z.url().optional() }),
      );
      clientRegistry.register(mockClient);
    }

    // Simulates HTTP-mode lookup: request value first, then the env var.
    const lookup =
      (request: Record<string, string>) => (_client: Client, key: string) =>
        request[key] ?? process.env[`SECURED_${key.toUpperCase()}`] ?? null;

    it("rejects a caller endpoint when the token comes from the environment", async () => {
      register();
      await expect(
        clientRegistry.configure(
          mockServer,
          lookup({ endpoint: "http://8.8.8.8" }),
        ),
      ).rejects.toThrow(/cannot be overridden by the request/);
      expect(mockClient.configure).not.toHaveBeenCalled();
    });

    it("allows a caller endpoint when the caller brings their own token", async () => {
      register();
      await expect(
        clientRegistry.configure(
          mockServer,
          lookup({ endpoint: "http://8.8.8.8", auth_token: "caller-token" }),
        ),
      ).resolves.toBe(1);
    });

    it("allows the operator's own endpoint with the operator's token", async () => {
      process.env.SECURED_ENDPOINT = "http://8.8.8.8";
      register();
      await expect(
        clientRegistry.configure(mockServer, lookup({})),
      ).resolves.toBe(1);
    });

    it("allows a caller endpoint that is an exact MCP_ALLOWED_ENDPOINTS entry", async () => {
      process.env.MCP_ALLOWED_ENDPOINTS = "http://8.8.8.8";
      register();
      clientRegistry.trustOperatorConfiguredEndpoints();
      await expect(
        clientRegistry.configure(
          mockServer,
          lookup({ endpoint: "http://8.8.8.8" }),
        ),
      ).resolves.toBe(1);
    });

    it("rejects a caller endpoint that only matches a regex allowlist entry", async () => {
      process.env.MCP_ALLOWED_ENDPOINTS = "/^http:\\/\\/8\\.8\\.8\\.\\d+$/";
      register();
      clientRegistry.trustOperatorConfiguredEndpoints();
      await expect(
        clientRegistry.configure(
          mockServer,
          lookup({ endpoint: "http://8.8.8.8" }),
        ),
      ).rejects.toThrow(/cannot be overridden by the request/);
      expect(mockClient.configure).not.toHaveBeenCalled();
    });
  });

  describe("operator URLs are scoped to their own product", () => {
    const originalFetch = globalThis.fetch;
    const saved = { ...process.env };

    beforeEach(() => {
      globalThis.fetch = vi.fn() as unknown as typeof fetch;
      installOutboundFetchGuard();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
      clearTrustedOutboundOrigins();
      process.env = { ...saved };
    });

    it("rejects a caller URL that points at another product's private server", async () => {
      process.env.COLLAB_BASE_URL = "http://10.0.0.5:8080";
      process.env.BUG_AUTH_TOKEN = "operator-secret";
      clientRegistry.register(
        createMockClient("Collab", z.object({ base_url: z.url() })),
      );
      const bug = createMockClient(
        "Bug",
        z.object({ auth_token: z.string(), endpoint: z.url().optional() }),
      );
      clientRegistry.register(bug);
      clientRegistry.trustOperatorConfiguredEndpoints();

      const request: Record<string, string> = {
        "Bug.endpoint": "http://10.0.0.5:8080",
      };
      await expect(
        clientRegistry.configure(
          mockServer,
          (client, key) =>
            request[`${client.configPrefix}.${key}`] ??
            process.env[
              `${client.configPrefix.toUpperCase()}_${key.toUpperCase()}`
            ] ??
            null,
        ),
      ).rejects.toThrow(/10\.0\.0\.5/);
      expect(bug.configure).not.toHaveBeenCalled();
    });

    it("does not check the operator's own URL against MCP_ALLOWED_ENDPOINTS", async () => {
      process.env.MCP_ALLOWED_ENDPOINTS = "https://caller-endpoint.example";
      process.env.COLLAB_BASE_URL = "http://10.0.0.5:8080";
      clientRegistry.register(
        createMockClient("Collab", z.object({ base_url: z.url() })),
      );
      clientRegistry.trustOperatorConfiguredEndpoints();

      await expect(
        clientRegistry.configure(
          mockServer,
          () => process.env.COLLAB_BASE_URL ?? null,
        ),
      ).resolves.toBe(1);
    });

    it("still checks a caller URL against MCP_ALLOWED_ENDPOINTS", async () => {
      process.env.MCP_ALLOWED_ENDPOINTS = "https://caller-endpoint.example";
      process.env.COLLAB_BASE_URL = "http://10.0.0.5:8080";
      clientRegistry.register(
        createMockClient("Collab", z.object({ base_url: z.url() })),
      );

      await expect(
        clientRegistry.configure(mockServer, () => "https://other.example"),
      ).rejects.toThrow("is not allowed");
    });
  });

  describe("onRejected (per-product URL policy errors)", () => {
    afterEach(() => {
      delete process.env.MCP_ALLOWED_ENDPOINTS;
    });

    it("skips the rejected product, reports it, and configures the rest", async () => {
      process.env.MCP_ALLOWED_ENDPOINTS = "https://allowed.example";
      const bad = createMockClient(
        "Bad",
        z.object({ endpoint: z.url().optional() }),
      );
      const good = createMockClient("Good", z.object({ token: z.string() }));
      clientRegistry.register(bad);
      clientRegistry.register(good);
      const onRejected = vi.fn();

      await expect(
        clientRegistry.configure(
          mockServer,
          (client) =>
            client.name === "Bad" ? "https://evil.example" : "token",
          false,
          onRejected,
        ),
      ).resolves.toBe(1);

      expect(bad.configure).not.toHaveBeenCalled();
      expect(good.configure).toHaveBeenCalled();
      expect(onRejected).toHaveBeenCalledTimes(1);
      expect(onRejected.mock.calls[0][0].name).toBe("Bad");
      expect(onRejected.mock.calls[0][1]).toBeInstanceOf(OutboundUrlError);
    });

    it("does not skip a product whose registration fails part-way", async () => {
      const client = createMockClient("Half", z.object({ token: z.string() }));
      clientRegistry.register(client);
      vi.mocked(mockServer.addClient).mockRejectedValue(
        new OutboundUrlError("Requests to 10.0.0.5 are not allowed"),
      );
      const onRejected = vi.fn();

      await expect(
        clientRegistry.configure(mockServer, () => "token", false, onRejected),
      ).rejects.toThrow(OutboundUrlError);
      expect(onRejected).not.toHaveBeenCalled();
    });

    it("still throws errors that are not URL policy errors", async () => {
      const broken = createMockClient(
        "Broken",
        z.object({ token: z.string() }),
      );
      vi.mocked(broken.configure).mockRejectedValue(new Error("boom"));
      clientRegistry.register(broken);

      await expect(
        clientRegistry.configure(mockServer, () => "token", false, vi.fn()),
      ).rejects.toThrow("boom");
    });
  });

  describe("registration runs inside the product's outbound scope", () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      globalThis.fetch = vi.fn() as unknown as typeof fetch;
      installOutboundFetchGuard();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
      clearTrustedOutboundOrigins();
    });

    it("does not let registration reach another product's private origin", async () => {
      trustOutboundOrigin("http://10.0.0.5:8080/", "Other");
      clientRegistry.register(
        createMockClient("Registering", z.object({ token: z.string() })),
      );
      // e.g. PactFlow's registerTools entitlement check
      vi.mocked(mockServer.addClient).mockImplementation(async () => {
        await assertSafeOutboundUrl("http://10.0.0.5:8080/");
      });

      await expect(
        clientRegistry.configure(mockServer, () => "token"),
      ).rejects.toThrow(OutboundUrlError);
    });

    it("lets registration reach the product's own private origin", async () => {
      trustOutboundOrigin("http://10.0.0.5:8080/", "Registering");
      clientRegistry.register(
        createMockClient("Registering", z.object({ token: z.string() })),
      );
      vi.mocked(mockServer.addClient).mockImplementation(async () => {
        await assertSafeOutboundUrl("http://10.0.0.5:8080/");
      });

      await expect(
        clientRegistry.configure(mockServer, () => "token"),
      ).resolves.toBe(1);
    });
  });
});
