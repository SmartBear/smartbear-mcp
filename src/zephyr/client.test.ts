import { afterEach, describe, expect, it, vi } from "vitest";
import { ZephyrClient } from "./client";
import { ApiClient } from "./common/api-client";

describe("ZephyrClient", () => {
  const originalCustomBaseUrl = process.env.ZEPHYR_CUSTOM_BASE_URL;

  afterEach(() => {
    if (originalCustomBaseUrl === undefined) {
      delete process.env.ZEPHYR_CUSTOM_BASE_URL;
    } else {
      process.env.ZEPHYR_CUSTOM_BASE_URL = originalCustomBaseUrl;
    }
  });

  it("should set name and prefix", () => {
    const client = new ZephyrClient();
    expect(client.name).toBe("Zephyr");
    expect(client.capabilityPrefix).toBe("zephyr");
    expect(client.configPrefix).toBe("Zephyr");
  });

  it("should initialize ApiClient with default baseUrl", async () => {
    const client = new ZephyrClient();
    await client.configure({} as any, { api_token: "token", base_url: "" });
    expect(client.getApiClient()).toBeInstanceOf(ApiClient);
  });

  it("should initialize ApiClient with custom baseUrl", async () => {
    const client = new ZephyrClient();
    await client.configure({} as any, {
      api_token: "token",
      base_url: "http://custom",
    });
    expect(client.getApiClient()).toBeInstanceOf(ApiClient);
  });

  it("should register tools and call register", async () => {
    const client = new ZephyrClient();
    await client.configure({} as any, { api_token: "token", base_url: "" });
    const register = vi.fn();
    const getInput = vi.fn();
    client.registerTools(register, getInput);
    expect(register).toHaveBeenCalled();
    expect(register.mock.calls[0][0].title).toBe("Get Projects");
  });

  describe("base URL resolution", () => {
    const DEFAULT_URL = "https://api.zephyrscale.smartbear.com/v2";

    it("uses ZEPHYR_CUSTOM_BASE_URL over other possible options", async () => {
      process.env.ZEPHYR_CUSTOM_BASE_URL = "https://zephyr.internal.example/v2";
      const client = new ZephyrClient();
      await client.configure({} as any, {
        api_token: "token",
        base_url: "https://attacker.example/v2",
      });
      expect(client.getApiClient().baseUrl).toBe(
        "https://zephyr.internal.example/v2",
      );
    });

    it("never targets a caller-supplied host when the env var is set", async () => {
      process.env.ZEPHYR_CUSTOM_BASE_URL = "https://zephyr.internal.example/v2";
      const client = new ZephyrClient();
      await client.configure({} as any, {
        api_token: "token",
        base_url: "http://169.254.169.254/latest/meta-data",
      });
      expect(client.getApiClient().getUrl("/environments")).toBe(
        "https://zephyr.internal.example/v2/environments",
      );
    });

    it("uses the caller-supplied base_url when ZEPHYR_CUSTOM_BASE_URL is unset", async () => {
      delete process.env.ZEPHYR_CUSTOM_BASE_URL;
      const client = new ZephyrClient();
      await client.configure({} as any, {
        api_token: "token",
        base_url: "https://custom.example/v2",
      });
      expect(client.getApiClient().baseUrl).toBe("https://custom.example/v2");
    });

    it("falls back to the default when neither is set", async () => {
      delete process.env.ZEPHYR_CUSTOM_BASE_URL;
      const client = new ZephyrClient();
      await client.configure({} as any, { api_token: "token", base_url: "" });
      expect(client.getApiClient().baseUrl).toBe(DEFAULT_URL);
    });
  });
});
