import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchIssuesLinkedToTestCase } from "../client/issues.js";
import { fetchRequirementsLinkedToTestCase } from "../client/requirement.js";
import { fetchTestCasesLinkedToRequirement } from "../client/testcase.js";
import {
  fetchLinkedIssuesByTestCaseRun,
  fetchTestCasesByTestSuite,
} from "../client/testsuite.js";
import { TOOLS } from "../client/tools/index.js";
import { omitListUiMetadata } from "../client/utils.js";
import {
  LinkedIssuesByTestCaseRunArgsSchema,
  TestCasesLinkedToRequirementArgsSchema,
} from "../types/common.js";

const token = "fake-token";
const baseUrl = "https://qmetry.example";
const projectKey = "TEST_PROJECT";

const mockOk = (data: unknown) => ({
  ok: true,
  json: async () => data,
  text: async () => JSON.stringify(data),
});

/** Shape of a QMetry linked-entity list response, as captured from a real instance (values anonymised). */
function gridResponse(rows: Record<string, unknown>[]) {
  return {
    data: rows,
    total: rows.length,
    filter: [],
    filterTemplate: [
      {
        field: "priorityAlias",
        isUDF: false,
        fieldType: "list",
        displayName: "Priority",
      },
    ],
    columns: {
      visibleColumns: [
        {
          field: "entityKey",
          isUDF: false,
          order: 1,
          width: "150",
          checked: true,
          displayName: "Entity Key",
        },
      ],
      hiddenColumns: [
        { field: "tcStepCount", isUDF: false, order: 24, width: "100" },
      ],
    },
    udfFilter: "[]",
    savedFilter: "[]",
    tcFolderPath: "",
    showRootOnly: false,
    getSubEntities: true,
    viewId: 89911,
    viewName: "Default",
  };
}

const UI_KEYS = [
  "columns",
  "filterTemplate",
  "viewId",
  "viewName",
  "savedFilter",
  "udfFilter",
  "showRootOnly",
  "getSubEntities",
  "tcFolderPath",
  "rqFolderPath",
];

function expectNoUiMetadata(result: any) {
  for (const key of UI_KEYS) expect(result).not.toHaveProperty(key);
}

const tcRow = {
  tcID: 101,
  tcVersionID: 201,
  tcVersion: 1,
  entityKey: "TP-TC-1",
  summary: "Login works",
  priorityAlias: "High",
  tcFolderPath: "/Smoke",
  latestExecutionStatus: "Passed",
  latestExecutionStatusBGColor: "#1E9E5B",
};

describe("omitListUiMetadata", () => {
  it("removes grid metadata and keeps data, total and filter", () => {
    const result = omitListUiMetadata(gridResponse([tcRow])) as any;

    expectNoUiMetadata(result);
    expect(result.total).toBe(1);
    expect(result.filter).toEqual([]);
  });

  it("removes row colour fields but keeps every ID and the row's own folder path", () => {
    const result = omitListUiMetadata(gridResponse([tcRow])) as any;

    const { latestExecutionStatusBGColor: _colour, ...expectedRow } = tcRow;
    expect(result.data).toEqual([expectedRow]);
  });

  it("does not mutate the input", () => {
    const input = gridResponse([tcRow]);
    omitListUiMetadata(input);

    expect(input).toHaveProperty("columns");
    expect(input.data[0]).toHaveProperty("latestExecutionStatusBGColor");
  });

  it("returns non-object results unchanged", () => {
    expect(omitListUiMetadata(null)).toBeNull();
    expect(omitListUiMetadata("text")).toBe("text");
    const list = [{ columns: 1 }];
    expect(omitListUiMetadata(list)).toBe(list);
  });
});

describe("linked-entity list clients", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  const lastCall = () => {
    const [url, init] = (global.fetch as any).mock.calls[0];
    return { url, method: init.method, body: JSON.parse(init.body) };
  };

  describe("fetchTestCasesLinkedToRequirement", () => {
    it("POSTs to /testcases/list/forRQ with defaults and strips UI metadata", async () => {
      global.fetch = vi.fn().mockResolvedValue(mockOk(gridResponse([tcRow])));

      const result: any = await fetchTestCasesLinkedToRequirement(
        token,
        baseUrl,
        projectKey,
        { rqID: 3977081 } as any,
      );

      const { url, method, body } = lastCall();
      expect(url).toBe(`${baseUrl}/rest/testcases/list/forRQ`);
      expect(method).toBe("POST");
      expect(body).toMatchObject({
        rqID: 3977081,
        getLinked: true,
        getColumns: true,
        tcFolderPath: "",
        filter: "[]",
      });
      expectNoUiMetadata(result);
      expect(result.data[0]).toMatchObject({ tcID: 101, tcVersionID: 201 });
      expect(result.data[0]).not.toHaveProperty("latestExecutionStatusBGColor");
    });
  });

  describe("fetchRequirementsLinkedToTestCase", () => {
    it("POSTs to /requirements/list/forTC and strips the folder-path echo", async () => {
      const rqRow = { rqID: 301, rqVersionID: 401, entityKey: "TP-RQ-1" };
      global.fetch = vi
        .fn()
        .mockResolvedValue(
          mockOk({ data: [rqRow], total: 1, filter: [], rqFolderPath: "" }),
        );

      const result: any = await fetchRequirementsLinkedToTestCase(
        token,
        baseUrl,
        projectKey,
        { tcID: 4701289 } as any,
      );

      const { url, body } = lastCall();
      expect(url).toBe(`${baseUrl}/rest/requirements/list/forTC`);
      expect(body).toMatchObject({
        tcID: 4701289,
        getLinked: true,
        rqFolderPath: "",
      });
      expect(result).toEqual({ data: [rqRow], total: 1, filter: [] });
    });

    it("throws when tcID is missing", async () => {
      await expect(
        fetchRequirementsLinkedToTestCase(
          token,
          baseUrl,
          projectKey,
          {} as any,
        ),
      ).rejects.toThrow(
        "[fetchRequirementsLinkedToTestCase] Missing or invalid required parameter: 'tcID'.",
      );
    });
  });

  describe("fetchTestCasesByTestSuite", () => {
    it("POSTs to /testcases/list/forTS and strips UI metadata, keeping tctsID", async () => {
      global.fetch = vi
        .fn()
        .mockResolvedValue(mockOk(gridResponse([{ ...tcRow, tctsID: 77 }])));

      const result: any = await fetchTestCasesByTestSuite(
        token,
        baseUrl,
        projectKey,
        { tsID: 301444 } as any,
      );

      const { url, body } = lastCall();
      expect(url).toBe(`${baseUrl}/rest/testcases/list/forTS`);
      expect(body).toMatchObject({ tsID: 301444, getLinked: true });
      expectNoUiMetadata(result);
      expect(result.data[0]).toMatchObject({ tcID: 101, tctsID: 77 });
    });

    it("throws when tsID is missing", async () => {
      await expect(
        fetchTestCasesByTestSuite(token, baseUrl, projectKey, {} as any),
      ).rejects.toThrow(
        "[fetchTestCasesByTestSuite] Missing or invalid required parameter: 'tsID'.",
      );
    });
  });

  describe("fetchLinkedIssuesByTestCaseRun", () => {
    const issueRow = {
      dfId: 9001,
      tcRunID: 42837565,
      entityKey: "TP-IS-2",
      linkageLevel: "Test Case",
    };

    it("POSTs to /execution/issue/list/forTCRun and strips UI metadata", async () => {
      global.fetch = vi
        .fn()
        .mockResolvedValue(mockOk(gridResponse([issueRow])));

      const result: any = await fetchLinkedIssuesByTestCaseRun(
        token,
        baseUrl,
        projectKey,
        { entityId: 42837565 } as any,
      );

      const { url, body } = lastCall();
      expect(url).toBe(`${baseUrl}/rest/execution/issue/list/forTCRun`);
      expect(body).toMatchObject({
        entityId: 42837565,
        getLinked: true,
        getColumns: true,
        istcrFlag: true,
      });
      expectNoUiMetadata(result);
      expect(result.data).toEqual([issueRow]);
    });

    it("always sends istcrFlag=true, even if a caller passes false", async () => {
      global.fetch = vi.fn().mockResolvedValue(mockOk({ data: [], total: 0 }));

      await fetchLinkedIssuesByTestCaseRun(token, baseUrl, projectKey, {
        entityId: 1,
        istcrFlag: false,
      } as any);

      expect(lastCall().body.istcrFlag).toBe(true);
    });

    it("throws when entityId is missing", async () => {
      await expect(
        fetchLinkedIssuesByTestCaseRun(token, baseUrl, projectKey, {} as any),
      ).rejects.toThrow(
        "[fetchLinkedIssuesByTestCaseRun] Missing or invalid required parameter: 'entityId'.",
      );
    });
  });

  describe("fetchIssuesLinkedToTestCase", () => {
    it("strips the response down to data, total and filter", async () => {
      // QMetry really returns the key "createdSystem," (with a trailing comma); it must pass through untouched.
      const issueRow = { DefectId: 9745618, "createdSystem,": "QMetry" };
      global.fetch = vi
        .fn()
        .mockResolvedValue(mockOk({ data: [issueRow], total: 1, filter: [] }));

      const result = await fetchIssuesLinkedToTestCase(
        token,
        baseUrl,
        projectKey,
        { tcID: 4701289 } as any,
      );

      expect(result).toEqual({ data: [issueRow], total: 1, filter: [] });
    });
  });
});

describe("linked-entity list schemas (backward compatibility)", () => {
  it("Fetch Linked Issues of Test Case Run still accepts the old getColumns/istcrFlag fields and drops them", () => {
    const parsed = LinkedIssuesByTestCaseRunArgsSchema.parse({
      projectKey: "MAC",
      entityId: 1121218,
      getColumns: true,
      istcrFlag: false,
    });

    expect(parsed).not.toHaveProperty("getColumns");
    expect(parsed).not.toHaveProperty("istcrFlag");
    expect(parsed.entityId).toBe(1121218);
  });

  it("Fetch Linked Issues of Test Case Run explains a missing entityId", () => {
    const result = LinkedIssuesByTestCaseRunArgsSchema.safeParse({
      projectKey: "MAC",
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toContain(
      "entityId is required: pass the numeric Test Case Run ID (tcRunID).",
    );
  });

  it("Fetch Test Cases Linked to Requirement still accepts getColumns, and now coerces a string rqID", () => {
    const parsed = TestCasesLinkedToRequirementArgsSchema.parse({
      projectKey: "MAC",
      rqID: "4791316",
      getColumns: true,
    });

    expect(parsed.rqID).toBe(4791316);
    expect(parsed).not.toHaveProperty("getColumns");
  });
});

describe("linked-entity list descriptors", () => {
  const titles = [
    "Fetch Test Cases Linked to Requirement",
    "Fetch Requirements Linked to Test Case",
    "Fetch Test Cases Linked to Test Suite",
    "Fetch Linked Issues of Test Case Run",
    "Fetch Issues Linked to Test Case",
  ];

  it.each(titles)("%s: every example validates against its schema", (title) => {
    const tool = TOOLS.find((t) => t.title === title);
    expect(tool?.inputSchema).toBeDefined();
    const schema = tool?.inputSchema as NonNullable<
      typeof tool
    >["inputSchema"] &
      object;
    for (const example of tool?.examples ?? []) {
      expect(
        schema.safeParse(example.parameters).success,
        example.description,
      ).toBe(true);
    }
  });

  it.each(titles)("%s: has no blank hints or guessed list IDs", (title) => {
    const tool = TOOLS.find((t) => t.title === title);
    for (const hint of tool?.hints ?? []) {
      expect(hint.trim().length).toBeGreaterThan(10);
      expect(hint).not.toMatch(/Typically 1=/);
    }
  });
});
