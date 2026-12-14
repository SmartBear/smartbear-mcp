import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(),
}));

import { lookup } from "node:dns/promises";
import {
  assertSafeBaseUrl,
  assertSafeOutboundUrl,
  clearTrustedOutboundOrigins,
  installOutboundFetchGuard,
  isBlockedAddress,
  isOutboundGuardEnabled,
  OutboundUrlError,
  runWithOutboundClientScope,
  trustOutboundOrigin,
} from "./outbound-url";

const mockLookup = vi.mocked(lookup) as unknown as ReturnType<typeof vi.fn>;

describe("isBlockedAddress", () => {
  it.each([
    "169.254.169.254",
    "127.0.0.1",
    "10.1.2.3",
    "172.17.0.1",
    "192.168.1.1",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "::",
    "fd00:ec2::254",
    "fe80::1",
    "::ffff:169.254.169.254",
    "::ffff:a9fe:a9fe",
    "[::1]",
    // every spelling of IPv6 forms that embed 169.254.169.254 / 127.0.0.1
    "0:0:0:0:0:ffff:a9fe:a9fe",
    "0000:0000:0000:0000:0000:ffff:a9fe:a9fe",
    "0:0:0:0:0:ffff:169.254.169.254",
    "::ffff:0:a9fe:a9fe",
    "0:0:0:0:ffff:0:a9fe:a9fe",
    "::ffff:0:169.254.169.254",
    "0:0:0:0:0:0:a9fe:a9fe",
    "::a9fe:a9fe",
    "0:0:0:0:0:ffff:7f00:1",
  ])("blocks %s", (ip) => {
    expect(isBlockedAddress(ip)).toBe(true);
  });

  it.each([
    "8.8.8.8",
    "52.1.2.3",
    "2606:4700:4700::1111",
    // embeds a public IPv4 address
    "::ffff:808:808",
    "0:0:0:0:0:ffff:8.8.8.8",
    "::ffff:0:808:808",
  ])("allows %s", (ip) => {
    expect(isBlockedAddress(ip)).toBe(false);
  });
});

describe("assertSafeOutboundUrl", () => {
  beforeEach(() => {
    mockLookup.mockReset();
  });

  it.each([
    "http://169.254.169.254/latest/meta-data/",
    "http://localhost:2375/containers/json",
    "http://127.0.0.1/",
    "http://[::1]/",
    "http://[fd00:ec2::254]/",
    "http://2852039166/", // 169.254.169.254 as a decimal integer
    "http://[::ffff:0:a9fe:a9fe]/", // IPv4-translated 169.254.169.254
    "http://[0:0:0:0:0:ffff:a9fe:a9fe]/", // expanded IPv4-mapped
    "http://0xa9fea9fe/", // 169.254.169.254 in hex
    "http://foo.localhost/",
  ])("rejects private destination %s", async (url) => {
    await expect(assertSafeOutboundUrl(url)).rejects.toThrow(OutboundUrlError);
  });

  it.each([
    "file:///etc/passwd",
    "gopher://x/",
    "ftp://example.com/",
  ])("rejects non-http protocol %s", async (url) => {
    await expect(assertSafeOutboundUrl(url)).rejects.toThrow(/protocol/);
  });

  it("rejects URLs with credentials", async () => {
    await expect(
      assertSafeOutboundUrl("https://user:pass@api.bugsnag.com/"),
    ).rejects.toThrow(/credentials/);
  });

  it("rejects hostnames that resolve to private addresses", async () => {
    mockLookup.mockResolvedValue([{ address: "169.254.169.254", family: 4 }]);
    await expect(
      assertSafeOutboundUrl("https://metadata.attacker.example/", {
        resolveDns: true,
      }),
    ).rejects.toThrow(/resolves to a private network address/);
  });

  it("rejects when any resolved address is private", async () => {
    mockLookup.mockResolvedValue([
      { address: "52.1.2.3", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ]);
    await expect(
      assertSafeOutboundUrl("https://mixed.example/", { resolveDns: true }),
    ).rejects.toThrow(OutboundUrlError);
  });

  it("allows public hosts", async () => {
    mockLookup.mockResolvedValue([{ address: "52.1.2.3", family: 4 }]);
    await expect(
      assertSafeOutboundUrl("https://api.bugsnag.com/user", {
        resolveDns: true,
      }),
    ).resolves.toBeInstanceOf(URL);
  });
});

describe("assertSafeBaseUrl", () => {
  it("rejects base URLs with a query string (appended paths become query params)", async () => {
    await expect(
      assertSafeBaseUrl("https://api.example.com/x?"),
    ).rejects.toThrow(/query string or fragment/);
    await expect(
      assertSafeBaseUrl("https://api.example.com/x?a=1"),
    ).rejects.toThrow(/query string or fragment/);
  });

  it("rejects base URLs with a fragment", async () => {
    await expect(
      assertSafeBaseUrl("https://api.example.com/#"),
    ).rejects.toThrow(/query string or fragment/);
  });

  it("allows plain base URLs", async () => {
    await expect(
      assertSafeBaseUrl("https://api.example.com/v1"),
    ).resolves.toBeInstanceOf(URL);
  });
});

describe("installOutboundFetchGuard", () => {
  const originalFetch = globalThis.fetch;
  let innerFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockLookup.mockReset();
    mockLookup.mockResolvedValue([{ address: "52.1.2.3", family: 4 }]);
    innerFetch = vi.fn();
    globalThis.fetch = innerFetch as unknown as typeof fetch;
    installOutboundFetchGuard();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("reports itself as enabled", () => {
    expect(isOutboundGuardEnabled()).toBe(true);
  });

  it("is idempotent", () => {
    const guarded = globalThis.fetch;
    installOutboundFetchGuard();
    expect(globalThis.fetch).toBe(guarded);
  });

  it("blocks requests to the metadata service", async () => {
    await expect(
      fetch("http://169.254.169.254/latest/meta-data/?/user/organizations"),
    ).rejects.toThrow(OutboundUrlError);
    expect(innerFetch).not.toHaveBeenCalled();
  });

  it("blocks hostnames resolving to private addresses", async () => {
    mockLookup.mockResolvedValue([{ address: "172.17.0.1", family: 4 }]);
    await expect(fetch("http://docker.attacker.example:2375/")).rejects.toThrow(
      OutboundUrlError,
    );
    expect(innerFetch).not.toHaveBeenCalled();
  });

  it("passes through allowed requests", async () => {
    innerFetch.mockResolvedValue(new Response("ok", { status: 200 }));
    const res = await fetch("https://api.bugsnag.com/user");
    expect(await res.text()).toBe("ok");
    expect(innerFetch).toHaveBeenCalledWith(
      "https://api.bugsnag.com/user",
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it("blocks redirects to private addresses", async () => {
    innerFetch.mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data/" },
      }),
    );
    await expect(fetch("https://public.example/redirect")).rejects.toThrow(
      OutboundUrlError,
    );
    expect(innerFetch).toHaveBeenCalledTimes(1);
  });

  it("follows safe redirects and strips credentials cross-origin", async () => {
    innerFetch
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "https://other.example/final" },
        }),
      )
      .mockResolvedValueOnce(new Response("done", { status: 200 }));

    const res = await fetch("https://api.example.com/start", {
      headers: { Authorization: "token secret" },
    });
    expect(await res.text()).toBe("done");
    const secondInit = innerFetch.mock.calls[1][1] as RequestInit;
    expect(innerFetch.mock.calls[1][0]).toBe("https://other.example/final");
    expect(new Headers(secondInit.headers).get("authorization")).toBeNull();
  });

  it("keeps credentials on same-origin redirects", async () => {
    innerFetch
      .mockResolvedValueOnce(
        new Response(null, { status: 301, headers: { location: "/v2/start" } }),
      )
      .mockResolvedValueOnce(new Response("done", { status: 200 }));

    await fetch("https://api.example.com/start", {
      headers: { Authorization: "token secret" },
    });
    const secondInit = innerFetch.mock.calls[1][1] as RequestInit;
    expect(innerFetch.mock.calls[1][0]).toBe(
      "https://api.example.com/v2/start",
    );
    expect(new Headers(secondInit.headers).get("authorization")).toBe(
      "token secret",
    );
  });

  it("gives up after too many redirects", async () => {
    innerFetch.mockImplementation(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://api.example.com/loop" },
        }),
    );
    await expect(fetch("https://api.example.com/loop")).rejects.toThrow(
      /Too many redirects/,
    );
  });

  it("rejects cross-origin 307/308 redirects that would resend the body", async () => {
    for (const status of [307, 308]) {
      innerFetch.mockReset();
      innerFetch.mockResolvedValue(
        new Response(null, {
          status,
          headers: { location: "https://other.example/login" },
        }),
      );
      await expect(
        fetch("https://collab.example/services/json/v1", {
          method: "POST",
          body: JSON.stringify({ login: "u", ticket: "secret" }),
        }),
      ).rejects.toThrow(/resend the request body/);
      expect(innerFetch).toHaveBeenCalledTimes(1);
    }
  });

  it("follows same-origin 307 redirects with the body", async () => {
    innerFetch
      .mockResolvedValueOnce(
        new Response(null, { status: 307, headers: { location: "/v2" } }),
      )
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    const res = await fetch("https://collab.example/v1", {
      method: "POST",
      body: "payload",
    });
    expect(res.status).toBe(200);
    const secondInit = innerFetch.mock.calls[1][1] as RequestInit;
    expect(secondInit.method).toBe("POST");
    expect(secondInit.body).toBe("payload");
  });

  it("follows a cross-origin 302 after a POST as a GET without the body", async () => {
    innerFetch
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "https://other.example/done" },
        }),
      )
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    const res = await fetch("https://api.example.com/submit", {
      method: "POST",
      body: "payload",
    });
    expect(res.status).toBe(200);
    const secondInit = innerFetch.mock.calls[1][1] as RequestInit;
    expect(secondInit.method).toBe("GET");
    expect(secondInit.body).toBeUndefined();
  });

  it.each([
    300, 304,
  ])("does not follow a %i response with a Location header", async (status) => {
    innerFetch.mockResolvedValue(
      new Response(null, {
        status,
        headers: { location: "https://api.example.com/elsewhere" },
      }),
    );
    const res = await fetch("https://api.example.com/");
    expect(res.status).toBe(status);
    expect(innerFetch).toHaveBeenCalledTimes(1);
  });

  it("follows a chain of exactly 20 redirects (the Fetch limit)", async () => {
    for (let i = 0; i < 20; i++) {
      innerFetch.mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: `https://api.example.com/hop${i + 1}` },
        }),
      );
    }
    innerFetch.mockResolvedValueOnce(new Response("final", { status: 200 }));
    const res = await fetch("https://api.example.com/hop0");
    expect(await res.text()).toBe("final");
    expect(innerFetch).toHaveBeenCalledTimes(21);
  });

  describe("cancels the redirect body before rejecting", () => {
    function redirectWithBody(status: number, location: string) {
      const cancel = vi.fn().mockResolvedValue(undefined);
      const response = new Response(null, {
        status,
        headers: { location },
      });
      Object.defineProperty(response, "body", { value: { cancel } });
      return { response, cancel };
    }

    it("for an unsafe redirect target", async () => {
      const { response, cancel } = redirectWithBody(
        302,
        "http://169.254.169.254/",
      );
      innerFetch.mockResolvedValue(response);
      await expect(fetch("https://api.example.com/")).rejects.toThrow(
        OutboundUrlError,
      );
      expect(cancel).toHaveBeenCalled();
    });

    it("for an invalid Location header", async () => {
      const { response, cancel } = redirectWithBody(302, "http://[bad");
      innerFetch.mockResolvedValue(response);
      await expect(fetch("https://api.example.com/")).rejects.toThrow();
      expect(cancel).toHaveBeenCalled();
    });

    it("when the redirect limit is exceeded", async () => {
      const cancels: ReturnType<typeof vi.fn>[] = [];
      innerFetch.mockImplementation(async () => {
        const { response, cancel } = redirectWithBody(
          302,
          "https://api.example.com/loop",
        );
        cancels.push(cancel);
        return response;
      });
      await expect(fetch("https://api.example.com/loop")).rejects.toThrow(
        /Too many redirects/,
      );
      expect(cancels.length).toBe(21);
      for (const cancel of cancels) expect(cancel).toHaveBeenCalled();
    });

    it("for a cross-origin redirect that would resend the body", async () => {
      const { response, cancel } = redirectWithBody(
        307,
        "https://other.example/",
      );
      innerFetch.mockResolvedValue(response);
      await expect(
        fetch("https://api.example.com/", { method: "POST", body: "x" }),
      ).rejects.toThrow(/resend the request body/);
      expect(cancel).toHaveBeenCalled();
    });
  });

  it("respects an explicit redirect: 'manual' from the caller", async () => {
    innerFetch.mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/" },
      }),
    );
    const res = await fetch("https://api.example.com/", { redirect: "manual" });
    expect(res.status).toBe(302);
  });
});

describe("trusted (operator-configured) origins", () => {
  beforeEach(() => {
    mockLookup.mockReset();
  });

  afterEach(() => {
    clearTrustedOutboundOrigins();
  });

  it("allows a trusted private IP literal", async () => {
    expect(trustOutboundOrigin("http://10.0.0.5:8080/")).toBe(
      "http://10.0.0.5:8080",
    );
    await expect(
      assertSafeOutboundUrl("http://10.0.0.5:8080/api", { resolveDns: true }),
    ).resolves.toBeInstanceOf(URL);
  });

  it("allows a trusted hostname that resolves to a private address", async () => {
    mockLookup.mockResolvedValue([{ address: "192.168.1.20", family: 4 }]);
    trustOutboundOrigin("https://Collab.Corp.Local/");
    await expect(
      assertSafeBaseUrl("https://collab.corp.local", { resolveDns: true }),
    ).resolves.toBeInstanceOf(URL);
    expect(mockLookup).not.toHaveBeenCalled();
  });

  it("still blocks other private hosts", async () => {
    trustOutboundOrigin("http://10.0.0.5/");
    await expect(
      assertSafeOutboundUrl("http://169.254.169.254/"),
    ).rejects.toThrow(OutboundUrlError);
    await expect(assertSafeOutboundUrl("http://10.0.0.6/")).rejects.toThrow(
      OutboundUrlError,
    );
  });

  it("does not trust other ports or schemes on a trusted host", async () => {
    trustOutboundOrigin("http://10.0.0.5:8080/");
    for (const url of [
      "http://10.0.0.5:6379/",
      "http://10.0.0.5/",
      "https://10.0.0.5:8080/",
    ]) {
      await expect(assertSafeOutboundUrl(url)).rejects.toThrow(
        OutboundUrlError,
      );
    }
  });

  it("treats an explicit default port as the same origin", async () => {
    trustOutboundOrigin("https://10.0.0.5/");
    await expect(
      assertSafeOutboundUrl("https://10.0.0.5:443/api"),
    ).resolves.toBeInstanceOf(URL);
  });

  it("still enforces scheme, credentials and base URL checks for trusted hosts", async () => {
    trustOutboundOrigin("http://10.0.0.5/");
    await expect(
      assertSafeOutboundUrl("http://user:pass@10.0.0.5/"),
    ).rejects.toThrow(/credentials/);
    await expect(assertSafeBaseUrl("http://10.0.0.5/?")).rejects.toThrow(
      /query string/,
    );
  });

  it("ignores values that are not http(s) URLs", () => {
    expect(trustOutboundOrigin("not a url")).toBeNull();
    expect(trustOutboundOrigin("file:///etc/passwd")).toBeNull();
  });

  it("does not echo the raw value when a URL cannot be parsed", async () => {
    const error = await assertSafeOutboundUrl("http://user:secret@[bad").catch(
      (e: Error) => e,
    );
    expect(error).toBeInstanceOf(OutboundUrlError);
    expect((error as Error).message).toBe("Invalid URL");
    const baseError = await assertSafeBaseUrl("http://user:secret@[bad").catch(
      (e: Error) => e,
    );
    expect((baseError as Error).message).not.toContain("secret");
  });

  it("never trusts invalid base URLs", async () => {
    expect(trustOutboundOrigin("http://10.0.0.5/api?tenant=1")).toBeNull();
    expect(trustOutboundOrigin("http://10.0.0.5/api#x")).toBeNull();
    expect(trustOutboundOrigin("http://user:pw@10.0.0.5/")).toBeNull();
    await expect(assertSafeOutboundUrl("http://10.0.0.5/api")).rejects.toThrow(
      OutboundUrlError,
    );
  });
});

describe("per-product trust", () => {
  const originalFetch = globalThis.fetch;
  let innerFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockLookup.mockReset();
    mockLookup.mockResolvedValue([{ address: "52.1.2.3", family: 4 }]);
    trustOutboundOrigin("http://10.0.0.5:8080/", "Collaborator");
    trustOutboundOrigin("http://10.0.0.9/"); // exact allowlist entry
    innerFetch = vi.fn();
    globalThis.fetch = innerFetch as unknown as typeof fetch;
    installOutboundFetchGuard();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearTrustedOutboundOrigins();
  });

  it("trusts a product's own origin only inside that product's scope", async () => {
    await expect(
      runWithOutboundClientScope("Collaborator", () =>
        assertSafeOutboundUrl("http://10.0.0.5:8080/api"),
      ),
    ).resolves.toBeInstanceOf(URL);
    await expect(
      runWithOutboundClientScope("BugSnag", () =>
        assertSafeOutboundUrl("http://10.0.0.5:8080/api"),
      ),
    ).rejects.toThrow(OutboundUrlError);
  });

  it("trusts exact allowlist entries for every product", async () => {
    await expect(
      runWithOutboundClientScope("BugSnag", () =>
        assertSafeOutboundUrl("http://10.0.0.9/api"),
      ),
    ).resolves.toBeInstanceOf(URL);
  });

  it("honours the trust mode", async () => {
    await expect(
      assertSafeOutboundUrl("http://10.0.0.9/", { trust: "none" }),
    ).rejects.toThrow(OutboundUrlError);
    await expect(
      runWithOutboundClientScope("Collaborator", () =>
        assertSafeOutboundUrl("http://10.0.0.5:8080/", { trust: "allowlist" }),
      ),
    ).rejects.toThrow(OutboundUrlError);
  });

  it("blocks fetches to another product's private origin", async () => {
    await expect(
      runWithOutboundClientScope("Contract Testing", () =>
        fetch("http://10.0.0.5:8080/openapi.json"),
      ),
    ).rejects.toThrow(OutboundUrlError);
    expect(innerFetch).not.toHaveBeenCalled();
  });

  it("does not let a public host redirect into a trusted private origin", async () => {
    innerFetch.mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: "http://10.0.0.5:8080/admin" },
      }),
    );
    await expect(
      runWithOutboundClientScope("Collaborator", () =>
        fetch("https://public.example/"),
      ),
    ).rejects.toThrow(OutboundUrlError);
    expect(innerFetch).toHaveBeenCalledTimes(1);
  });

  it("follows redirects within a product's own trusted origin", async () => {
    innerFetch
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: "/login" } }),
      )
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    const res = await runWithOutboundClientScope("Collaborator", () =>
      fetch("http://10.0.0.5:8080/"),
    );
    expect(res.status).toBe(200);
  });

  it("does not let a public host redirect into an exact allowlist entry", async () => {
    innerFetch.mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: "http://10.0.0.9/done" },
      }),
    );
    await expect(fetch("https://public.example/")).rejects.toThrow(
      OutboundUrlError,
    );
    expect(innerFetch).toHaveBeenCalledTimes(1);
  });

  it("does not let a public hop in the middle of a chain redirect into a trusted origin", async () => {
    innerFetch
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "https://public.example/bounce" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "http://10.0.0.5:8080/admin" },
        }),
      );
    await expect(
      runWithOutboundClientScope("Collaborator", () =>
        fetch("http://10.0.0.5:8080/start"),
      ),
    ).rejects.toThrow(OutboundUrlError);
    expect(innerFetch).toHaveBeenCalledTimes(2);
  });

  it("does not let an allowlisted public origin redirect into a product's private origin", async () => {
    trustOutboundOrigin("https://allowed-public.example/");
    innerFetch.mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: "http://10.0.0.5:8080/admin" },
      }),
    );
    await expect(
      runWithOutboundClientScope("Collaborator", () =>
        fetch("https://allowed-public.example/"),
      ),
    ).rejects.toThrow(OutboundUrlError);
    expect(innerFetch).toHaveBeenCalledTimes(1);
  });

  it("lets an allowlist entry redirect to another allowlist entry", async () => {
    trustOutboundOrigin("http://10.0.0.10/");
    innerFetch
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "http://10.0.0.10/next" },
        }),
      )
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    const res = await fetch("http://10.0.0.9/start");
    expect(res.status).toBe(200);
  });

  it("still allows direct requests to an exact allowlist entry", async () => {
    innerFetch.mockResolvedValue(new Response("ok", { status: 200 }));
    const res = await fetch("http://10.0.0.9/api");
    expect(res.status).toBe(200);
  });
});
