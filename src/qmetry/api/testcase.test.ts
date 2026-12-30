import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTestCases,
  fetchTestCaseDetails,
  fetchTestCaseExecutions,
  fetchTestCaseSteps,
  fetchTestCases,
  fetchTestCasesLinkedToRequirement,
  fetchTestCaseVersionDetails,
  linkTestcaseToIssues,
} from "../client/testcase.js";
import {
  baseUrl,
  jsonHeaders,
  mockFetchFail,
  mockFetchOk,
  projectKey,
  sentRequest,
  token,
  UDF_JSON_FORMS,
} from "../test-helpers.js";
import { TestCaseListArgsSchema } from "../types/common.js";
import { DEFAULT_TESTCASE_FIELDS } from "../types/testcase.js";

// linkReleaseCycleWithTestCase is covered in release-cycle-scope.test.ts.

type ApiFn = (
  token: string,
  baseUrl: string,
  project: string,
  payload: any,
) => Promise<unknown>;

const call = (fn: ApiFn, payload: unknown) =>
  fn(token, baseUrl, projectKey, payload);

describe("testcase API clients", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it.each<
    [
      name: string,
      path: string,
      payload: Record<string, unknown>,
      fn: ApiFn,
      response: unknown,
    ]
  >([
    [
      "fetchTestCaseDetails",
      "/rest/testcases/getVersionDetail",
      { tcID: 123 },
      fetchTestCaseDetails,
      { id: "TC-123", name: "Login Test Case" },
    ],
    [
      "fetchTestCaseVersionDetails",
      "/rest/testcases/list",
      { id: 123, version: 2 },
      fetchTestCaseVersionDetails,
      { id: 123, version: 2, name: "Version Test" },
    ],
    [
      "fetchTestCaseSteps",
      "/rest/testcases/steps/list",
      { id: 123, version: 1 },
      fetchTestCaseSteps,
      { steps: [{ step: "Login" }, { step: "Navigate" }] },
    ],
    [
      // Gap analysis; the getLinked default is covered in linked-lists.test.ts.
      "fetchTestCasesLinkedToRequirement",
      "/rest/testcases/list/forRQ",
      { rqID: 2499315, getLinked: false },
      fetchTestCasesLinkedToRequirement,
      { data: [{ entityKey: "MAC-TC-9999" }], total: 1 },
    ],
    [
      "linkTestcaseToIssues",
      "/rest/testcases/link/issues",
      { tcID: "8d7b-TC-63", dfIDs: [2039, 2038, 2037, 1528] },
      linkTestcaseToIssues,
      { success: true },
    ],
  ])("%s POSTs to %s: %j", async (_name, path, payload, fn, response) => {
    mockFetchOk(response);

    await expect(call(fn, payload)).resolves.toEqual(response);

    const { url, method, headers, body } = sentRequest();
    expect(url).toBe(`${baseUrl}${path}`);
    expect(method).toBe("POST");
    expect(headers).toMatchObject(jsonHeaders);
    expect(body).toMatchObject(payload);
  });

  it.each<
    [name: string, field: string, payload: Record<string, unknown>, fn: ApiFn]
  >([
    [
      "fetchTestCasesLinkedToRequirement",
      "rqID",
      { getLinked: true },
      fetchTestCasesLinkedToRequirement,
    ],
    [
      "fetchTestCasesLinkedToRequirement",
      "rqID",
      { rqID: "invalid-id", getLinked: true },
      fetchTestCasesLinkedToRequirement,
    ],
    [
      "fetchTestCasesLinkedToRequirement",
      "rqID",
      { rqID: null, getLinked: true },
      fetchTestCasesLinkedToRequirement,
    ],
    ["fetchTestCaseExecutions", "tcid", {}, fetchTestCaseExecutions],
    ["linkTestcaseToIssues", "tcID", { dfIDs: [2039] }, linkTestcaseToIssues],
    [
      "linkTestcaseToIssues",
      "dfIDs",
      { tcID: "8d7b-TC-63", dfIDs: [] },
      linkTestcaseToIssues,
    ],
    [
      "createTestCases",
      "steps",
      { tcFolderID: "102653", name: "Login Test Case" },
      createTestCases,
    ],
  ])("%s rejects a missing or invalid %s: %j", async (name, field, payload, fn) => {
    await expect(call(fn, payload)).rejects.toThrow(
      `[${name}] Missing or invalid required parameter: '${field}'`,
    );
  });

  it.each([
    { tcid: 1223922 },
    {
      tcid: 1223922,
      tcversion: 3,
      filter: '[{"value":["PASS"],"type":"list","field":"executionStatus"}]',
      limit: 5,
      page: 2,
      scope: "release",
    },
  ])("fetchTestCaseExecutions POSTs %j and keeps every row", async (payload) => {
    const rows = [
      { id: 1, executionStatus: "PASS", testSuiteName: "Regression Suite" },
      { id: 2, executionStatus: "FAIL", testSuiteName: "Smoke Suite" },
    ];
    mockFetchOk({ data: rows, totalCount: 2 });

    await expect(call(fetchTestCaseExecutions, payload)).resolves.toEqual({
      data: rows.map((row) => ({ ...row, testRunUdfs: {} })),
      totalCount: 2,
    });

    const { url, method, headers, body } = sentRequest();
    expect(url).toBe(`${baseUrl}/rest/testcases/execution`);
    expect(method).toBe("POST");
    expect(headers).toMatchObject(jsonHeaders);
    expect(body).toMatchObject(payload);
  });

  it.each(
    UDF_JSON_FORMS,
  )("fetchTestCaseExecutions reads Test Run UDF values from udfjson sent as %s", async (_form, encode) => {
    const udfjson = encode({
      build: "42",
      notes: "<p>a &amp; b</p>",
      browsers: ["Chrome", "Edge"],
    });
    mockFetchOk({ data: [{ tcRunID: 1, udfjson }] });

    await expect(call(fetchTestCaseExecutions, { tcid: 1 })).resolves.toEqual({
      data: [
        {
          tcRunID: 1,
          testRunUdfs: {
            build: "42",
            notes: "a & b",
            browsers: ["Chrome", "Edge"],
          },
        },
      ],
    });
  });

  it.each([
    "not json",
    "null",
  ])("fetchTestCaseExecutions returns no UDF values when udfjson is unreadable: %s", async (udfjson) => {
    mockFetchOk({ data: [{ tcRunID: 1, udfjson }] });

    await expect(call(fetchTestCaseExecutions, { tcid: 1 })).resolves.toEqual({
      data: [{ tcRunID: 1, testRunUdfs: {} }],
    });
  });

  it.each<[string, ApiFn, Record<string, unknown>, number]>([
    ["fetchTestCases", fetchTestCases, { projectId: 150 }, 400],
    [
      "fetchTestCasesLinkedToRequirement",
      fetchTestCasesLinkedToRequirement,
      { rqID: 99999 },
      404,
    ],
    ["fetchTestCaseExecutions", fetchTestCaseExecutions, { tcid: 99999 }, 404],
  ])("%s surfaces a QMetry API error", async (_name, fn, payload, status) => {
    mockFetchFail(status, "Not possible");
    await expect(call(fn, payload)).rejects.toThrow(
      `QMetry API error ${status}: Not possible`,
    );
  });

  describe("fetchTestCases", () => {
    const projectId = 150;
    const sentBody = async (payload: Record<string, unknown>) => {
      mockFetchOk({ data: [], pagination: { hasMore: false } });
      await call(fetchTestCases, { projectId, ...payload });
      return sentRequest().body;
    };

    it("searches the project's active test cases with a short field list by default", async () => {
      const response = {
        data: [{ tcID: 1, entityKey: "MAC-TC-1" }],
        pagination: { hasMore: true, next: "abc" },
      };
      mockFetchOk(response);

      await expect(
        call(fetchTestCases, { projectId, limit: 10 }),
      ).resolves.toEqual(response);

      const { url, method, headers, body } = sentRequest();
      expect(url).toBe(`${baseUrl}/rest/api/1/testcase/search`);
      expect(method).toBe("POST");
      expect(headers).toMatchObject({
        ...jsonHeaders,
        "User-Agent": expect.stringContaining("SmartBear MCP Server"),
      });
      expect(body).toEqual({
        projectId,
        limit: 10,
        fields: DEFAULT_TESTCASE_FIELDS,
        filters: { isArchived: false },
      });
    });

    it("sends the given filters, fields and archived choice", async () => {
      const filter = {
        entityKey: ["MAC-TC-1"],
        priority: ["Major"],
        owner: "admin",
        isArchived: true,
      };
      expect(
        await sentBody({ filter, fields: ["entityKey", "plannedDate"] }),
      ).toEqual({
        projectId,
        limit: 10,
        fields: ["entityKey", "plannedDate"],
        filters: filter,
      });
    });

    it.each([
      [
        "one day",
        { createdDate: "2026-12-14" },
        { createdDateFrom: "2026-12-14", createdDateTo: "2026-12-14" },
      ],
      [
        "a range",
        { updatedDate: { from: "2026-12-01", to: "2026-12-14" } },
        { updatedDateFrom: "2026-12-01", updatedDateTo: "2026-12-14" },
      ],
      [
        "an open range",
        { createdDate: { from: "2026-12-01" } },
        { createdDateFrom: "2026-12-01" },
      ],
    ])("converts %s to QMetry's From/To date filters", async (_label, filter, sent) => {
      expect((await sentBody({ filter })).filters).toEqual({
        isArchived: false,
        ...sent,
      });
    });

    it("sends custom field filters next to the standard ones", async () => {
      const customFields = {
        Browser: ["Chrome", "Edge"],
        plannedDate: { from: "2026-12-01", to: "2026-12-14" },
      };
      expect(
        (await sentBody({ filter: { owner: "admin", customFields } })).filters,
      ).toEqual({ isArchived: false, owner: "admin", ...customFields });
    });

    it("lets a custom field filter never replace a standard one", async () => {
      expect(
        (
          await sentBody({
            filter: { owner: "admin", customFields: { owner: "x" } },
          })
        ).filters.owner,
      ).toBe("admin");
    });

    it.each([
      [{ folderId: 46 }, { folderId: 46, includeSubFolders: true }],
      [
        { folderPath: "/P/A", includeSubFolders: false },
        { folderPath: "/P/A", includeSubFolders: false },
      ],
    ])("searches a folder with its subfolders unless told not to: %j", async (filter, sent) => {
      expect((await sentBody({ filter })).filters).toEqual({
        isArchived: false,
        ...sent,
      });
    });

    it("asks for a later page with the project ID, cursor, limit and fields only", async () => {
      expect(
        await sentBody({
          next: "abc",
          limit: 25,
          fields: ["entityKey"],
          filter: { owner: "admin" },
        }),
      ).toEqual({ projectId, next: "abc", limit: 25, fields: ["entityKey"] });
      expect((await sentBody({ next: "abc" })).fields).toEqual(
        DEFAULT_TESTCASE_FIELDS,
      );
    });

    describe("input schema", () => {
      const parse = (args: Record<string, unknown>) =>
        TestCaseListArgsSchema.safeParse({ projectKey: "MAC", ...args });

      it("defaults to 10 test cases per page", () => {
        expect(parse({}).data).toEqual({ projectKey: "MAC", limit: 10 });
      });

      it.each<[string, Record<string, unknown>]>([
        ["an old JSON string filter", { filter: "[]" }],
        ["an unknown filter field", { filter: { release: [1] } }],
        ["a date that is not ISO", { filter: { createdDate: "12-14-2026" } }],
        ["a single key that is not a list", { filter: { entityKey: "T-1" } }],
        ["two folders", { filter: { folderId: 1, folderPath: "/P" } }],
        ["a limit above 500", { limit: 501 }],
        ["an empty field list", { fields: [] }],
        [
          "a custom date range with one end",
          { filter: { customFields: { d: { from: "2026-12-01" } } } },
        ],
        [
          "a custom date as ISO text",
          { filter: { customFields: { d: "2026-12-01" } } },
        ],
        [
          "a custom date as QMetry shows it",
          { filter: { customFields: { d: "12-02-2026 00:00:00" } } },
        ],
      ])("rejects %s", (_label, args) => {
        expect(parse(args).success).toBe(false);
      });

      it("tells the caller how to filter a custom date field", () => {
        const { error } = parse({
          filter: { customFields: { d: "2026-12-01" } },
        });
        expect(JSON.stringify(error?.issues)).toContain("yyyy-MM-dd");
      });

      it.each([
        { d: { from: "2026-12-01", to: "2026-12-02" } },
        { list: "Chrome" },
        { list: ["Chrome", "Edge"] },
        { number: 101 },
        { text: '"2026-12-01"' },
      ])("accepts the custom field filter %j", (customFields) => {
        expect(parse({ filter: { customFields } }).success).toBe(true);
      });
    });
  });

  describe("createTestCases", () => {
    const required = { tcFolderID: "102653", name: "Login Test Case" };
    const steps = [{ orderId: 1, description: "Navigate to login page" }];

    it.each([
      ["without steps when skipSteps is true", { skipSteps: true }, undefined],
      ["with the steps provided", { steps }, steps],
    ])("POSTs %s", async (_label, args, sentSteps) => {
      const response = { id: "TC-1", name: "Login Test Case" };
      mockFetchOk(response);

      await expect(
        call(createTestCases, { ...required, ...args }),
      ).resolves.toEqual(response);

      const { url, method, body } = sentRequest();
      expect(url).toBe(`${baseUrl}/rest/testcases`);
      expect(method).toBe("POST");
      expect(body).toMatchObject(required);
      expect(body.steps).toEqual(sentSteps);
    });
  });
});
