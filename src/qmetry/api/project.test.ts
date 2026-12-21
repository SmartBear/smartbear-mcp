import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createCycle,
  createRelease,
  getApiQuotaStatus,
  getApplicationContext,
  getBuilds,
  getCustomLists,
  getExecutionStatuses,
  getExternalTrackerInfo,
  getPlatforms,
  getProjectContext,
  getProjectInfo,
  getReleasesCycles,
  rankProjectSuggestions,
  resolveProjectFromInfo,
  suggestProjects,
  updateCycle,
  updateRelease,
} from "../client/project.js";
import { QMETRY_DATE_TIME_FORMATS } from "../config/constants.js";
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

function jsonResponse(body: unknown) {
  return {
    ok: true,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

/** Routes fetch calls by path suffix; an Error value answers with HTTP 500. */
function routeFetch(routes: Record<string, unknown>) {
  global.fetch = vi.fn().mockImplementation(async (url: string) => {
    for (const [path, body] of Object.entries(routes)) {
      if (url.endsWith(path)) {
        if (body instanceof Error) {
          return { ok: false, status: 500, text: async () => body.message };
        }
        return jsonResponse(body);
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

describe("getApplicationContext", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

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
  beforeEach(() => {
    vi.resetAllMocks();
  });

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
  beforeEach(() => {
    vi.resetAllMocks();
  });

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
  beforeEach(() => {
    vi.resetAllMocks();
  });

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

  beforeEach(() => {
    vi.resetAllMocks();
  });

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

  beforeEach(() => {
    vi.resetAllMocks();
  });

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

describe("getReleasesCycles", () => {
  const token = "fake-token";
  const baseUrl = "https://qmetry.example";
  const projectKey = "TEST_PROJECT";

  const tree = {
    text: ".",
    children: [
      {
        projID: 100,
        type: "Project A",
        isArchived: false,
        isLocked: false,
        iconCls: "ad-project-ico",
        expanded: true,
        children: [
          {
            relID: 1001,
            type: "Release A1",
            isLocked: false,
            scope: "release",
            isArchived: false,
            startdate: "2026-06-09T04:00:00",
            targetdate: "2026-07-01T04:00:00",
            iconCls: "ad-release-ico",
            expanded: true,
            children: [
              {
                cyclID: 5001,
                type: "Cycle A1.1",
                isLocked: false,
                scope: "cycle",
                isArchived: false,
                iconCls: "ad-cycle-ico",
                leaf: true,
              },
            ],
          },
        ],
      },
      {
        projID: 200,
        type: "Project B",
        isArchived: false,
        isLocked: false,
        iconCls: "ad-project-ico",
        expanded: true,
        children: [
          {
            relID: 2001,
            type: "Release B1",
            isLocked: false,
            scope: "release",
            isArchived: false,
            iconCls: "ad-release-ico",
            expanded: true,
            children: [
              {
                cyclID: 6001,
                type: "Cycle B1.1",
                isLocked: false,
                scope: "cycle",
                isArchived: false,
                iconCls: "ad-cycle-ico",
                leaf: true,
              },
            ],
          },
        ],
      },
    ],
  };

  const strippedA = {
    projID: 100,
    type: "Project A",
    isArchived: false,
    isLocked: false,
    children: [
      {
        relID: 1001,
        type: "Release A1",
        isLocked: false,
        scope: "release",
        isArchived: false,
        startdate: "2026-06-09T04:00:00",
        targetdate: "2026-07-01T04:00:00",
        children: [
          {
            cyclID: 5001,
            type: "Cycle A1.1",
            isLocked: false,
            scope: "cycle",
            isArchived: false,
          },
        ],
      },
    ],
  };

  const strippedB = {
    projID: 200,
    type: "Project B",
    isArchived: false,
    isLocked: false,
    children: [
      {
        relID: 2001,
        type: "Release B1",
        isLocked: false,
        scope: "release",
        isArchived: false,
        children: [
          {
            cyclID: 6001,
            type: "Cycle B1.1",
            isLocked: false,
            scope: "cycle",
            isArchived: false,
          },
        ],
      },
    ],
  };

  function okResponse(body: unknown) {
    return {
      ok: true,
      json: async () => body,
      text: async () => JSON.stringify(body),
    };
  }

  /**
   * Routes scope/tree and applicationContext to separate responses; `info`
   * is the applicationContext's projectInfo section.
   */
  function mockFetch(
    treeBody: unknown,
    info: unknown | Error = { currentProjectId: 200 },
  ) {
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith("/rest/admin/scope/tree")) return okResponse(treeBody);
      if (url.endsWith(APP_CONTEXT_PATH)) {
        if (info instanceof Error) {
          return { ok: false, status: 500, text: async () => info.message };
        }
        return okResponse({ projectInfo: info });
      }
      throw new Error(`unexpected URL ${url}`);
    });
  }

  function treeCalls() {
    return (global.fetch as any).mock.calls.filter(([url]: [string]) =>
      url.endsWith("/rest/admin/scope/tree"),
    );
  }

  function infoCalls() {
    return callsTo(APP_CONTEXT_PATH);
  }

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("posts showArchive: false by default with the project header", async () => {
    mockFetch(tree);

    await getReleasesCycles(token, baseUrl, projectKey);

    expect(global.fetch).toHaveBeenCalledWith(
      `${baseUrl}/rest/admin/scope/tree`,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          apikey: token,
          project: projectKey,
          "Content-Type": "application/json",
          "User-Agent": expect.stringContaining("SmartBear MCP Server"),
        }),
        body: JSON.stringify({ showArchive: false }),
      }),
    );
  });

  it.each([
    true,
    false,
  ])("sends only showArchive: %s in the body", async (showArchive) => {
    mockFetch(tree);

    await getReleasesCycles(token, baseUrl, projectKey, {
      showArchive,
      projectID: 100,
      allProjects: false,
    });

    expect(treeCalls()[0][1].body).toBe(JSON.stringify({ showArchive }));
  });

  it("trims to the current project resolved via applicationContext and strips UI fields", async () => {
    mockFetch(tree, { currentProjectId: 200 });

    const result = await getReleasesCycles(token, baseUrl, projectKey);

    expect(infoCalls()).toHaveLength(1);
    expect(infoCalls()[0][1].headers.project).toBe(projectKey);
    expect(result).toEqual({ children: [strippedB] });
  });

  it("matches a string currentProjectId against numeric projID", async () => {
    mockFetch(tree, { currentProjectId: "100" });

    const result = await getReleasesCycles(token, baseUrl, projectKey);

    expect(result).toEqual({ children: [strippedA] });
  });

  it("uses the explicit projectID and skips applicationContext", async () => {
    mockFetch(tree);

    const result = await getReleasesCycles(token, baseUrl, projectKey, {
      projectID: 100,
    });

    expect(infoCalls()).toHaveLength(0);
    expect(result).toEqual({ children: [strippedA] });
  });

  it("returns every project (stripped) when allProjects is true, without applicationContext", async () => {
    mockFetch(tree);

    const result = await getReleasesCycles(token, baseUrl, projectKey, {
      allProjects: true,
      projectID: 100,
    });

    expect(infoCalls()).toHaveLength(0);
    expect(result).toEqual({ children: [strippedA, strippedB] });
  });

  it("falls back to the full tree when applicationContext fails", async () => {
    mockFetch(tree, new Error("boom"));

    const result = await getReleasesCycles(token, baseUrl, projectKey);

    expect(result).toEqual({ children: [strippedA, strippedB] });
  });

  it("falls back to the full tree when the resolved project is not in the tree", async () => {
    mockFetch(tree, { currentProjectId: 999 });

    const result = await getReleasesCycles(token, baseUrl, projectKey);

    expect(result).toEqual({ children: [strippedA, strippedB] });
  });

  it("falls back to the full tree when applicationContext has no currentProjectId", async () => {
    mockFetch(tree, {});

    const result = await getReleasesCycles(token, baseUrl, projectKey);

    expect(result).toEqual({ children: [strippedA, strippedB] });
  });

  it("uses the default project key for both calls when not provided", async () => {
    mockFetch(tree);

    await getReleasesCycles(token, baseUrl);

    expect(treeCalls()[0][1].headers.project).toBe("default");
    expect(infoCalls()[0][1].headers.project).toBe("default");
  });

  it("uses the default base URL when not provided", async () => {
    mockFetch({ text: ".", children: [] });

    await getReleasesCycles(token, "", projectKey);

    expect(global.fetch).toHaveBeenCalledWith(
      "https://testmanagement.qmetry.com/rest/admin/scope/tree",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("returns an empty children array unchanged (minus text)", async () => {
    mockFetch({ text: ".", children: [] });

    const result = await getReleasesCycles(token, baseUrl, projectKey, {});

    expect(result).toEqual({ children: [] });
  });

  it("returns a response without a children array as-is", async () => {
    mockFetch({ message: "nothing" });

    const result = await getReleasesCycles(token, baseUrl, projectKey, {});

    expect(result).toEqual({ message: "nothing" });
  });

  it("throws on a non-OK scope/tree response", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => "Unauthorized",
    });

    await expect(getReleasesCycles(token, baseUrl, projectKey)).rejects.toThrow(
      /QMetry API error 401/,
    );
  });

  it("propagates network errors from scope/tree", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("Network error"));

    await expect(getReleasesCycles(token, baseUrl, projectKey)).rejects.toThrow(
      "Network error",
    );
  });
});

describe("getBuilds", () => {
  const token = "fake-token";
  const baseUrl = "https://qmetry.example";
  const projectKey = "TEST_PROJECT";

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("should call fetch with correct URL and headers for default payload", async () => {
    const mockResponse = {
      data: [
        {
          buildID: 12345,
          name: "Build 1.0",
          isArchived: false,
          createdDate: "01-01-2024 10:00:00",
          createdBy: "developer",
          projectID: 4811,
        },
      ],
      total: 1,
    };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockResponse,
      text: async () => JSON.stringify(mockResponse),
    });

    const result = await getBuilds(token, baseUrl, projectKey, {});

    expect(global.fetch).toHaveBeenCalledWith(
      `${baseUrl}/rest/admin/drop/list`,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          apikey: token,
          project: projectKey,
          "Content-Type": "application/json",
          "User-Agent": expect.stringMatching(/SmartBear MCP Server/),
        }),
        body: expect.stringContaining('"start":0'),
      }),
    );

    expect(result).toEqual(mockResponse);
  });

  it("should call fetch with custom pagination and filter payload", async () => {
    const mockResponse = {
      data: [
        {
          buildID: 12346,
          name: "Build 2.0",
          isArchived: true,
          createdDate: "02-01-2024 10:00:00",
          createdBy: "developer",
          projectID: 4811,
        },
      ],
      total: 1,
    };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockResponse,
      text: async () => JSON.stringify(mockResponse),
    });

    const customPayload = {
      start: 10,
      limit: 20,
      page: 2,
      filter: '[{"value":[1],"type":"list","field":"isArchived"}]',
    };

    const result = await getBuilds(token, baseUrl, projectKey, customPayload);

    expect(global.fetch).toHaveBeenCalledWith(
      `${baseUrl}/rest/admin/drop/list`,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          apikey: token,
          project: projectKey,
          "Content-Type": "application/json",
          "User-Agent": expect.stringMatching(/SmartBear MCP Server/),
        }),
        body: expect.stringContaining('"start":10'),
      }),
    );

    // Verify the body contains all the expected values
    const fetchCall = (global.fetch as any).mock.calls[0];
    const body = JSON.parse(fetchCall[1].body);
    expect(body).toMatchObject({
      start: 10,
      limit: 20,
      page: 2,
      filter: '[{"value":[1],"type":"list","field":"isArchived"}]',
    });

    expect(result).toEqual(mockResponse);
  });
});

describe("getApiQuotaStatus", () => {
  const token = "fake-token";
  const baseUrl = "https://qmetry.example";
  const projectKey = "TEST_PROJECT";

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("should GET the quota status with scope 'default' header and no body", async () => {
    const mockResponse = {
      limitEnabled: true,
      hourly: {
        limit: 1000,
        consumed: 0,
        remaining: 1000,
        resetsAt: "2026-10-14T16:00:00Z",
      },
      daily: {
        limit: 10000,
        consumed: 128,
        remaining: 9872,
        resetsAt: "2026-10-15T00:00:00Z",
      },
      serverTime: "2026-10-14T15:09:47.857786253Z",
    };
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockResponse,
      text: async () => JSON.stringify(mockResponse),
    });

    const result = await getApiQuotaStatus(token, baseUrl, projectKey, {});

    expect(global.fetch).toHaveBeenCalledWith(
      `${baseUrl}/rest/admin/apiquota/status`,
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          apikey: token,
          scope: "default",
          "Content-Type": "application/json",
          "User-Agent": expect.stringMatching(/SmartBear MCP Server/),
        }),
      }),
    );
    const fetchCall = (global.fetch as any).mock.calls[0];
    expect(fetchCall[1].body).toBeUndefined();
    expect(result).toEqual(mockResponse);
  });

  it("should propagate API errors", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      json: async () => ({ message: "Invalid API key" }),
      text: async () => "Invalid API key",
    });

    await expect(
      getApiQuotaStatus(token, baseUrl, projectKey, {}),
    ).rejects.toThrow();
  });
});

describe("getPlatforms", () => {
  const token = "fake-token";
  const baseUrl = "https://qmetry.example";
  const projectKey = "TEST_PROJECT";

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("should call fetch with correct URL and headers for default payload", async () => {
    const mockResponse = {
      data: [
        {
          platformID: 18994,
          name: "Android",
          isPlatformArchived: false,
          createdDate: "16-02-2021 12:45:26",
          createdBy: "jatin",
          projectID: 4811,
          platformAttribute: " Language : CN, System Version : iOS 12",
        },
      ],
      total: 1,
    };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockResponse,
      text: async () => JSON.stringify(mockResponse),
    });

    const result = await getPlatforms(token, baseUrl, projectKey, {});

    expect(global.fetch).toHaveBeenCalledWith(
      `${baseUrl}/rest/admin/platform/list`,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          apikey: token,
          project: projectKey,
          "Content-Type": "application/json",
          "User-Agent": expect.stringMatching(/SmartBear MCP Server/),
        }),
        body: expect.stringContaining('"start":0'),
      }),
    );

    // Verify the body contains the expected default values
    const fetchCall = (global.fetch as any).mock.calls[0];
    const body = JSON.parse(fetchCall[1].body);
    expect(body).toMatchObject({
      start: 0,
      page: 1,
      limit: 10,
      filter: "[]",
      sort: expect.stringContaining("name"),
    });

    expect(result).toEqual(mockResponse);
  });

  it("should call fetch with custom sorting and archive filter payload", async () => {
    const mockResponse = {
      data: [
        {
          platformID: 15139,
          name: "Mac Pro",
          isPlatformArchived: true,
          createdDate: "15-05-2020 00:29:40",
          createdBy: "afzal.ansari",
          projectID: 4811,
        },
      ],
      total: 1,
    };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockResponse,
      text: async () => JSON.stringify(mockResponse),
    });

    const customPayload = {
      start: 0,
      limit: 25,
      page: 1,
      sort: '[{"property":"platformID","direction":"DESC"}]',
      filter: '[{"value":[1],"type":"list","field":"isArchived"}]',
    };

    const result = await getPlatforms(
      token,
      baseUrl,
      projectKey,
      customPayload,
    );

    expect(global.fetch).toHaveBeenCalledWith(
      `${baseUrl}/rest/admin/platform/list`,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          apikey: token,
          project: projectKey,
          "Content-Type": "application/json",
          "User-Agent": expect.stringMatching(/SmartBear MCP Server/),
        }),
        body: expect.stringContaining('"start":0'),
      }),
    );

    // Verify the body contains all the expected values
    const fetchCall = (global.fetch as any).mock.calls[0];
    const body = JSON.parse(fetchCall[1].body);
    expect(body).toMatchObject({
      start: 0,
      limit: 25,
      page: 1,
      sort: '[{"property":"platformID","direction":"DESC"}]',
      filter: '[{"value":[1],"type":"list","field":"isArchived"}]',
    });

    expect(result).toEqual(mockResponse);
  });
});

describe("createRelease", () => {
  const token = "fake-token";
  const baseUrl = "https://qmetry.example";
  const projectKey = "TEST_PROJECT";

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("should call fetch with correct URL and headers for creating a release with cycle", async () => {
    const mockResponse = {
      success: true,
      releaseID: 12345,
      message: "Release created successfully",
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockResponse,
      text: async () => JSON.stringify(mockResponse),
    });

    const payload = {
      release: {
        name: "Release 2.0",
        description: "Major release",
        startDate: "01-01-2024",
        targetDate: "31-03-2024",
      },
      cycle: {
        name: "Sprint 1",
        isLocked: false,
        isArchived: false,
      },
    };

    const result = await createRelease(token, baseUrl, projectKey, payload);

    expect(globalThis.fetch).toHaveBeenCalledWith(
      `${baseUrl}/rest/admin/release`,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          apikey: token,
          project: projectKey,
          "Content-Type": "application/json",
          "User-Agent": expect.stringMatching(/SmartBear MCP Server/),
        }),
      }),
    );

    const fetchCall = (globalThis.fetch as any).mock.calls[0];
    const body = JSON.parse(fetchCall[1].body);
    expect(body).toMatchObject({
      release: {
        name: "Release 2.0",
        description: "Major release",
        startDate: "01-01-2024",
        targetDate: "31-03-2024",
      },
      cycle: {
        name: "Sprint 1",
        isLocked: false,
        isArchived: false,
      },
    });

    expect(result).toEqual(mockResponse);
  });

  it("should throw error when release name is missing", async () => {
    const payload = {
      release: {
        name: undefined as any,
      },
    };

    await expect(
      createRelease(token, baseUrl, projectKey, payload),
    ).rejects.toThrow(
      "[createRelease] Missing or invalid required parameter: 'release.name'",
    );
  });
});

describe("createCycle", () => {
  const token = "fake-token";
  const baseUrl = "https://qmetry.example";
  const projectKey = "TEST_PROJECT";

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("should call fetch with correct URL and headers for creating a cycle", async () => {
    const mockResponse = {
      success: true,
      cycleID: 67890,
      message: "Cycle created successfully",
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockResponse,
      text: async () => JSON.stringify(mockResponse),
    });

    const payload = {
      cycle: {
        name: "Sprint 2",
        startDate: "01-02-2024",
        targetDate: "15-02-2024",
        releaseID: 12345,
      },
    };

    const result = await createCycle(token, baseUrl, projectKey, payload);

    expect(globalThis.fetch).toHaveBeenCalledWith(
      `${baseUrl}/rest/admin/cycle`,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          apikey: token,
          project: projectKey,
          "Content-Type": "application/json",
          "User-Agent": expect.stringMatching(/SmartBear MCP Server/),
        }),
      }),
    );

    expect(result).toEqual(mockResponse);
  });

  it("should throw error when cycle name is missing", async () => {
    const payload = {
      cycle: {
        name: undefined as any,
        releaseID: 12345,
      },
    };

    await expect(
      createCycle(token, baseUrl, projectKey, payload),
    ).rejects.toThrow(
      "[createCycle] Missing or invalid required parameter: 'cycle.name'",
    );
  });
});

describe("updateCycle", () => {
  const token = "fake-token";
  const baseUrl = "https://qmetry.example";
  const projectKey = "TEST_PROJECT";

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("should call fetch with correct URL and headers for updating a cycle", async () => {
    const mockResponse = {
      success: true,
      message: "Cycle updated successfully",
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockResponse,
      text: async () => JSON.stringify(mockResponse),
    });

    const payload = {
      cycle: {
        name: "Updated Sprint 2",
        buildID: 1494,
        releaseID: 3729,
      },
    };

    const result = await updateCycle(token, baseUrl, projectKey, payload);

    expect(globalThis.fetch).toHaveBeenCalledWith(
      `${baseUrl}/rest/admin/cycle`,
      expect.objectContaining({
        method: "PUT",
        headers: expect.objectContaining({
          apikey: token,
          project: projectKey,
          "Content-Type": "application/json",
          "User-Agent": expect.stringMatching(/SmartBear MCP Server/),
        }),
      }),
    );

    const fetchCall = (globalThis.fetch as any).mock.calls[0];
    const body = JSON.parse(fetchCall[1].body);
    expect(body).toMatchObject({
      cycle: {
        name: "Updated Sprint 2",
        buildID: 1494,
        releaseID: 3729,
      },
    });

    expect(result).toEqual(mockResponse);
  });

  it("should throw error when buildID is missing", async () => {
    const payload = {
      cycle: {
        buildID: undefined as any,
        releaseID: 3729,
      },
    };

    await expect(
      updateCycle(token, baseUrl, projectKey, payload),
    ).rejects.toThrow(
      "[updateCycle] Missing or invalid required parameter: 'cycle.buildID'",
    );
  });

  it("sends only the provided field alongside the IDs", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
      text: async () => JSON.stringify({ success: true }),
    });

    await updateCycle(token, baseUrl, projectKey, {
      cycle: { buildID: 1494, releaseID: 3729, targetDate: "11-11-2018" },
    });

    const body = JSON.parse((globalThis.fetch as any).mock.calls[0][1].body);
    expect(body).toEqual({
      cycle: { buildID: 1494, releaseID: 3729, targetDate: "11-11-2018" },
    });
  });

  it("throws a ToolError when cycle is missing", async () => {
    globalThis.fetch = vi.fn();
    await expect(
      updateCycle(token, baseUrl, projectKey, {} as any),
    ).rejects.toThrow(
      "[updateCycle] Missing or invalid required parameter: 'cycle'.",
    );
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("throws when releaseID is missing", async () => {
    globalThis.fetch = vi.fn();
    await expect(
      updateCycle(token, baseUrl, projectKey, {
        cycle: { buildID: 1494, releaseID: undefined as any, name: "C" },
      }),
    ).rejects.toThrow(
      "[updateCycle] Missing or invalid required parameter: 'cycle.releaseID'",
    );
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("throws when no updatable field is provided", async () => {
    globalThis.fetch = vi.fn();
    await expect(
      updateCycle(token, baseUrl, projectKey, {
        cycle: { buildID: 1494, releaseID: 3729 },
      }),
    ).rejects.toThrow("[updateCycle] At least one of");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("throws when name is blank", async () => {
    globalThis.fetch = vi.fn();
    await expect(
      updateCycle(token, baseUrl, projectKey, {
        cycle: { buildID: 1494, releaseID: 3729, name: "  " },
      }),
    ).rejects.toThrow("'cycle.name' must not be empty");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("surfaces QMetry's error message", async () => {
    const errorBody = {
      success: false,
      code: "CO.INVALID_BUILD_ID",
      message: "Invalid Build ID.",
    };
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      statusText: "Bad Request",
      json: async () => errorBody,
      text: async () => JSON.stringify(errorBody),
    });

    await expect(
      updateCycle(token, baseUrl, projectKey, {
        cycle: { buildID: 1, releaseID: 3729, name: "C" },
      }),
    ).rejects.toThrow(/Invalid Build ID/);
  });
});

describe("UpdateCycleArgsSchema", () => {
  it("accepts IDs plus one updatable field and coerces string IDs", () => {
    const parsed = UpdateCycleArgsSchema.parse({
      projectKey: "MAC",
      cycle: { buildID: "1494", releaseID: "3729", name: "Sprint 2" },
    });
    expect(parsed.cycle).toEqual({
      buildID: 1494,
      releaseID: 3729,
      name: "Sprint 2",
    });
  });

  it("rejects a request with only IDs", () => {
    const result = UpdateCycleArgsSchema.safeParse({
      projectKey: "MAC",
      cycle: { buildID: 1494, releaseID: 3729 },
    });
    expect(result.success).toBe(false);
  });

  it("rejects a request without releaseID", () => {
    const result = UpdateCycleArgsSchema.safeParse({
      projectKey: "MAC",
      cycle: { buildID: 1494, name: "C" },
    });
    expect(result.success).toBe(false);
  });

  it("rejects a blank name", () => {
    const result = UpdateCycleArgsSchema.safeParse({
      projectKey: "MAC",
      cycle: { buildID: 1494, releaseID: 3729, name: "   " },
    });
    expect(result.success).toBe(false);
  });
});

describe("updateRelease", () => {
  const token = "fake-token";
  const baseUrl = "https://qmetry.example";
  const projectKey = "TEST_PROJECT";

  const mockOk = (response: unknown) => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => response,
      text: async () => JSON.stringify(response),
    });
  };

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("sends a PUT to /rest/admin/release with the full release body", async () => {
    const mockResponse = { success: true, message: "Release updated" };
    mockOk(mockResponse);

    const payload = {
      release: {
        projectID: 347,
        releaseID: 1631,
        name: "Q3-25 Performance Benchmarking Test.2",
        description: "<p><strong>Sprint 53</strong></p>",
        startDate: "06-25-2025",
        targetDate: "06-26-2025",
      },
    };

    const result = await updateRelease(token, baseUrl, projectKey, payload);

    expect(globalThis.fetch).toHaveBeenCalledWith(
      `${baseUrl}/rest/admin/release`,
      expect.objectContaining({
        method: "PUT",
        headers: expect.objectContaining({
          apikey: token,
          project: projectKey,
          "Content-Type": "application/json",
        }),
      }),
    );
    const body = JSON.parse((globalThis.fetch as any).mock.calls[0][1].body);
    expect(body).toEqual(payload);
    expect(result).toEqual(mockResponse);
  });

  it("sends only the provided field alongside the IDs", async () => {
    mockOk({ success: true });

    await updateRelease(token, baseUrl, projectKey, {
      release: { projectID: 347, releaseID: 1631, targetDate: "06-26-2025" },
    });

    const body = JSON.parse((globalThis.fetch as any).mock.calls[0][1].body);
    expect(body).toEqual({
      release: { projectID: 347, releaseID: 1631, targetDate: "06-26-2025" },
    });
  });

  it("throws when projectID is missing", async () => {
    globalThis.fetch = vi.fn();
    await expect(
      updateRelease(token, baseUrl, projectKey, {
        release: { projectID: undefined as any, releaseID: 1631, name: "R" },
      }),
    ).rejects.toThrow(
      "[updateRelease] Missing or invalid required parameter: 'release.projectID'",
    );
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("throws when releaseID is missing", async () => {
    await expect(
      updateRelease(token, baseUrl, projectKey, {
        release: { projectID: 347, releaseID: undefined as any, name: "R" },
      }),
    ).rejects.toThrow(
      "[updateRelease] Missing or invalid required parameter: 'release.releaseID'",
    );
  });

  it("throws when no updatable field is provided", async () => {
    globalThis.fetch = vi.fn();
    await expect(
      updateRelease(token, baseUrl, projectKey, {
        release: { projectID: 347, releaseID: 1631 },
      }),
    ).rejects.toThrow("[updateRelease] At least one of");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("throws when name is blank", async () => {
    await expect(
      updateRelease(token, baseUrl, projectKey, {
        release: { projectID: 347, releaseID: 1631, name: "  " },
      }),
    ).rejects.toThrow("'release.name' must not be empty");
  });

  it("surfaces QMetry's duplicate release name error", async () => {
    const errorBody = {
      success: false,
      code: "AD.RELEASE_DUPLICATE",
      message: "Duplicate Release name is not allowed.",
    };
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      statusText: "Bad Request",
      json: async () => errorBody,
      text: async () => JSON.stringify(errorBody),
    });

    await expect(
      updateRelease(token, baseUrl, projectKey, {
        release: { projectID: 347, releaseID: 1631, name: "Existing" },
      }),
    ).rejects.toThrow(/Duplicate Release name is not allowed/);
  });
});

describe("UpdateReleaseArgsSchema", () => {
  it("accepts IDs plus one updatable field and coerces string IDs", () => {
    const parsed = UpdateReleaseArgsSchema.parse({
      projectKey: "MAC",
      release: { projectID: "347", releaseID: "1631", description: "d" },
    });
    expect(parsed.release).toEqual({
      projectID: 347,
      releaseID: 1631,
      description: "d",
    });
  });

  it("rejects a request with only IDs", () => {
    const result = UpdateReleaseArgsSchema.safeParse({
      projectKey: "MAC",
      release: { projectID: 347, releaseID: 1631 },
    });
    expect(result.success).toBe(false);
  });

  it("rejects a request without releaseID", () => {
    const result = UpdateReleaseArgsSchema.safeParse({
      projectKey: "MAC",
      release: { projectID: 347, name: "R" },
    });
    expect(result.success).toBe(false);
  });

  it("accepts a request without projectID (filled from the project)", () => {
    const parsed = UpdateReleaseArgsSchema.parse({
      projectKey: "MAC",
      release: { releaseID: "1631", name: "R" },
    });
    expect(parsed.release).toEqual({ releaseID: 1631, name: "R" });
  });

  it("rejects a blank name", () => {
    const result = UpdateReleaseArgsSchema.safeParse({
      projectKey: "MAC",
      release: { releaseID: 1631, name: "  " },
    });
    expect(result.success).toBe(false);
  });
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
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("reads active projects from the project list and ranks them", async () => {
    const body = {
      data: [
        { projectID: 192, projectKey: "QT", name: "QTM--to--QTM4J" },
        { projectID: 1, projectKey: "ZZZZZZ", name: "Unrelated" },
      ],
      total: 2,
    };
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => body,
      text: async () => JSON.stringify(body),
    });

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
      .mockResolvedValueOnce({
        ok: true,
        json: async () => page1,
        text: async () => JSON.stringify(page1),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => page2,
        text: async () => JSON.stringify(page2),
      });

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
