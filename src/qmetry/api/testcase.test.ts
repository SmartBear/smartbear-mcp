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
import { DEFAULT_FETCH_TESTCASES_PAYLOAD } from "../types/testcase.js";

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
    ["fetchTestCases", "folderPath", { folderPath: 5 }, fetchTestCases],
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
    ["fetchTestCases", fetchTestCases, { folderPath: "/" }, 400],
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
    it("POSTs the payload unchanged", async () => {
      const payload = { ...DEFAULT_FETCH_TESTCASES_PAYLOAD, folderPath: "/" };
      const response = { data: [{ id: 1, name: "Test1" }] };
      mockFetchOk(response);

      await expect(call(fetchTestCases, payload)).resolves.toEqual(response);

      const { url, method, headers, body } = sentRequest();
      expect(url).toBe(`${baseUrl}/rest/testcases/list/viewColumns`);
      expect(method).toBe("POST");
      expect(headers).toMatchObject({
        ...jsonHeaders,
        "User-Agent": expect.stringContaining("SmartBear MCP Server"),
      });
      expect(body).toEqual(payload);
    });

    it("defaults folderPath to root and sends no viewId", async () => {
      mockFetchOk({ data: [] });

      await call(fetchTestCases, {});

      expect(sentRequest().body.folderPath).toBe("");
      expect(sentRequest().body).not.toHaveProperty("viewId");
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
