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

describe("getReleasesCycles", () => {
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

  const TREE_PATH = "/rest/admin/scope/tree";

  /** `info` is applicationContext's projectInfo section, or its failure. */
  function mockFetch(
    treeBody: unknown,
    info: unknown | Error = { currentProjectId: 200 },
  ) {
    routeFetch({
      [TREE_PATH]: treeBody,
      [APP_CONTEXT_PATH]: info instanceof Error ? info : { projectInfo: info },
    });
  }

  function treeCalls() {
    return callsTo(TREE_PATH);
  }

  function infoCalls() {
    return callsTo(APP_CONTEXT_PATH);
  }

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

  it.each([
    ["applicationContext fails", new Error("boom")],
    ["the resolved project is not in the tree", { currentProjectId: 999 }],
    ["applicationContext has no currentProjectId", {}],
  ])("falls back to the full tree when %s", async (_label, info) => {
    mockFetch(tree, info);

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

  it.each([
    [
      "an empty children array unchanged (minus text)",
      { text: ".", children: [] },
      { children: [] },
    ],
    [
      "a response without a children array as-is",
      { message: "nothing" },
      { message: "nothing" },
    ],
  ])("returns %s", async (_label, body, expected) => {
    mockFetch(body);

    await expect(
      getReleasesCycles(token, baseUrl, projectKey, {}),
    ).resolves.toEqual(expected);
  });

  it("throws on a non-OK scope/tree response", async () => {
    mockFetchFail(401, "Unauthorized");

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
