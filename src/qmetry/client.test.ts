import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import createFetchMock from "vitest-fetch-mock";
import { requestContextStorage } from "../common/request-context.js";
import { QmetryClient } from "./client";
import { TOOLS } from "./client/tools/index";

const fetchMock = createFetchMock(vi);

// Helper to create and configure a client
async function createConfiguredClient(
  apiKey = "fake-token",
  baseUrl = "https://qmetry.example",
): Promise<QmetryClient> {
  const client = new QmetryClient();
  await client.configure({} as any, {
    api_key: apiKey,
    base_url: baseUrl,
  });
  return client;
}

describe("QmetryClient", () => {
  let client: QmetryClient;

  beforeEach(async () => {
    vi.clearAllMocks();
    fetchMock.enableMocks();
    fetchMock.resetMocks();
    client = await createConfiguredClient();
  });

  afterEach(() => {
    fetchMock.disableMocks();
  });

  // Runs a tool the way the SDK does: arguments parsed through its schema first.
  const callTool = async (title: string, args: Record<string, unknown>) => {
    const register = vi.fn();
    await client.registerTools(register, vi.fn());
    const call = register.mock.calls.find((c) => c[0].title === title);
    if (!call) throw new Error(`Tool not registered: ${title}`);
    const [tool, handler] = call;
    return handler(tool.inputSchema.parse(args), {});
  };
  const sentProjectHeaders = () =>
    fetchMock.mock.calls.map(
      ([, init]) => (init?.headers as Record<string, string>)?.project,
    );

  it("exposes the configured token and base URL", () => {
    expect(client).toBeInstanceOf(QmetryClient);
    expect(client.getBaseUrl()).toBe("https://qmetry.example");
    expect(client.getToken()).toBe("fake-token");
  });

  describe("getToken (OAuth & API Key authentication)", () => {
    it.each([
      [
        "the Authorization Bearer token",
        { authorization: "Bearer oauth-qmetry-token-xyz" },
        "oauth-qmetry-token-xyz",
      ],
      [
        "a Bearer token with its casing kept",
        { authorization: "Bearer TEST-TOKEN-123" },
        "TEST-TOKEN-123",
      ],
      [
        "the Bearer token over a Qmetry-Token header",
        { authorization: "Bearer oauth-token", "qmetry-token": "api-key" },
        "oauth-token",
      ],
      [
        "the configured token, ignoring a Qmetry-Token header",
        { "qmetry-token": "direct-api-key" },
        "fake-token",
      ],
      [
        "the configured token, ignoring an apikey header",
        { apikey: "fallback-api-key" },
        "fake-token",
      ],
      ["the configured token when there are no headers", {}, "fake-token"],
    ])("uses %s", (_label, headers, expected) => {
      expect(
        requestContextStorage.run({ headers }, () => client.getToken()),
      ).toBe(expected);
    });

    it("should throw when no token is available", () => {
      const unconfigured = new QmetryClient();
      expect(() =>
        requestContextStorage.run({ headers: {} }, () =>
          unconfigured.getToken(),
        ),
      ).toThrow("Client not configured");
    });
  });

  describe("registerTools", () => {
    const mockRegister = vi.fn();
    const mockGetInput = vi.fn();

    beforeEach(() => {
      vi.clearAllMocks();
    });

    it("registers every QMetry tool in order with its metadata and a handler", async () => {
      await client.registerTools(mockRegister, mockGetInput);

      const { calls } = mockRegister.mock;
      expect(calls.map(([tool]) => tool.title)).toEqual(
        TOOLS.map((t) => t.title),
      );
      expect(calls[0][0].title).toBe("Fetch QMetry list Projects");
      expect(calls[0][0].summary).toBe(
        "Fetch QMetry projects list including projectID, name, projectKey, isArchived and folderPath needed for other operations",
      );
      for (const [tool, handler] of calls) {
        expect(typeof tool.title).toBe("string");
        expect(typeof tool.summary).toBe("string");
        expect(typeof handler).toBe("function");
      }
    });

    it("should throw if register function is missing", async () => {
      // @ts-expect-error testing bad input
      await expect(client.registerTools(null, mockGetInput)).rejects.toThrow(
        "register is not a function",
      );
    });
  });

  describe("project header (per-call project context)", () => {
    // End to end through the real API clients, with only fetch mocked: every
    // request a tool makes, including preflight calls, must carry the call's
    // projectKey as the `project` header.

    beforeEach(() => {
      fetchMock.mockResponse(JSON.stringify({}));
    });

    it("sends the call's projectKey as the project header for Link Issues to Testcase Run", async () => {
      await callTool("Link Issues to Testcase Run", {
        projectKey: "MAC",
        issueIds: [2038],
        tcrId: 23450,
      });

      expect(fetchMock).toHaveBeenCalledOnce();
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://qmetry.example/rest/execution/link/issue");
      expect(init?.method).toBe("PUT");
      expect(sentProjectHeaders()).toEqual(["MAC"]);
      expect(JSON.parse(init?.body as string)).not.toHaveProperty("projectKey");
    });

    it("sends the call's projectKey on every request made by Create Test Case", async () => {
      const result = await callTool("Create Test Case", {
        projectKey: "MAC",
        name: "Login works",
        tcFolderID: "102653",
        steps: [{ orderId: 1, description: "Open the login page" }],
      });

      expect(result.isError).toBeUndefined();
      // Preflight (project info, UDF layout) and the create call itself
      const posts = fetchMock.mock.calls.filter(
        ([, init]) => init?.method === "POST",
      );
      expect(posts.length).toBeGreaterThan(0);
      expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
      expect(new Set(sentProjectHeaders())).toEqual(new Set(["MAC"]));
    });

    it("rejects a project-scoped call that omits projectKey, even after Fetch QMetry Project Info", async () => {
      await callTool("Fetch QMetry Project Info", { projectKey: "UT" });
      fetchMock.mockClear();

      await expect(
        callTool("Link Issues to Testcase Run", {
          issueIds: [2038],
          tcrId: 23450,
        }),
      ).rejects.toThrow();
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("resolved project: echo and pinning within a call", () => {
    const isAppContext = (url: unknown) =>
      String(url).includes("/rest/api/1/client/data");
    const bodyOf = (path: string) => {
      const call = fetchMock.mock.calls.find(([url]) =>
        String(url).endsWith(path),
      );
      return call ? JSON.parse(call[1]?.body as string) : undefined;
    };
    const appContextCalls = () =>
      fetchMock.mock.calls.filter(([url]) => isAppContext(url)).length;
    const projectEcho = (result: any) => {
      const block = result.content.find((c: any) =>
        c.text?.startsWith('{"project":'),
      );
      return block ? JSON.parse(block.text).project : undefined;
    };

    // applicationContext answers for whichever project the `project` header names;
    // "default" stands for the project selected in the QMetry UI (347 here).
    const PROJECTS = [
      { projectID: 347, projectKey: "8d7b", name: "Pranshu Basic Test" },
      { projectID: 192, projectKey: "QT", name: "QTM--to--QTM4J" },
    ];
    let selected = 347;
    // The API key user's dateTimeFormatID; undefined leaves it out of userInfo.
    let userFormatId: number | undefined = 1;
    const mockQMetry = () =>
      fetchMock.mockResponse(async (req) => {
        if (isAppContext(req.url)) {
          const header = req.headers.get("project");
          const current =
            header === "default"
              ? PROJECTS.find((p) => p.projectID === selected)
              : PROJECTS.find((p) => p.projectKey === header);
          return JSON.stringify({
            userInfo:
              userFormatId === undefined
                ? {}
                : { dateTimeFormatID: userFormatId },
            projectInfo: {
              projectKey: current?.projectKey,
              currentProjectId: current?.projectID,
              currentProjectName: current?.name,
              rootFolders: { TC: { id: 10 } },
            },
          });
        }
        return JSON.stringify({ success: true, data: [] });
      });

    beforeEach(() => {
      selected = 347;
      userFormatId = 1;
      mockQMetry();
    });

    const createTestCase = (extra: Record<string, unknown> = {}) =>
      callTool("Create Test Case", {
        name: "Login works",
        tcFolderID: "102653",
        steps: [{ orderId: 1, description: "Open the login page" }],
        ...extra,
      });

    it("sends an explicit key unchanged, echoes it after the tool's own result and fetches applicationContext once", async () => {
      const result = await createTestCase({ projectKey: "QT" });

      expect(appContextCalls()).toBe(1);
      expect(new Set(sentProjectHeaders())).toEqual(new Set(["QT"]));
      expect(result.content).toHaveLength(2);
      expect(JSON.parse(result.content[0].text)).toEqual({
        success: true,
        data: [],
      });
      expect(projectEcho(result)).toEqual({
        key: "QT",
        id: 192,
        name: "QTM--to--QTM4J",
        source: "explicit",
      });
    });

    it("keeps the explicit key when applicationContext reports no projectKey", async () => {
      fetchMock.mockResponse(async (req) =>
        isAppContext(req.url)
          ? JSON.stringify({
              projectInfo: {
                currentProjectId: 999,
                currentProjectName: "Hidden",
              },
            })
          : JSON.stringify({ success: true }),
      );

      const result = await createTestCase({ projectKey: "QT" });

      expect(new Set(sentProjectHeaders())).toEqual(new Set(["QT"]));
      expect(projectEcho(result)).toEqual({
        key: "QT",
        id: 999,
        name: "Hidden",
        source: "explicit",
      });
    });

    it("still runs, with the explicit key echoed, when applicationContext fails in a preflight", async () => {
      // Only the preflight's applicationContext fails; the domain client may
      // make its own request later, which succeeds.
      let appContextCount = 0;
      fetchMock.mockResponse(async (req) => {
        if (isAppContext(req.url) && appContextCount++ === 0) {
          return { status: 500, body: "boom" };
        }
        return JSON.stringify({ success: true });
      });

      // Update Requirement has no auto-resolve: only its best-effort date
      // preflight and gate call applicationContext, so its failure must not fail the call.
      const result = await callTool("Update Requirement", {
        projectKey: "QT",
        rqId: 1,
        rqVersionId: 1,
        name: "Renamed",
      });

      expect(result.isError).toBeUndefined();
      expect(new Set(sentProjectHeaders())).toEqual(new Set(["QT"]));
      expect(projectEcho(result)).toEqual({ key: "QT", source: "explicit" });
    });

    it("echoes the explicit key without a project context request on tools that never fetch project info", async () => {
      const result = await callTool("Link Issues to Testcase Run", {
        projectKey: "QT",
        issueIds: [2038],
        tcrId: 23450,
      });

      expect(appContextCalls()).toBe(0);
      expect(result.content).toHaveLength(2);
      expect(projectEcho(result)).toEqual({ key: "QT", source: "explicit" });
    });

    it("keeps no project state: each call on the same client uses its own projectKey", async () => {
      const first = await createTestCase({ projectKey: "8d7b" });
      expect(projectEcho(first)?.key).toBe("8d7b");

      // The user switches project in the QMetry UI between calls: no effect,
      // because every call names its project.
      selected = 192;
      fetchMock.mockClear();
      const second = await createTestCase({ projectKey: "8d7b" });

      expect(projectEcho(second)?.key).toBe("8d7b");
      expect(new Set(sentProjectHeaders())).toEqual(new Set(["8d7b"]));
    });

    it("leaves the client's own fields unchanged after a call", async () => {
      const before = { ...(client as any) };
      await createTestCase({ projectKey: "QT" });
      expect({ ...(client as any) }).toEqual(before);
    });

    describe("numeric projectID for Create Release / Create Cycle", () => {
      it("fills release.projectID from the call's projectKey", async () => {
        const result = await callTool("Create Release", {
          projectKey: "QT",
          release: { name: "R1", startDate: "11-18-2026" },
        });

        expect(result.isError).toBeUndefined();
        expect(bodyOf("/rest/admin/release")?.release.projectID).toBe(192);
        expect(projectEcho(result)).toMatchObject({ key: "QT", id: 192 });
        expect(new Set(sentProjectHeaders())).toEqual(new Set(["QT"]));
      });

      it("rejects Create Release without projectKey before any request", async () => {
        await expect(
          callTool("Create Release", { release: { name: "R1" } }),
        ).rejects.toThrow();
        expect(fetchMock).not.toHaveBeenCalled();
      });

      it.each([
        ["Create Release", { name: "R1", projectID: 46792 }],
        ["Update Release", { projectID: 46792, releaseID: 1631, name: "R2" }],
      ])("%s keeps an explicit release.projectID and makes no applicationContext request", async (title, release) => {
        await callTool(title, { projectKey: "QT", release });

        expect(bodyOf("/rest/admin/release")?.release).toEqual(release);
        expect(appContextCalls()).toBe(0);
      });

      it("fills cycle.projectID for Create Cycle", async () => {
        await callTool("Create Cycle", {
          projectKey: "QT",
          cycle: { name: "C1", releaseID: 10 },
        });

        expect(bodyOf("/rest/admin/cycle")?.cycle.projectID).toBe(192);
      });

      it("fills release.projectID for Update Release", async () => {
        const result = await callTool("Update Release", {
          projectKey: "QT",
          release: { releaseID: 1631, name: "R2" },
        });

        expect(result.isError).toBeUndefined();
        const body = bodyOf("/rest/admin/release");
        expect(body).toEqual({
          release: { releaseID: 1631, name: "R2", projectID: 192 },
        });
        expect(new Set(sentProjectHeaders())).toEqual(new Set(["QT"]));
      });

      it("sends Update Cycle without projectKey in the body", async () => {
        await callTool("Update Cycle", {
          projectKey: "QT",
          cycle: { buildID: "1494", releaseID: 3729, name: "C2" },
        });

        expect(bodyOf("/rest/admin/cycle")).toEqual({
          cycle: { buildID: 1494, releaseID: 3729, name: "C2" },
        });
        expect(new Set(sentProjectHeaders())).toEqual(new Set(["QT"]));
      });

      it("reports a failed projectID lookup instead of creating without it", async () => {
        fetchMock.mockResponse(async (req) =>
          isAppContext(req.url)
            ? { status: 500, body: "boom" }
            : JSON.stringify({ success: true }),
        );

        await expect(
          callTool("Create Release", {
            projectKey: "QT",
            release: { name: "R1" },
          }),
        ).rejects.toThrow(/resolving the numeric projectID/);
        expect(bodyOf("/rest/admin/release")).toBeUndefined();
      });
    });
    describe("release and cycle dates in the user's date format", () => {
      it("converts ISO release dates to the user's format (MM-dd-yyyy)", async () => {
        await callTool("Create Release", {
          projectKey: "QT",
          release: {
            name: "R1",
            startDate: "2026-11-18",
            targetDate: "2026-12-31",
          },
        });

        expect(bodyOf("/rest/admin/release")?.release).toMatchObject({
          startDate: "11-18-2026",
          targetDate: "12-31-2026",
          projectID: 192,
        });
        expect(appContextCalls()).toBe(1);
      });

      it.each([
        [2, "18-11-2026"],
        [3, "2026-11-18"],
        [4, "18-Nov-2026"],
      ])("converts Update Cycle dates for dateTimeFormatID %i", async (id, expected) => {
        userFormatId = id;

        await callTool("Update Cycle", {
          projectKey: "QT",
          cycle: { buildID: 1494, releaseID: 3729, startDate: "2026-11-18" },
        });

        expect(bodyOf("/rest/admin/cycle")?.cycle.startDate).toBe(expected);
      });

      it("still looks up the format when release.projectID is explicit", async () => {
        await callTool("Update Release", {
          projectKey: "QT",
          release: {
            projectID: 46792,
            releaseID: 1631,
            targetDate: "2026-01-05",
          },
        });

        expect(bodyOf("/rest/admin/release")?.release).toEqual({
          projectID: 46792,
          releaseID: 1631,
          targetDate: "01-05-2026",
        });
        expect(appContextCalls()).toBe(1);
      });

      it("makes no format lookup when no date is sent", async () => {
        await callTool("Update Cycle", {
          projectKey: "QT",
          cycle: { buildID: 1494, releaseID: 3729, name: "C2" },
        });

        expect(appContextCalls()).toBe(0);
      });

      it("refuses an impossible date without creating anything", async () => {
        await expect(
          callTool("Create Cycle", {
            projectKey: "QT",
            cycle: { name: "C1", releaseID: 10, targetDate: "2026-02-30" },
          }),
        ).rejects.toThrow(
          "'cycle.targetDate' ('2026-02-30') is not a valid date",
        );
        expect(bodyOf("/rest/admin/cycle")).toBeUndefined();
      });

      it("refuses to send dates when the user's format is unknown", async () => {
        userFormatId = undefined;

        await expect(
          callTool("Create Release", {
            projectKey: "QT",
            release: { name: "R1", startDate: "2026-11-18" },
          }),
        ).rejects.toThrow("Could not determine the date format");
        expect(bodyOf("/rest/admin/release")).toBeUndefined();
      });

      it("reports a failed format lookup with its step", async () => {
        fetchMock.mockResponse(async (req) =>
          isAppContext(req.url)
            ? { status: 500, body: "boom" }
            : JSON.stringify({ success: true }),
        );

        await expect(
          callTool("Update Cycle", {
            projectKey: "QT",
            cycle: { buildID: 1494, releaseID: 3729, startDate: "2026-11-18" },
          }),
        ).rejects.toThrow(/reading the user's date format/);
        expect(bodyOf("/rest/admin/cycle")).toBeUndefined();
      });
    });
  });
});
