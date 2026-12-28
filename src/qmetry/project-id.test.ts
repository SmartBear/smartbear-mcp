import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import createFetchMock from "vitest-fetch-mock";
import { QmetryClient } from "./client";

const fetchMock = createFetchMock(vi);

// In its own file because the server builds its cache once per process, on
// first use. With caching on, the behavior is covered in client.test.ts.
describe("numeric project ID with CACHE_ENABLED=false", () => {
  beforeEach(() => {
    vi.stubEnv("CACHE_ENABLED", "false");
    fetchMock.enableMocks();
    fetchMock.mockResponse(async (req) =>
      JSON.stringify(
        req.url.includes("/rest/api/1/client/data")
          ? { projectInfo: { projectKey: "QT", currentProjectId: 192 } }
          : { success: true },
      ),
    );
  });

  afterEach(() => {
    fetchMock.disableMocks();
    vi.unstubAllEnvs();
  });

  it("looks the ID up on every call and still sends it", async () => {
    const client = new QmetryClient();
    await client.configure({} as any, {
      api_key: "fake-token",
      base_url: "https://qmetry.example",
    });
    const register = vi.fn();
    await client.registerTools(register, vi.fn());
    const createRelease = register.mock.calls.find(
      (c) => c[0].title === "Create Release",
    )?.[1];

    for (const name of ["R1", "R2"]) {
      await createRelease({ projectKey: "QT", release: { name } }, {});
    }

    const requests = fetchMock.mock.calls.map(([url, init]) => ({
      path: new URL(String(url)).pathname,
      id: init?.body && JSON.parse(init.body as string).release?.projectID,
    }));
    expect(requests).toEqual([
      { path: "/rest/api/1/client/data", id: undefined },
      { path: "/rest/admin/release", id: 192 },
      { path: "/rest/api/1/client/data", id: undefined },
      { path: "/rest/admin/release", id: 192 },
    ]);
  });
});
