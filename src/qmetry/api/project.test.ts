import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createCycle,
  createRelease,
  getApiQuotaStatus,
  getApplicationContext,
  getBuilds,
  getCustomLists,
  getCycles,
  getExecutionStatuses,
  getExternalTrackerInfo,
  getPlatforms,
  getProjectContext,
  getProjectInfo,
  getReleases,
  rankProjectSuggestions,
  resolveProjectFromInfo,
  suggestProjects,
  updateCycle,
  updateRelease,
} from "../client/project.js";
import { QMETRY_DATE_TIME_FORMATS } from "../config/constants.js";
import {
  baseUrl,
  jsonHeaders,
  mockFail,
  mockFetchFail,
  mockFetchOk,
  mockOk,
  projectKey,
  sentRequest,
  token,
} from "../test-helpers.js";
import {
  UpdateCycleArgsSchema,
  UpdateReleaseArgsSchema,
} from "../types/common.js";

const APP_CONTEXT_PATH = "/rest/api/1/client/data";
const TRACKER_INFO_PATH = "/rest/api/1/project/externaltracker";

/** applicationContext response shaped like QMetry's (trimmed). */
const appContextResponse = {
  userInfo: {
    id: 6142,
    name: "jane.doe",
    dateTimeFormatID: 2,
    dateTimeFormat: "%d-%m-%Y",
    isQueryAssistanceEnabledUser: false,
  },
  clientConfigInfo: {
    version: "8.30.0",
    clientCode: "QTMDM1",
    automationFrameworks: [{ key: "JUNIT", value: "Junit" }],
    isMFAMandatory: false,
    isReflectEnabled: true,
  },
  projectInfo: {
    projectID: 46271,
    name: "TEP",
    projectKey: "TEP",
    currentProjectId: 46271,
    currentProjectName: "TEP",
    isLocked: false,
    isRQConfigured: true,
    riskBasedAnalysisEnabled: false,
    rootFolders: {
      TC: { id: 241163, name: "TEP", count: 0 },
      RQ: { id: 141123, name: "TEP", count: 2 },
      TS: { id: 200883, name: "TEP", count: 1 },
    },
    atgTCFields: { data: [] },
    refreshContent: { status: "" },
  },
  modules: [{ entityTypeID: "3", entityTypeName: "TESTCASE" }],
  tcRunTimer: {},
};

const trackerInfoResponse = {
  isExtTrackerConfigured: true,
  extTrackerType: 1,
  atgJiraFields: { data: {} },
  atgTCFields: { data: [] },
  authenticationInfo: [],
};

/** Routes fetch calls by path suffix; an Error value answers with HTTP 500. */
function routeFetch(routes: Record<string, unknown>) {
  global.fetch = vi.fn().mockImplementation(async (url: string) => {
    for (const [path, body] of Object.entries(routes)) {
      if (url.endsWith(path)) {
        if (body instanceof Error) {
          return mockFail(500, body.message);
        }
        return mockOk(body);
      }
    }
    throw new Error(`unexpected URL ${url}`);
  });
}

function callsTo(path: string) {
  return (global.fetch as any).mock.calls.filter(([url]: [string]) =>
    url.endsWith(path),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("getApplicationContext", () => {
  it("GETs applicationContext with the project header", async () => {
    routeFetch({ [APP_CONTEXT_PATH]: appContextResponse });

    const result = await getApplicationContext(
      "fake-token",
      "https://qmetry.example",
      "TEP",
    );

    expect(global.fetch).toHaveBeenCalledWith(
      `https://qmetry.example${APP_CONTEXT_PATH}`,
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          apikey: "fake-token",
          project: "TEP",
          "User-Agent": expect.stringContaining("SmartBear MCP Server"),
        }),
      }),
    );
    expect(result).toEqual(appContextResponse);
  });

  it("uses the default project key when not provided", async () => {
    routeFetch({ [APP_CONTEXT_PATH]: appContextResponse });

    await getApplicationContext("t", "https://qmetry.example");

    expect(callsTo(APP_CONTEXT_PATH)[0][1].headers.project).toBe("default");
  });

  it("throws on a non-OK response", async () => {
    routeFetch({ [APP_CONTEXT_PATH]: new Error("Server error") });

    await expect(
      getApplicationContext("t", "https://qmetry.example", "TEP"),
    ).rejects.toThrow(/QMetry API error 500: Server error/);
  });
});

describe("getProjectContext", () => {
  it("flattens projectInfo and adds the user's date format", async () => {
    routeFetch({ [APP_CONTEXT_PATH]: appContextResponse });

    const result = await getProjectContext(
      "t",
      "https://qmetry.example",
      "TEP",
    );

    expect(result).toEqual({
      ...appContextResponse.projectInfo,
      dateTimeFormatID: 2,
      dateTimeFormatNew: QMETRY_DATE_TIME_FORMATS,
    });
    expect(callsTo(TRACKER_INFO_PATH)).toHaveLength(0);
  });

  it("returns only the date formats when sections are missing", async () => {
    routeFetch({ [APP_CONTEXT_PATH]: {} });

    const result = await getProjectContext(
      "t",
      "https://qmetry.example",
      "TEP",
    );

    expect(result).toEqual({
      dateTimeFormatID: undefined,
      dateTimeFormatNew: QMETRY_DATE_TIME_FORMATS,
    });
  });
});

describe("getExternalTrackerInfo", () => {
  it("GETs externaltracker and keeps only the tracker flags", async () => {
    routeFetch({ [TRACKER_INFO_PATH]: trackerInfoResponse });

    const result = await getExternalTrackerInfo(
      "t",
      "https://qmetry.example",
      "TEP",
    );

    expect(result).toEqual({ isExtTrackerConfigured: true, extTrackerType: 1 });
    const [url, init] = (global.fetch as any).mock.calls[0];
    expect(url).toBe(`https://qmetry.example${TRACKER_INFO_PATH}`);
    expect(init.method).toBe("GET");
    expect(init.headers.project).toBe("TEP");
  });
});

describe("getProjectInfo", () => {
  it("combines applicationContext and externaltracker, dropping omitted fields", async () => {
    routeFetch({
      [APP_CONTEXT_PATH]: appContextResponse,
      [TRACKER_INFO_PATH]: trackerInfoResponse,
    });

    const result = await getProjectInfo("t", "https://qmetry.example", "TEP");

    expect(callsTo(APP_CONTEXT_PATH)[0][1].headers.project).toBe("TEP");
    expect(callsTo(TRACKER_INFO_PATH)[0][1].headers.project).toBe("TEP");
    expect(result).toEqual({
      userInfo: {
        id: 6142,
        name: "jane.doe",
        dateTimeFormatID: 2,
        dateTimeFormat: "%d-%m-%Y",
      },
      clientConfigInfo: { version: "8.30.0", clientCode: "QTMDM1" },
      projectInfo: {
        projectID: 46271,
        name: "TEP",
        projectKey: "TEP",
        currentProjectId: 46271,
        currentProjectName: "TEP",
        isRQConfigured: true,
        rootFolders: appContextResponse.projectInfo.rootFolders,
      },
      modules: appContextResponse.modules,
      tcRunTimer: {},
      isExtTrackerConfigured: true,
      extTrackerType: 1,
      dateTimeFormatID: 2,
      dateTimeFormatNew: QMETRY_DATE_TIME_FORMATS,
    });
  });

  it("uses the default project key for both calls when not provided", async () => {
    routeFetch({
      [APP_CONTEXT_PATH]: appContextResponse,
      [TRACKER_INFO_PATH]: trackerInfoResponse,
    });

    await getProjectInfo("t", "https://qmetry.example");

    expect(callsTo(APP_CONTEXT_PATH)[0][1].headers.project).toBe("default");
    expect(callsTo(TRACKER_INFO_PATH)[0][1].headers.project).toBe("default");
  });

  it("fails when externaltracker fails", async () => {
    routeFetch({
      [APP_CONTEXT_PATH]: appContextResponse,
      [TRACKER_INFO_PATH]: new Error("Server error"),
    });

    await expect(
      getProjectInfo("t", "https://qmetry.example", "TEP"),
    ).rejects.toThrow(/QMetry API error 500/);
  });
});

describe("getExecutionStatuses", () => {
  const ROLE_RIGHTS_PATH = "/rest/admin/getrolerights";
  const STATUS_LIST_PATH = "/rest/admin/execution/list";

  const statusList = [
    {
      execStatusManagementID: 344752,
      name: "failed",
      displayName: "Failed",
      priority: 5,
      color: "#FF6666|#FFFFFF",
      defaultPriority: 2,
      defaultRunName: "failed",
      statusIcon: "iVBORw0KGgo=",
      isArchived: "false",
      isMasterStatus: "true",
      defaultRunStatus: "iVBORw0KGgo=",
      projectID: "46271",
      isAutoStopTimer: true,
      isAllowSuccessorExecution: false,
      isAutoPropagateStatus: false,
    },
    {
      execStatusManagementID: 344753,
      name: "notrun",
      displayName: "Not Run",
      priority: 4,
      color: "#205081|#FFFFFF",
      defaultPriority: 3,
      defaultRunName: "notrun",
      statusIcon: "iVBORw0KGgo=",
      isArchived: "false",
      isMasterStatus: "true",
      defaultRunStatus: "iVBORw0KGgo=",
      projectID: "46271",
      isAutoStopTimer: false,
      isAllowSuccessorExecution: false,
      isAutoPropagateStatus: false,
      isDefault: true,
    },
  ];

  it("reads the roleID, then lists the statuses for it, trimmed", async () => {
    routeFetch({
      [ROLE_RIGHTS_PATH]: {
        roleID: 554,
        roleName: "Admin",
        projectUserRoleRights: {},
      },
      [STATUS_LIST_PATH]: statusList,
    });

    const result = await getExecutionStatuses(
      "t",
      "https://qmetry.example",
      "TEP",
    );

    const calls = (global.fetch as any).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0][0]).toBe(`https://qmetry.example${ROLE_RIGHTS_PATH}`);
    expect(calls[0][1].method).toBe("GET");
    expect(calls[0][1].headers.project).toBe("TEP");
    expect(calls[1][0]).toBe(`https://qmetry.example${STATUS_LIST_PATH}`);
    expect(calls[1][1].method).toBe("POST");
    expect(calls[1][1].headers.project).toBe("TEP");
    expect(JSON.parse(calls[1][1].body)).toEqual({ roleID: 554 });

    expect(result).toEqual([
      {
        id: 344752,
        name: "failed",
        displayName: "Failed",
        priority: 5,
        defaultPriority: 2,
        defaultRunName: "failed",
        isArchived: "false",
        isMasterStatus: "true",
      },
      {
        id: 344753,
        name: "notrun",
        displayName: "Not Run",
        priority: 4,
        defaultPriority: 3,
        defaultRunName: "notrun",
        isArchived: "false",
        isMasterStatus: "true",
        isDefault: true,
      },
    ]);
  });

  it("refuses without a roleID and does not list statuses", async () => {
    routeFetch({
      [ROLE_RIGHTS_PATH]: { roleName: "Admin" },
      [STATUS_LIST_PATH]: statusList,
    });

    await expect(
      getExecutionStatuses("t", "https://qmetry.example", "TEP"),
    ).rejects.toThrow(/\[getExecutionStatuses\].*roleID/);
    expect(callsTo(STATUS_LIST_PATH)).toHaveLength(0);
  });

  it("returns a non-array status response unchanged", async () => {
    routeFetch({
      [ROLE_RIGHTS_PATH]: { roleID: 554 },
      [STATUS_LIST_PATH]: { data: [] },
    });

    await expect(
      getExecutionStatuses("t", "https://qmetry.example", "TEP"),
    ).resolves.toEqual({ data: [] });
  });
});

describe("getCustomLists", () => {
  const LIST_PATH = "/rest/api/1/project/listfieldvalues";

  it("POSTs an empty body with the project header and returns the lists", async () => {
    const lists = {
      priority: [
        {
          id: 5232932,
          name: "Blocker",
          uniqueLabel: "Blocker",
          isArchived: false,
        },
        {
          id: 5232999,
          name: "Legacy",
          uniqueLabel: "Legacy",
          isArchived: true,
        },
      ],
      user: [
        {
          id: "6142",
          name: "jane.doe",
          igConfigurationID: "0",
          isActive: true,
        },
        {
          id: "6143",
          name: "john.roe",
          igConfigurationID: "0",
          isActive: false,
        },
      ],
    };
    routeFetch({ [LIST_PATH]: lists });

    const result = await getCustomLists("t", "https://qmetry.example", "TEP");

    const [url, init] = (global.fetch as any).mock.calls[0];
    expect(url).toBe(`https://qmetry.example${LIST_PATH}`);
    expect(init.method).toBe("POST");
    expect(init.headers.project).toBe("TEP");
    expect(JSON.parse(init.body)).toEqual({});
    expect(result).toEqual(lists);
  });
});

describe("getReleases", () => {
  const response = {
    data: [{ releaseId: 512, name: "Release 1.0" }],
    total: 2,
    pagination: { hasMore: true, next: "cursor-2" },
  };

  it("POSTs to release/search and returns the page with its cursor", async () => {
    mockFetchOk(response);

    await expect(getReleases(token, baseUrl, projectKey, {})).resolves.toEqual(
      response,
    );

    const { url, method, headers } = sentRequest();
    expect(url).toBe(`${baseUrl}/rest/api/1/release/search`);
    expect(method).toBe("POST");
    expect(headers).toMatchObject(jsonHeaders);
    expect(globalThis.fetch).toHaveBeenCalledOnce();
  });

  it.each([
    ["10 releases in the API's own order by default", {}, { limit: 10 }],
    [
      "the caller's limit, filter, sort and fields",
      {
        limit: 25,
        filter: { name: "release 1", isArchived: true, cycleCount: 0 },
        sort: { name: "ASC" as const },
        fields: ["releaseId" as const, "cycleCount" as const],
      },
      {
        limit: 25,
        filter: { name: "release 1", isArchived: true, cycleCount: 0 },
        sort: { name: "ASC" },
        fields: ["releaseId", "cycleCount"],
      },
    ],
    [
      "only the cursor and limit for a following page",
      {
        next: "cursor-2",
        limit: 25,
        filter: { name: "release" },
        sort: { name: "ASC" as const },
        fields: ["name" as const],
      },
      { next: "cursor-2", limit: 25 },
    ],
  ])("sends %s", async (_label, payload, sent) => {
    mockFetchOk(response);

    await getReleases(token, baseUrl, projectKey, payload);

    expect(sentRequest().body).toEqual(sent);
  });

  it("surfaces QMetry's message for a rejected request", async () => {
    mockFetchFail(403, {
      success: false,
      message: "Your plan does not include this API.",
    });

    await expect(getReleases(token, baseUrl, projectKey, {})).rejects.toThrow(
      /QMetry API error 403: Your plan does not include this API\./,
    );
  });
});

describe("getCycles", () => {
  const RELEASE_PATH = "/rest/api/1/release/search";
  const CYCLE_PATH = "/rest/api/1/cycle/search";
  const DEFAULT_FIELDS = ["cycleId", "name", "releaseId", "associatedRelease"];
  const EMPTY = {
    data: [],
    total: 0,
    pagination: { hasMore: false, next: null },
  };
  const cyclePage = {
    data: [
      {
        cycleId: 901,
        name: "Sprint 1",
        releaseId: 512,
        associatedRelease: "Release 1.0",
      },
    ],
    total: 1,
    pagination: { hasMore: false, next: null },
  };

  type Release = { releaseId: number; name: string };
  const RELEASE_1: Release = { releaseId: 512, name: "Release 1" };
  const RELEASE_10: Release = { releaseId: 520, name: "Release 10" };
  const OLD_RELEASE: Release = { releaseId: 300, name: "Release 0.9" };

  const releasePage = (data: Release[], total = data.length) => ({
    ...EMPTY,
    data,
    total,
  });

  /** Answers release/search from the active or archived list, as QMetry does. */
  function mockSearch({
    active = [],
    archived = [],
    activeTotal,
    cycles = cyclePage,
  }: {
    active?: Release[];
    archived?: Release[];
    activeTotal?: number;
    cycles?: unknown;
  }) {
    globalThis.fetch = vi.fn(async (url: unknown, init?: RequestInit) => {
      if (String(url).endsWith(CYCLE_PATH)) return mockOk(cycles);
      const body = JSON.parse(String(init?.body));
      return mockOk(
        body.filter?.isArchived === true
          ? releasePage(archived)
          : releasePage(active, activeTotal),
      );
    }) as unknown as typeof fetch;
  }

  const bodiesTo = (path: string) =>
    callsTo(path).map(([, init]: any[]) => JSON.parse(init.body));

  describe("with a releaseId", () => {
    it("POSTs once to cycle/search and returns the page unchanged", async () => {
      mockSearch({});

      await expect(
        getCycles(token, baseUrl, projectKey, { releaseId: 512 }),
      ).resolves.toEqual(cyclePage);

      const { url, method, headers, body } = sentRequest();
      expect(url).toBe(`${baseUrl}${CYCLE_PATH}`);
      expect(method).toBe("POST");
      expect(headers).toMatchObject(jsonHeaders);
      expect(body).toEqual({
        releaseId: 512,
        limit: 10,
        fields: DEFAULT_FIELDS,
      });
      expect(globalThis.fetch).toHaveBeenCalledOnce();
    });

    it("sends the caller's releases, limit, filter, sort and fields", async () => {
      mockSearch({});

      await getCycles(token, baseUrl, projectKey, {
        releaseId: [512, 520],
        limit: 25,
        filter: { name: "sprint", isArchived: true },
        sort: { name: "ASC" },
        fields: ["cycleId", "startDateUtc"],
      });

      expect(sentRequest().body).toEqual({
        releaseId: [512, 520],
        limit: 25,
        filter: { name: "sprint", isArchived: true },
        sort: { name: "ASC" },
        fields: ["cycleId", "startDateUtc"],
      });
    });

    // QMetry's own default for an empty list has no release in the rows.
    it("treats an empty fields list as the default", async () => {
      mockSearch({});

      await getCycles(token, baseUrl, projectKey, {
        releaseId: 512,
        fields: [],
      });

      expect(sentRequest().body.fields).toEqual(DEFAULT_FIELDS);
    });
  });

  it("sends only the cursor and limit for a following page", async () => {
    mockSearch({});

    await getCycles(token, baseUrl, projectKey, {
      next: "cursor-2",
      limit: 25,
      releaseName: "Release 1",
      filter: { name: "sprint" },
      fields: ["name"],
    });

    expect(globalThis.fetch).toHaveBeenCalledOnce();
    expect(sentRequest().url).toBe(`${baseUrl}${CYCLE_PATH}`);
    expect(sentRequest().body).toEqual({ next: "cursor-2", limit: 25 });
  });

  describe("without a releaseId", () => {
    it("looks up every active release, then searches their cycles", async () => {
      mockSearch({ active: [RELEASE_10, RELEASE_1] });

      await expect(
        getCycles(token, baseUrl, projectKey, { filter: { name: "sprint 1" } }),
      ).resolves.toEqual(cyclePage);

      expect(bodiesTo(RELEASE_PATH)).toEqual([
        { limit: 500, fields: ["releaseId", "name"] },
      ]);
      expect(bodiesTo(CYCLE_PATH)).toEqual([
        {
          releaseId: [520, 512],
          limit: 10,
          filter: { name: "sprint 1" },
          fields: DEFAULT_FIELDS,
        },
      ]);
      expect(callsTo(RELEASE_PATH)[0][1].headers.project).toBe(projectKey);
    });

    // releaseName is this server's own input: QMetry must never receive it.
    it("filters the release lookup by releaseName and keeps it out of cycle/search", async () => {
      mockSearch({ active: [RELEASE_10] });

      await getCycles(token, baseUrl, projectKey, { releaseName: "release" });

      expect(bodiesTo(RELEASE_PATH)[0].filter).toEqual({ name: "release" });
      expect(bodiesTo(CYCLE_PATH)[0]).not.toHaveProperty("releaseName");
    });

    it.each([
      ["only the release with exactly that name", " release 1 ", [512]],
      ["every match when none has exactly that name", "Release", [520, 512]],
    ])("searches %s", async (_label, releaseName, releaseId) => {
      mockSearch({ active: [RELEASE_10, RELEASE_1] });

      await getCycles(token, baseUrl, projectKey, { releaseName });

      expect(bodiesTo(CYCLE_PATH)[0].releaseId).toEqual(releaseId);
    });

    it("looks in active and archived releases for archived cycles", async () => {
      mockSearch({ active: [RELEASE_1], archived: [OLD_RELEASE] });

      await getCycles(token, baseUrl, projectKey, {
        releaseName: "release",
        filter: { isArchived: true },
      });

      expect(bodiesTo(RELEASE_PATH).map((b: any) => b.filter)).toEqual([
        { name: "release" },
        { name: "release", isArchived: true },
      ]);
      expect(bodiesTo(CYCLE_PATH)[0]).toMatchObject({
        releaseId: [512, 300],
        filter: { isArchived: true },
      });
    });

    it("looks in active releases only when active cycles are asked for", async () => {
      mockSearch({ active: [RELEASE_1], archived: [OLD_RELEASE] });

      await getCycles(token, baseUrl, projectKey, {
        filter: { isArchived: false },
      });

      expect(callsTo(RELEASE_PATH)).toHaveLength(1);
      expect(bodiesTo(CYCLE_PATH)[0].releaseId).toEqual([512]);
    });

    it("refuses more releases than one cycle search accepts", async () => {
      mockSearch({ active: [RELEASE_1], activeTotal: 501 });

      await expect(getCycles(token, baseUrl, projectKey, {})).rejects.toThrow(
        /501 releases.*at most 500.*releaseName.*releaseId/s,
      );
      expect(callsTo(CYCLE_PATH)).toHaveLength(0);
    });

    it("counts active and archived releases together against that limit", async () => {
      mockSearch({
        active: [RELEASE_1],
        activeTotal: 500,
        archived: [OLD_RELEASE],
      });

      await expect(
        getCycles(token, baseUrl, projectKey, { filter: { isArchived: true } }),
      ).rejects.toThrow(/501 releases/);
    });

    it("reports a failed release lookup without searching cycles", async () => {
      mockFetchFail(403, { message: "Your plan does not include this API." });

      await expect(getCycles(token, baseUrl, projectKey, {})).rejects.toThrow(
        /Your plan does not include this API\.[\s\S]*release\/search/,
      );
      expect(callsTo(CYCLE_PATH)).toHaveLength(0);
    });
  });

  it("rejects releaseId and releaseName together before any request", async () => {
    mockSearch({});

    await expect(
      getCycles(token, baseUrl, projectKey, {
        releaseId: 512,
        releaseName: "Release 1",
      }),
    ).rejects.toThrow(/either 'releaseId' or 'releaseName'/);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  // QMetry answers an archived release with a plain empty list, which reads as
  // "this release has no cycles" unless the result says what was not searched.
  describe("empty results", () => {
    it("says archived releases were not searched when no release matches", async () => {
      mockSearch({ archived: [OLD_RELEASE] });

      const result: any = await getCycles(token, baseUrl, projectKey, {
        releaseName: "Release 0.9",
      });

      expect(result).toMatchObject(EMPTY);
      expect(result._note).toMatch(
        /No active release.*'Release 0\.9'.*not searched.*filter\.isArchived: true/s,
      );
      expect(callsTo(CYCLE_PATH)).toHaveLength(0);
    });

    it("says so when neither an active nor an archived release matches", async () => {
      mockSearch({});

      const result: any = await getCycles(token, baseUrl, projectKey, {
        releaseName: "Nope",
        filter: { isArchived: true },
      });

      expect(result).toMatchObject(EMPTY);
      expect(result._note).toMatch(
        /No active or archived release.*'Nope'.*'Fetch Releases'/s,
      );
      expect(callsTo(CYCLE_PATH)).toHaveLength(0);
    });

    it("says archived cycles were not searched when no active cycle matches", async () => {
      mockSearch({ cycles: EMPTY });

      const result: any = await getCycles(token, baseUrl, projectKey, {
        releaseId: 300,
      });

      expect(result).toMatchObject(EMPTY);
      expect(result._note).toMatch(
        /No active cycle.*not searched.*filter\.isArchived: true/s,
      );
    });

    it.each([
      ["isArchived was set", { releaseId: 300, filter: { isArchived: true } }],
      ["it is a following page", { next: "cursor-2" }],
    ])("adds no note when %s", async (_label, payload) => {
      mockSearch({ cycles: EMPTY });

      await expect(
        getCycles(token, baseUrl, projectKey, payload),
      ).resolves.toEqual(EMPTY);
    });
  });
});

describe("getBuilds", () => {
  const response = {
    data: [{ buildId: 77, name: "Build 12" }],
    total: 2,
    isBuildSelectionMandatory: false,
    pagination: { hasMore: true, next: "cursor-2" },
  };

  it("POSTs to build/search and returns the page with its cursor", async () => {
    mockFetchOk(response);

    await expect(getBuilds(token, baseUrl, projectKey, {})).resolves.toEqual(
      response,
    );

    const { url, method, headers } = sentRequest();
    expect(url).toBe(`${baseUrl}/rest/api/1/build/search`);
    expect(method).toBe("POST");
    expect(headers).toMatchObject({
      ...jsonHeaders,
      "User-Agent": expect.stringMatching(/SmartBear MCP Server/),
    });
  });

  // toEqual: leftovers of the old list contract (start, page, JSON-string
  // filter) must not be sent, nor a default sort: the API sorts by name only.
  it.each([
    ["10 builds in the API's own order by default", {}, { limit: 10 }],
    [
      "the caller's limit, filter, sort and fields",
      {
        limit: 25,
        filter: { name: "build", isArchived: true, cycleCount: 0 },
        sort: { name: "ASC" as const },
        fields: ["buildId" as const, "createdDate" as const],
      },
      {
        limit: 25,
        filter: { name: "build", isArchived: true, cycleCount: 0 },
        sort: { name: "ASC" },
        fields: ["buildId", "createdDate"],
      },
    ],
    [
      "only the cursor and limit for a following page",
      {
        next: "cursor-2",
        limit: 25,
        filter: { name: "build" },
        sort: { name: "ASC" as const },
        fields: ["name" as const],
      },
      { next: "cursor-2", limit: 25 },
    ],
  ])("sends %s", async (_label, payload, sent) => {
    mockFetchOk(response);

    await getBuilds(token, baseUrl, projectKey, payload);

    expect(sentRequest().body).toEqual(sent);
  });

  it("surfaces QMetry's message for a rejected request", async () => {
    mockFetchFail(400, {
      success: false,
      message: "Invalid or expired pagination cursor",
    });

    await expect(
      getBuilds(token, baseUrl, projectKey, { next: "edited" }),
    ).rejects.toThrow(
      /QMetry API error 400: Invalid or expired pagination cursor/,
    );
  });
});

describe("getPlatforms", () => {
  const response = {
    data: [{ platformId: 15, name: "Chrome on Windows" }],
    total: 2,
    pagination: { hasMore: true, next: "cursor-2" },
  };

  it("POSTs to platform/search and returns the page with its cursor", async () => {
    mockFetchOk(response);

    await expect(getPlatforms(token, baseUrl, projectKey, {})).resolves.toEqual(
      response,
    );

    const { url, method, headers } = sentRequest();
    expect(url).toBe(`${baseUrl}/rest/api/1/platform/search`);
    expect(method).toBe("POST");
    expect(headers).toMatchObject({
      ...jsonHeaders,
      "User-Agent": expect.stringMatching(/SmartBear MCP Server/),
    });
  });

  // toEqual: the API rejects or misreads leftovers of the old list contract
  // (start, page, JSON-string filter and sort), so none may be sent.
  it.each([
    [
      "10 platforms, newest first, by default",
      {},
      { limit: 10, sort: { platformId: "DESC" } },
    ],
    [
      "the caller's limit, filter, sort and fields",
      {
        limit: 25,
        filter: { name: "chrome", isArchived: true },
        sort: { name: "ASC" as const },
        fields: ["platformId" as const, "createdBy" as const],
      },
      {
        limit: 25,
        filter: { name: "chrome", isArchived: true },
        sort: { name: "ASC" },
        fields: ["platformId", "createdBy"],
      },
    ],
    [
      "only the cursor and limit for a following page",
      {
        next: "cursor-2",
        limit: 25,
        filter: { name: "chrome" },
        sort: { name: "ASC" as const },
        fields: ["name" as const],
      },
      { next: "cursor-2", limit: 25 },
    ],
  ])("sends %s", async (_label, payload, sent) => {
    mockFetchOk(response);

    await getPlatforms(token, baseUrl, projectKey, payload);

    expect(sentRequest().body).toEqual(sent);
  });

  it("surfaces QMetry's message for a rejected request", async () => {
    mockFetchFail(400, {
      success: false,
      message: "Invalid or expired pagination cursor",
    });

    await expect(
      getPlatforms(token, baseUrl, projectKey, { next: "edited" }),
    ).rejects.toThrow(
      /QMetry API error 400: Invalid or expired pagination cursor/,
    );
  });
});

describe("getApiQuotaStatus", () => {
  it("should GET the quota status with scope 'default' header and no body", async () => {
    const response = {
      limitEnabled: true,
      hourly: { limit: 1000, consumed: 0, remaining: 1000 },
      daily: { limit: 10000, consumed: 128, remaining: 9872 },
    };
    mockFetchOk(response);

    await expect(
      getApiQuotaStatus(token, baseUrl, projectKey, {}),
    ).resolves.toEqual(response);

    const { url, method, headers, body } = sentRequest();
    expect(url).toBe(`${baseUrl}/rest/admin/apiquota/status`);
    expect(method).toBe("GET");
    expect(headers).toMatchObject({
      apikey: token,
      scope: "default",
      "Content-Type": "application/json",
      "User-Agent": expect.stringMatching(/SmartBear MCP Server/),
    });
    expect(body).toBeUndefined();
  });

  it("should propagate API errors", async () => {
    mockFetchFail(401, "Invalid API key");
    await expect(
      getApiQuotaStatus(token, baseUrl, projectKey, {}),
    ).rejects.toThrow(/QMetry API error 401: Invalid API key/);
  });
});

describe("create and update releases and cycles", () => {
  type WriteFn = (
    token: string,
    baseUrl: string,
    project: string,
    payload: any,
  ) => Promise<unknown>;
  const send = (write: WriteFn, payload: unknown) =>
    write(token, baseUrl, projectKey, payload);

  it.each<
    [
      name: string,
      method: string,
      path: string,
      payload: unknown,
      write: WriteFn,
    ]
  >([
    [
      "createRelease",
      "POST",
      "/rest/admin/release",
      {
        release: {
          name: "Release 2.0",
          description: "Major release",
          startDate: "01-01-2024",
          targetDate: "31-03-2024",
        },
        cycle: { name: "Sprint 1", isLocked: false, isArchived: false },
      },
      createRelease,
    ],
    [
      "createCycle",
      "POST",
      "/rest/admin/cycle",
      {
        cycle: {
          name: "Sprint 2",
          startDate: "01-02-2024",
          targetDate: "15-02-2024",
          releaseID: 12345,
        },
      },
      createCycle,
    ],
    [
      "updateRelease",
      "PUT",
      "/rest/admin/release",
      {
        release: {
          projectID: 347,
          releaseID: 1631,
          name: "Q3-25 Performance Benchmarking Test.2",
          description: "<p><strong>Sprint 53</strong></p>",
          startDate: "06-25-2025",
          targetDate: "06-26-2025",
        },
      },
      updateRelease,
    ],
    [
      "updateRelease",
      "PUT",
      "/rest/admin/release",
      {
        release: { projectID: 347, releaseID: 1631, targetDate: "06-26-2025" },
      },
      updateRelease,
    ],
    [
      "updateCycle",
      "PUT",
      "/rest/admin/cycle",
      { cycle: { name: "Updated Sprint 2", buildID: 1494, releaseID: 3729 } },
      updateCycle,
    ],
    [
      "updateCycle",
      "PUT",
      "/rest/admin/cycle",
      { cycle: { buildID: 1494, releaseID: 3729, targetDate: "11-11-2018" } },
      updateCycle,
    ],
  ])("%s sends a %s to %s: %j", async (_name, method, path, payload, write) => {
    const response = { success: true, message: "Done" };
    mockFetchOk(response);

    await expect(send(write, payload)).resolves.toEqual(response);

    const sent = sentRequest();
    expect(sent.url).toBe(`${baseUrl}${path}`);
    expect(sent.method).toBe(method);
    expect(sent.headers).toMatchObject({
      ...jsonHeaders,
      "User-Agent": expect.stringMatching(/SmartBear MCP Server/),
    });
    // Updates must send nothing beyond the given fields; creates add defaults.
    if (method === "PUT") expect(sent.body).toEqual(payload);
    else expect(sent.body).toMatchObject(payload as object);
  });

  const missing = (field: string) =>
    `Missing or invalid required parameter: '${field}'`;

  it.each<[name: string, message: string, payload: unknown, write: WriteFn]>([
    ["createRelease", missing("release.name"), { release: {} }, createRelease],
    [
      "createCycle",
      missing("cycle.name"),
      { cycle: { releaseID: 12345 } },
      createCycle,
    ],
    ["updateCycle", missing("cycle"), {}, updateCycle],
    [
      "updateCycle",
      missing("cycle.buildID"),
      { cycle: { releaseID: 3729, name: "C" } },
      updateCycle,
    ],
    [
      "updateCycle",
      missing("cycle.releaseID"),
      { cycle: { buildID: 1494, name: "C" } },
      updateCycle,
    ],
    [
      "updateCycle",
      "At least one of",
      { cycle: { buildID: 1494, releaseID: 3729 } },
      updateCycle,
    ],
    [
      "updateCycle",
      "Invalid parameter: 'cycle.name' must not be empty",
      { cycle: { buildID: 1494, releaseID: 3729, name: "  " } },
      updateCycle,
    ],
    [
      "updateRelease",
      missing("release.projectID"),
      { release: { releaseID: 1631, name: "R" } },
      updateRelease,
    ],
    [
      "updateRelease",
      missing("release.releaseID"),
      { release: { projectID: 347, name: "R" } },
      updateRelease,
    ],
    [
      "updateRelease",
      "At least one of",
      { release: { projectID: 347, releaseID: 1631 } },
      updateRelease,
    ],
    [
      "updateRelease",
      "Invalid parameter: 'release.name' must not be empty",
      { release: { projectID: 347, releaseID: 1631, name: "  " } },
      updateRelease,
    ],
  ])("%s refuses without calling QMetry: %s", async (name, message, payload, write) => {
    globalThis.fetch = vi.fn();
    await expect(send(write, payload)).rejects.toThrow(`[${name}] ${message}`);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it.each<[name: string, message: string, payload: unknown, write: WriteFn]>([
    [
      "updateCycle",
      "Invalid Build ID.",
      { cycle: { buildID: 1, releaseID: 3729, name: "C" } },
      updateCycle,
    ],
    [
      "updateRelease",
      "Duplicate Release name is not allowed.",
      { release: { projectID: 347, releaseID: 1631, name: "Existing" } },
      updateRelease,
    ],
  ])("%s surfaces QMetry's error: %s", async (_name, message, payload, write) => {
    mockFetchFail(400, { success: false, code: "CO.X", message });
    await expect(send(write, payload)).rejects.toThrow(message);
  });
});

describe.each([
  {
    name: "UpdateCycleArgsSchema",
    parse: (cycle: Record<string, unknown>) =>
      UpdateCycleArgsSchema.safeParse({ projectKey: "MAC", cycle }),
    field: "cycle" as const,
    ids: { buildID: 1494, releaseID: 3729 },
    update: { name: "Sprint 2" },
  },
  {
    name: "UpdateReleaseArgsSchema",
    parse: (release: Record<string, unknown>) =>
      UpdateReleaseArgsSchema.safeParse({ projectKey: "MAC", release }),
    field: "release" as const,
    ids: { projectID: 347, releaseID: 1631 },
    update: { description: "d" },
  },
])("$name", ({ parse, field, ids, update }) => {
  it("accepts IDs plus one updatable field and coerces string IDs", () => {
    const stringIds = Object.fromEntries(
      Object.entries(ids).map(([key, id]) => [key, String(id)]),
    );
    const parsed = parse({ ...stringIds, ...update });
    expect((parsed.data as any)?.[field]).toEqual({ ...ids, ...update });
  });

  it.each([
    ["only IDs", {}],
    ["no releaseID", { releaseID: undefined, name: "R" }],
    ["a blank name", { name: "   " }],
  ])("rejects a request with %s", (_label, overrides) => {
    expect(parse({ ...ids, ...overrides }).success).toBe(false);
  });
});

it("UpdateReleaseArgsSchema accepts a request without projectID (filled from the project)", () => {
  const parsed = UpdateReleaseArgsSchema.parse({
    projectKey: "MAC",
    release: { releaseID: "1631", name: "R" },
  });
  expect(parsed.release).toEqual({ releaseID: 1631, name: "R" });
});

describe("resolveProjectFromInfo", () => {
  const info = {
    projectKey: "8d7b",
    currentProjectId: 347,
    currentProjectName: "Pranshu Basic Test",
  };

  it("reports the selected project for 'default'", () => {
    expect(resolveProjectFromInfo(info, "default")).toEqual({
      key: "8d7b",
      id: 347,
      name: "Pranshu Basic Test",
      source: "qmetry-selected",
    });
  });

  it("treats a missing key like 'default'", () => {
    expect(resolveProjectFromInfo(info, undefined).source).toBe(
      "qmetry-selected",
    );
  });

  it("marks an explicit key as explicit", () => {
    expect(
      resolveProjectFromInfo(
        {
          projectKey: "QT",
          currentProjectId: 192,
          currentProjectName: "QTM--to--QTM4J",
        },
        "QT",
      ),
    ).toEqual({
      key: "QT",
      id: 192,
      name: "QTM--to--QTM4J",
      source: "explicit",
    });
  });

  it("keeps ids given as strings", () => {
    expect(
      resolveProjectFromInfo({ ...info, currentProjectId: "347" }, "default"),
    ).toEqual({
      key: "8d7b",
      id: "347",
      name: "Pranshu Basic Test",
      source: "qmetry-selected",
    });
  });

  it("omits the key when the context has no projectKey", () => {
    const { projectKey: _key, ...noKey } = info;
    expect(resolveProjectFromInfo(noKey, "default")).toEqual({
      id: 347,
      name: "Pranshu Basic Test",
      source: "qmetry-selected",
    });
  });

  it("falls back to an explicit key when the context has no projectKey", () => {
    expect(resolveProjectFromInfo({ currentProjectId: 5 }, "MAC")).toEqual({
      key: "MAC",
      id: 5,
      source: "explicit",
    });
  });
});

describe("rankProjectSuggestions", () => {
  const projects = [
    { id: 192, key: "QT", name: "QTM--to--QTM4J" },
    { id: 347, key: "8d7b", name: "Pranshu Basic Test" },
    { id: 1, key: "MAC", name: "Mac Project" },
    { id: 2, key: "QMTX", name: "Other" },
  ];

  it("ranks a case-insensitive exact key or name first", () => {
    expect(rankProjectSuggestions("mac", projects)[0].key).toBe("MAC");
    expect(rankProjectSuggestions("pranshu basic test", projects)[0].key).toBe(
      "8d7b",
    );
  });

  it("suggests close keys for a typo and drops unrelated ones", () => {
    const keys = rankProjectSuggestions("QMT", projects).map((p) => p.key);
    expect(keys).toContain("QT");
    expect(keys).toContain("QMTX");
    expect(keys).not.toContain("8d7b");
  });

  it("returns at most three suggestions", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({
      id: i,
      key: `Q${i}`,
    }));
    expect(rankProjectSuggestions("Q", many)).toHaveLength(3);
  });

  it("returns nothing for an empty value", () => {
    expect(rankProjectSuggestions("  ", projects)).toEqual([]);
  });
});

describe("suggestProjects", () => {
  it("reads active projects from the project list and ranks them", async () => {
    const body = {
      data: [
        { projectID: 192, projectKey: "QT", name: "QTM--to--QTM4J" },
        { projectID: 1, projectKey: "ZZZZZZ", name: "Unrelated" },
      ],
      total: 2,
    };
    mockFetchOk(body);

    const result = await suggestProjects("t", "https://qmetry.example", "QMT");

    expect(result).toEqual([{ id: 192, key: "QT", name: "QTM--to--QTM4J" }]);
    expect(global.fetch).toHaveBeenCalledOnce();
    const [url, init] = (global.fetch as any).mock.calls[0];
    expect(url).toBe("https://qmetry.example/rest/admin/project/list");
    expect(JSON.parse(init.body).params).toEqual({ showArchive: false });
  });

  it("pages through the list until it has every project", async () => {
    const page1 = {
      data: Array.from({ length: 100 }, (_, i) => ({
        projectID: i,
        projectKey: `P${i}`,
      })),
      total: 101,
    };
    const page2 = { data: [{ projectID: 500, projectKey: "QT" }], total: 101 };
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(mockOk(page1))
      .mockResolvedValueOnce(mockOk(page2));

    const result = await suggestProjects("t", "https://qmetry.example", "QT");

    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(result[0].key).toBe("QT");
  });

  it("returns no suggestions when the lookup fails", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("down"));
    await expect(
      suggestProjects("t", "https://qmetry.example", "QMT"),
    ).resolves.toEqual([]);
  });
});
