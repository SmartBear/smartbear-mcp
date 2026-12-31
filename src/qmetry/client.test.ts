import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import createFetchMock from "vitest-fetch-mock";
import { requestContextStorage } from "../common/request-context.js";
import { QmetryClient } from "./client";
import { PROJECT_ID_FIELD } from "./client/project-id";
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
      { projectID: 205, projectKey: "ZED", name: "Third Project" },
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
              : // QMetry takes a key, a name or an ID in this header.
                PROJECTS.find((p) =>
                  [p.projectKey, p.name, String(p.projectID)].some(
                    (v) => v.toLowerCase() === header?.toLowerCase(),
                  ),
                );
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

    // Project IDs are remembered per account for the life of the process, so
    // each test runs as its own account.
    let apiKey: string;
    let accounts = 0;
    beforeEach(async () => {
      selected = 347;
      userFormatId = 1;
      mockQMetry();
      apiKey = `account-${++accounts}`;
      client = await createConfiguredClient(apiKey);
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

    describe("numeric project ID: always the ID of the call's projectKey", () => {
      const releaseCycleMapping = [{ releaseId: 1, cycleIds: [2] }];
      const sentGateConfigId = () => {
        const call = fetchMock.mock.calls.find(([url]) =>
          String(url).includes("/gate-config"),
        );
        return Number(String(call?.[0]).match(/project\/([^/]+)\//)?.[1]);
      };
      // [tool, arguments, the ID as a caller might send it, the ID QMetry got]
      const ID_TOOLS: [
        title: string,
        args: Record<string, any>,
        staleId: Record<string, any>,
        sentId: () => unknown,
      ][] = [
        [
          "Create Release",
          { release: { name: "R1" } },
          { release: { name: "R1", projectID: 46792 } },
          () => bodyOf("/rest/admin/release")?.release.projectID,
        ],
        [
          "Update Release",
          { release: { releaseID: 1631, name: "R2" } },
          { release: { releaseID: 1631, name: "R2", projectID: 46792 } },
          () => bodyOf("/rest/admin/release")?.release.projectID,
        ],
        [
          "Create Cycle",
          { cycle: { name: "C1", releaseID: 10 } },
          { cycle: { name: "C1", releaseID: 10, projectID: 46792 } },
          () => bodyOf("/rest/admin/cycle")?.cycle.projectID,
        ],
        [
          "Link Release Cycle with Requirement",
          { releaseCycleMapping, requirements: [{ rqId: 3, rqVersionId: 4 }] },
          { destinationProjectId: 46792 },
          () => bodyOf("/rest/requirements/scope/add")?.destinationProjectId,
        ],
        [
          "Link Release Cycle with Test Case",
          { releaseCycleMapping, testCases: [{ tcID: 3, tcVersionID: 4 }] },
          { destinationProjectId: 46792 },
          () => bodyOf("/rest/testcases/scope/add")?.destinationProjectId,
        ],
        [
          "Fetch Test Cases",
          { filter: { priority: ["Major"] } },
          { projectId: 46792 },
          () => bodyOf("/rest/api/1/testcase/search")?.projectId,
        ],
        [
          "Fetch Requirements",
          { filter: { priority: ["Major"] } },
          { projectId: 46792 },
          () => bodyOf("/rest/api/1/requirement/search")?.projectId,
        ],
        [
          "Fetch Defects or Issues",
          { filter: { issuePriority: ["Major"] } },
          { projectId: 46792 },
          () => bodyOf("/rest/api/1/issue/search")?.projectId,
        ],
        [
          "Fetch Test Suites",
          { filter: { releaseNameList: ["R1"] } },
          { projectId: 46792 },
          () => bodyOf("/rest/api/1/testsuite/search")?.projectId,
        ],
        [
          "Fetch Quality Gate Configuration",
          { agentIdentifier: "RR" },
          { projectId: 46792 },
          sentGateConfigId,
        ],
        [
          "Execute Quality Gate Report",
          { reportName: "RR", gateIdentifier: "GATE1" },
          { projectId: 46792 },
          () => bodyOf("/rest/aiagent/report")?.projectId,
        ],
      ];
      const createRelease = (projectKey: string) =>
        callTool("Create Release", { projectKey, release: { name: "R1" } });
      const sentReleases = () =>
        fetchMock.mock.calls
          .filter(([url]) => String(url).endsWith("/rest/admin/release"))
          .map(([, init]) => [
            (init?.headers as Record<string, string>).project,
            JSON.parse(init?.body as string).release.projectID,
          ]);

      it("covers every tool that needs the ID", () => {
        expect(ID_TOOLS.map(([title]) => title).sort()).toEqual(
          TOOLS.filter((t) => PROJECT_ID_FIELD[t.handler])
            .map((t) => t.title)
            .sort(),
        );
      });

      it.each(
        ID_TOOLS,
      )("%s sends and reports it", async (title, args, _staleId, sentId) => {
        const result = await callTool(title, { projectKey: "QT", ...args });

        expect(result.isError).toBeUndefined();
        expect(sentId()).toBe(192);
        expect(new Set(sentProjectHeaders())).toEqual(new Set(["QT"]));
        expect(projectEcho(result)).toMatchObject({ key: "QT", id: 192 });
      });

      it.each(
        ID_TOOLS,
      )("%s ignores another project's ID sent with the key", async (title, args, staleId, sentId) => {
        await callTool(title, { projectKey: "QT", ...args, ...staleId });

        expect(sentId()).toBe(192);
      });

      it("replaces an ID that reaches the handler without going through the schema", async () => {
        const register = vi.fn();
        await client.registerTools(register, vi.fn());
        const handler = register.mock.calls.find(
          (c) => c[0].title === "Create Release",
        )?.[1];
        await handler(
          { projectKey: "QT", release: { name: "R1", projectID: 46792 } },
          {},
        );

        expect(sentReleases()).toEqual([["QT", 192]]);
      });

      it("changes key and ID together on every project switch, with one lookup per project", async () => {
        for (const key of ["8d7b", "8d7b", "QT", "ZED", "8d7b"]) {
          await createRelease(key);
        }

        expect(sentReleases()).toEqual([
          ["8d7b", 347],
          ["8d7b", 347],
          ["QT", 192],
          ["ZED", 205],
          ["8d7b", 347],
        ]);
        expect(appContextCalls()).toBe(3);
      });

      it("reports key and ID when the ID was already known", async () => {
        await createRelease("QT");
        const second = await createRelease("QT");

        expect(projectEcho(second)).toEqual({
          key: "QT",
          id: 192,
          source: "explicit",
        });
      });

      it("reuses the ID on a new client instance of the same account", async () => {
        await createRelease("QT");
        client = await createConfiguredClient(apiKey);
        await createRelease("QT");

        expect(sentReleases()).toEqual([
          ["QT", 192],
          ["QT", 192],
        ]);
        expect(appContextCalls()).toBe(1);
      });

      it("reuses the ID learned by a tool that looked up the project for another reason", async () => {
        await createTestCase({ projectKey: "QT" });
        fetchMock.mockClear();
        await createRelease("QT");

        expect(sentReleases()).toEqual([["QT", 192]]);
        expect(appContextCalls()).toBe(0);
      });

      it.each<[label: string, apiKey: string, baseUrl: string]>([
        ["another API key", "other-account", "https://qmetry.example"],
        ["another QMetry URL", "same-account", "https://other.example"],
      ])("keeps the same project key separate for %s", async (_label, otherKey, otherUrl) => {
        const run = `${apiKey}-`;
        client = await createConfiguredClient(`${run}same-account`);
        await createRelease("QT");
        // The other account's project QT has a different ID.
        PROJECTS[1].projectID = 9001;
        try {
          client = await createConfiguredClient(`${run}${otherKey}`, otherUrl);
          await createRelease("QT");
        } finally {
          PROJECTS[1].projectID = 192;
        }

        expect(sentReleases()).toEqual([
          ["QT", 192],
          ["QT", 9001],
        ]);
      });

      it.each([
        ["name", "QTM--to--QTM4J"],
        ["ID", "192"],
        ["key in another case", "qt"],
      ])("uses the project's own key and ID when projectKey holds its %s", async (_label, projectKey) => {
        await createRelease(projectKey);
        await createRelease(projectKey);

        expect(sentReleases()).toEqual([
          ["QT", 192],
          ["QT", 192],
        ]);
      });

      it.each(
        ID_TOOLS,
      )("%s without projectKey is rejected before any request", async (title, args) => {
        await expect(callTool(title, args)).rejects.toThrow();
        expect(fetchMock).not.toHaveBeenCalled();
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

      it("stops when the lookup fails, and looks up again on the next call", async () => {
        fetchMock.mockResponse(async (req) =>
          isAppContext(req.url)
            ? { status: 500, body: "boom" }
            : JSON.stringify({ success: true }),
        );
        await expect(createRelease("QT")).rejects.toThrow(
          /looking up the numeric ID of project 'QT'/,
        );
        expect(sentReleases()).toEqual([]);

        mockQMetry();
        await createRelease("QT");
        expect(sentReleases()).toEqual([["QT", 192]]);
      });

      it.each([
        undefined,
        null,
        "",
        0,
        "abc",
      ])("stops when QMetry returns the project ID %j", async (currentProjectId) => {
        fetchMock.mockResponse(async (req) =>
          JSON.stringify(
            isAppContext(req.url)
              ? { projectInfo: { projectKey: "QT", currentProjectId } }
              : { success: true },
          ),
        );

        await expect(createRelease("QT")).rejects.toThrow(
          "Could not find the numeric ID of project 'QT'",
        );
        expect(sentReleases()).toEqual([]);
      });

      const answerForAnotherProject = () =>
        fetchMock.mockResponse(async (req) =>
          JSON.stringify(
            isAppContext(req.url)
              ? {
                  projectInfo: {
                    projectKey: "8d7b",
                    currentProjectId: 347,
                    currentProjectName: "Pranshu Basic Test",
                  },
                }
              : { success: true },
          ),
        );

      it("stays in the requested project when an optional lookup answers for a different one", async () => {
        answerForAnotherProject();

        const result = await createTestCase({ projectKey: "QT" });

        expect(new Set(sentProjectHeaders())).toEqual(new Set(["QT"]));
        expect(projectEcho(result)).toEqual({ key: "QT", source: "explicit" });
      });

      it("stops when QMetry answers for a different project, and remembers nothing", async () => {
        answerForAnotherProject();
        await expect(createRelease("QT")).rejects.toThrow(
          "QMetry returned project '8d7b' instead of 'QT'",
        );
        expect(sentReleases()).toEqual([]);

        mockQMetry();
        await createRelease("QT");
        expect(sentReleases()).toEqual([["QT", 192]]);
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

      it("still looks up the format when the project ID is already known", async () => {
        await callTool("Create Release", {
          projectKey: "QT",
          release: { name: "R1" },
        });
        fetchMock.mockClear();
        await callTool("Update Release", {
          projectKey: "QT",
          release: { releaseID: 1631, targetDate: "2026-01-05" },
        });

        expect(bodyOf("/rest/admin/release")?.release).toEqual({
          projectID: 192,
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
