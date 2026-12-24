import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ToolError } from "../common/tools";
import { QmetryClient, requiresProjectKey } from "./client";
import { QMetryApiError } from "./client/api/error-handler";
import * as issues from "./client/issues";
import * as project from "./client/project";
import * as requirement from "./client/requirement";
import * as testcase from "./client/testcase";
import * as testsuite from "./client/testsuite";
import * as udf from "./client/udf";

// Domain API clients are mocked: these tests cover what the registered tool
// handlers do around them. The HTTP calls are covered in api/*.test.ts.
vi.mock("./client/project");
vi.mock("./client/testcase");
vi.mock("./client/requirement");
vi.mock("./client/issues");
vi.mock("./client/testsuite");
vi.mock("./client/udf");

const TOKEN = "fake-token";
const BASE_URL = "https://qmetry.example";
const TEST_PROJECT_KEY = "TEST";

type ForwardingCase = [
  title: string,
  apiFn: unknown,
  args: Record<string, unknown>,
];

const releaseCycleMapping = [
  { releaseId: 92340, cycleIds: [131142] },
  { releaseId: 92341, cycleIds: [131143] },
];

// Tools whose handler only forwards the call. Where a tool has two rows, the
// first passes the minimum and the second its optional arguments.
const FORWARDING_CASES: ForwardingCase[] = [
  ["Fetch Execution Statuses", project.getExecutionStatuses, {}],
  ["Fetch Custom Lists", project.getCustomLists, { projectKey: "MAC" }],
  ["Fetch Releases", project.getReleases, {}],
  [
    "Fetch Releases",
    project.getReleases,
    { filter: { name: "Release 2.0" }, sort: { name: "ASC" }, limit: 20 },
  ],
  ["Fetch Cycles", project.getCycles, {}],
  [
    "Fetch Cycles",
    project.getCycles,
    { releaseName: "Release 2.0", filter: { isArchived: true }, limit: 20 },
  ],
  ["Fetch Builds", project.getBuilds, {}],
  [
    "Fetch Builds",
    project.getBuilds,
    { filter: { name: "Build 2.0" }, sort: { name: "ASC" }, limit: 20 },
  ],
  ["Fetch Platforms", project.getPlatforms, {}],
  [
    "Fetch Platforms",
    project.getPlatforms,
    { filter: { isArchived: false }, sort: { name: "ASC" }, limit: 20 },
  ],
  ["Fetch Test Cases", testcase.fetchTestCases, {}],
  ["Fetch Test Cases", testcase.fetchTestCases, { folderPath: "test" }],
  ["Fetch Test Case Details", testcase.fetchTestCaseDetails, { tcID: "TC-1" }],
  [
    "Fetch Test Case Version Details",
    testcase.fetchTestCaseVersionDetails,
    { id: "TC-2", version: 3 },
  ],
  ["Fetch Test Case Steps", testcase.fetchTestCaseSteps, { id: "TC-3" }],
  [
    "Fetch Test Case Executions",
    testcase.fetchTestCaseExecutions,
    { tcid: 1223922 },
  ],
  [
    "Fetch Test Case Executions",
    testcase.fetchTestCaseExecutions,
    {
      tcid: 1223922,
      tcversion: 3,
      filter: '[{"value":["PASS"],"type":"list","field":"executionStatus"}]',
      limit: 5,
      page: 2,
    },
  ],
  [
    "Fetch Test Cases Linked to Requirement",
    testcase.fetchTestCasesLinkedToRequirement,
    { rqID: 2499315 },
  ],
  [
    "Fetch Test Cases Linked to Requirement",
    testcase.fetchTestCasesLinkedToRequirement,
    { rqID: 2499315, getLinked: false },
  ],
  [
    "Link Requirements to Testcase",
    testcase.linkRequirementToTestCase,
    {
      tcID: "VT-TC-26",
      tcVersionId: 5448515,
      rqVersionIds: "5009939,5009937",
    },
  ],
  [
    "Link Test Case to Issues",
    testcase.linkTestcaseToIssues,
    { tcID: "8d7b-TC-63", dfIDs: [2039, 2038, 2037, 1528] },
  ],
  [
    "Link Release Cycle with Test Case",
    testcase.linkReleaseCycleWithTestCase,
    {
      projectKey: "S98e",
      destinationProjectId: 46893,
      releaseCycleMapping,
      testCases: [
        { tcID: 4611391, tcVersionID: 4705299 },
        { tcID: 4611393, tcVersionID: 4705304 },
      ],
    },
  ],
  [
    "Link Release Cycle with Requirement",
    requirement.linkReleaseCycleWithRequirement,
    {
      projectKey: "S98e",
      destinationProjectId: 46893,
      releaseCycleMapping,
      requirements: [
        { rqId: 3976920, rqVersionId: 3987149 },
        { rqId: 3976932, rqVersionId: 3987161 },
      ],
    },
  ],
  ["Fetch Requirements", requirement.fetchRequirements, {}],
  [
    "Fetch Requirement Details",
    requirement.fetchRequirementDetails,
    { id: 12345, version: 1 },
  ],
  [
    "Fetch Requirements Linked to Test Case",
    requirement.fetchRequirementsLinkedToTestCase,
    { tcID: 594294 },
  ],
  [
    "Fetch Requirements Linked to Test Case",
    requirement.fetchRequirementsLinkedToTestCase,
    { tcID: 594294, getLinked: false },
  ],
  ["Fetch Test Suites", testsuite.fetchTestSuites, {}],
  [
    "Fetch Test Suites",
    testsuite.fetchTestSuites,
    { folderPath: "Regression" },
  ],
  [
    // The supplied tsFolderID must skip the folder lookup.
    "Fetch Test Suites for Test Case",
    testsuite.fetchTestSuitesForTestCase,
    {
      tsFolderID: 113557,
      filter: '[{"value":[0],"type":"list","field":"isArchived"}]',
    },
  ],
  [
    "Fetch Test Cases Linked to Test Suite",
    testsuite.fetchTestCasesByTestSuite,
    { tsID: 92091 },
  ],
  [
    "Fetch Test Cases Linked to Test Suite",
    testsuite.fetchTestCasesByTestSuite,
    {
      tsID: 92091,
      filter: '[{"value":[2],"type":"list","field":"testingTypeAlias"}]',
      limit: 25,
      page: 1,
    },
  ],
  [
    "Fetch Executions by Test Suite",
    testsuite.fetchExecutionsByTestSuite,
    { tsID: 194955 },
  ],
  [
    "Fetch Executions by Test Suite",
    testsuite.fetchExecutionsByTestSuite,
    {
      tsID: 194955,
      tsFolderID: 126554,
      gridName: "TESTEXECUTIONLIST",
      filter: '[{"type":"boolean","value":true,"field":"isAutomatedFlag"}]',
      limit: 25,
      page: 1,
    },
  ],
  [
    "Fetch Test Case Runs by Test Suite Run",
    testsuite.fetchTestCaseRunsByTestSuiteRun,
    { tsrunID: 78901, projectKey: "MAC", start: 0, page: 1, limit: 10 },
  ],
  [
    "Fetch Test Case Runs by Test Suite Run",
    testsuite.fetchTestCaseRunsByTestSuiteRun,
    {
      tsrunID: "728995",
      projectKey: "VKT",
      showTcWithDefects: true,
      filter: '[{"type":"string","value":"BLOCKED","field":"executionStatus"}]',
      tcrUdfFilter: '[{"type":"list","value":[5108701],"field":"8260LUP"}]',
      page: 1,
      limit: 20,
    },
  ],
  [
    "Fetch Linked Issues of Test Case Run",
    testsuite.fetchLinkedIssuesByTestCaseRun,
    { entityId: 1121218, projectKey: "MAC", start: 0, page: 1, limit: 10 },
  ],
  [
    "Fetch Linked Issues of Test Case Run",
    testsuite.fetchLinkedIssuesByTestCaseRun,
    {
      entityId: 1121218,
      projectKey: "MAC",
      getLinked: false,
      istcrFlag: true,
      filter: '[{"type":"list","value":[2],"field":"typeAlias"}]',
      limit: 25,
      page: 1,
    },
  ],
  [
    "Bulk Update Test Case Execution Status",
    testsuite.bulkUpdateExecutionStatus,
    {
      entityIDs: "66095069",
      entityType: "TCR",
      qmTsRunId: "2720260",
      runStatusID: 123268,
      udfValuesByRun: { "66095069": { test_env: { value: "QA" } } },
    },
  ],
  [
    "Link Test Cases to Test Suite",
    testsuite.linkTestCasesToTestSuite,
    {
      tsID: 1487397,
      tcvdIDs: [5448504, 5448503, 5448505, 5448506],
      fromReqs: false,
    },
  ],
  [
    "Requirements Linked Test Cases to Test Suite",
    testsuite.reqLinkedTestCasesToTestSuite,
    {
      tsID: 8674,
      tcvdIDs: [5448504, 5448503, 5448505, 5448506],
      fromReqs: true,
    },
  ],
  [
    "Link Platforms to Test Suite",
    testsuite.linkPlatformsToTestSuite,
    { qmTsId: 1511970, qmPlatformId: "63004,63005,63006" },
  ],
  ["Fetch Defects or Issues", issues.fetchIssues, {}],
  [
    "Fetch Defects or Issues",
    issues.fetchIssues,
    { filter: '[{"type":"string","value":"IS-003","field":"entityKeyId"}]' },
  ],
  [
    "Fetch Issues Linked to Test Case",
    issues.fetchIssuesLinkedToTestCase,
    { linkedAsset: { type: "TC", id: 3878816 } },
  ],
  [
    "Fetch Issues Linked to Test Case",
    issues.fetchIssuesLinkedToTestCase,
    {
      linkedAsset: { type: "TC", id: 3878816 },
      filter: '[{"value":[1],"type":"list","field":"issuePriority"}]',
      limit: 20,
      page: 1,
    },
  ],
  [
    "Fetch Issues Linked to Execution",
    issues.fetchIssuesLinkedToExecution,
    { tsRunID: 819218 },
  ],
  [
    "Fetch Issues Linked to Execution",
    issues.fetchIssuesLinkedToExecution,
    { tsRunID: 819218, projectKey: "PT", page: 2, limit: 5 },
  ],
  [
    "Link Issues to Testcase Run",
    issues.linkIssuesToTestcaseRun,
    { issueIds: ["5054834", "5054835"], tcrId: 567890 },
  ],
];

// Tools that need no project: without a projectKey they send "default".
const PROJECT_OPTIONAL_CASES: ForwardingCase[] = [
  ["Fetch QMetry Project Info", project.getProjectInfo, {}],
  ["Fetch API Call Quota", project.getApiQuotaStatus, {}],
  [
    "Fetch QMetry list Projects",
    project.getProjects,
    { params: { showArchive: false } },
  ],
  [
    "Fetch QMetry list Projects",
    project.getProjects,
    {
      params: { showArchive: true },
      filter: '[{"value":"MAC","type":"string","field":"name"}]',
      limit: 10,
      page: 1,
    },
  ],
];

// Create/update tools run preflight lookups first; with no layout to apply,
// what the caller sent must still arrive unchanged.
const CREATE_UPDATE_CASES: ForwardingCase[] = [
  [
    "Create Test Case",
    testcase.createTestCases,
    { tcFolderID: "102653", name: "New Test Case" },
  ],
  [
    "Create Test Case",
    testcase.createTestCases,
    {
      tcFolderID: "102653",
      name: "Test with Steps",
      steps: [
        {
          orderId: 1,
          description: "Step 1",
          inputData: "Input 1",
          expectedOutcome: "Outcome 1",
        },
      ],
      priority: 123,
    },
  ],
  [
    "Update Test Case",
    testcase.updateTestCase,
    {
      tcID: 4519260,
      tcVersionID: 5448492,
      name: "Updated Test Case",
      steps: [{ orderId: 1, description: "Updated Step", tcStepID: 3014032 }],
      isStepUpdated: true,
    },
  ],
  [
    "Create Test Suite",
    testsuite.createTestSuites,
    { parentFolderId: "113557", name: "New Test Suite" },
  ],
  [
    "Create Test Suite",
    testsuite.createTestSuites,
    {
      parentFolderId: "113557",
      name: "login failure",
      description: "Test suite covering login failure scenarios",
      testsuiteOwner: 6963,
      testSuiteState: 1,
      isAutomatedFlag: false,
      associateRelCyc: true,
      releaseCycleMapping: [{ buildID: 18411, releaseId: 10286 }],
      udfFields: {
        "Affected Module": "Authentication",
        "Priority Score": 8,
        Environment: 201,
        Tags: [301, 302],
        Region: { parent: 401, child: 402 },
        "Reviewed By": null,
      },
    },
  ],
  [
    "Update Test Suite",
    testsuite.updateTestSuite,
    {
      id: 1505898,
      entityKey: "TS-003",
      TsFolderID: 1644087,
      name: "Updated Suite Name",
      testSuiteState: 505036,
      testsuiteOwner: 6963,
    },
  ],
  [
    "Create Requirement",
    requirement.createRequirement,
    {
      name: "Requirement with metadata",
      rqFolderId: "633",
      priority: 688864,
      requirementOwner: 8,
      udfFields: { custom_text: "value" },
    },
  ],
  [
    "Update Requirement",
    requirement.updateRequirement,
    {
      rqId: 2073,
      rqVersionId: 2087,
      updateWithVersion: false,
      priority: 688865,
      name: "Updated login requirement",
      description: "Users must be able to log in with SSO.",
      component: [689030],
      requirementOwner: 8,
      requirementState: 688912,
      udfFields: { custom_text: "value" },
      UDF: { custom_text: { fieldID: 2001, value: "value" } },
    },
  ],
  [
    "Create Defect or Issue",
    issues.createIssue,
    {
      summary: "Login button not working",
      issueType: 2231983,
      issuePriority: 2231988,
    },
  ],
  [
    "Create Defect or Issue",
    issues.createIssue,
    {
      summary: "Complete Issue",
      issueType: 2231983,
      issuePriority: 2231988,
      issueOwner: 15112,
      description: "Detailed description",
      affectedRelease: [111840],
      affectedCycles: [112345],
      tcRunID: 567890,
    },
  ],
  [
    "Update Issue",
    issues.updateIssue,
    {
      DefectId: 118150,
      summary: "Updated summary",
      issuePriority: 189340,
      issueType: 189337,
    },
  ],
];

describe("QmetryClient tools", () => {
  const registeredTools = new Map<string, any[]>();

  // Registered once: tool handlers keep no state between calls (see
  // project-context.test.ts).
  beforeAll(async () => {
    const client = new QmetryClient();
    await client.configure({} as any, { api_key: TOKEN, base_url: BASE_URL });
    const register = vi.fn();
    await client.registerTools(register, vi.fn());
    for (const call of register.mock.calls) {
      registeredTools.set(call[0].title, call);
    }
  });

  beforeEach(() => {
    vi.resetAllMocks();
  });

  // Project-scoped tools require an explicit projectKey; these tests use
  // TEST_PROJECT_KEY unless a test passes its own. Exempt tools get nothing.
  const getHandler = (title: string) => {
    const call = registeredTools.get(title);
    if (!call) throw new Error(`Tool not registered: ${title}`);
    const [tool, handler] = call;
    return (args: Record<string, unknown> = {}, ctx?: unknown) =>
      handler(
        !requiresProjectKey(tool.handler) || "projectKey" in args
          ? args
          : { projectKey: TEST_PROJECT_KEY, ...args },
        ctx,
      );
  };

  describe("argument forwarding", () => {
    /**
     * Calls the tool and checks that its API client got exactly the caller's
     * arguments (projectKey only as the project), that nothing else was added,
     * and that the response came back complete.
     */
    const expectForwarded = async (
      [title, apiFn, args]: ForwardingCase,
      defaultProject = TEST_PROJECT_KEY,
    ) => {
      const response = { data: [{ id: 1, entityKey: "MAC-1" }], total: 1 };
      const api = vi.mocked(apiFn as (...a: unknown[]) => Promise<unknown>);
      api.mockResolvedValue(response);
      const { projectKey = defaultProject, ...payload } = structuredClone(args);

      const result = await getHandler(title)(structuredClone(args));

      expect(api).toHaveBeenCalledOnce();
      expect(api.mock.calls[0].slice(0, 4)).toStrictEqual([
        TOKEN,
        BASE_URL,
        projectKey,
        payload,
      ]);
      expect(result.isError).toBeUndefined();
      expect(JSON.parse(result.content[0].text)).toEqual(response);
    };

    it.each(FORWARDING_CASES)("%s: %#", async (...testCase) => {
      await expectForwarded(testCase);
      expect(project.getProjectContext).not.toHaveBeenCalled();
    });

    it.each(
      PROJECT_OPTIONAL_CASES,
    )("%s without a projectKey: %#", async (...testCase) => {
      await expectForwarded(testCase, "default");
    });

    it.each(CREATE_UPDATE_CASES)("%s: %#", async (...testCase) => {
      await expectForwarded(testCase);
    });
  });

  it.each([
    ["Fetch QMetry Project Info", project.getProjectInfo, {}],
    ["Fetch Requirements", requirement.fetchRequirements, {}],
    [
      "Link Test Case to Issues",
      testcase.linkTestcaseToIssues,
      { tcID: "8d7b-TC-99", dfIDs: [111] },
    ],
  ])("%s propagates API client errors to the common tool wrapper", async (title, apiFn, args) => {
    const error = new Error("boom");
    vi.mocked(apiFn as () => Promise<unknown>).mockRejectedValue(error);

    await expect(getHandler(title)(args)).rejects.toBe(error);
  });

  it("Fetch Test Case Runs by Test Suite Run parses udfjson and strips HTML from rich text UDF values", async () => {
    (testsuite.fetchTestCaseRunsByTestSuiteRun as any).mockResolvedValue({
      data: [
        {
          tcRunID: 41572006,
          entityKey: "VKT-TC-19",
          runStatus: "Failed",
          udfjson:
            '{"8260LUP":"l1","NB_Multilppup_TR":["ahd"],"Jal_Largetext":"<b>hello</b><div>world</div>","cascade_vK":{"child":"aa","parent":"abc"}}',
        },
        {
          tcRunID: 41572007,
          entityKey: "VKT-TC-20",
          runStatus: "Passed",
        },
      ],
      total: 2,
    });

    const handler = getHandler("Fetch Test Case Runs by Test Suite Run");
    const result = await handler({
      tsrunID: "728995",
      projectKey: "VKT",
    });

    const parsed = JSON.parse(result.content[0].text);

    // Row with udfjson: udfjson removed, testRunUdfs populated
    expect(parsed.data[0].udfjson).toBeUndefined();
    expect(parsed.data[0].testRunUdfs).toBeDefined();
    expect(parsed.data[0].testRunUdfs["8260LUP"]).toBe("l1");
    expect(parsed.data[0].testRunUdfs.NB_Multilppup_TR).toEqual(["ahd"]);
    expect(parsed.data[0].testRunUdfs.cascade_vK).toEqual({
      child: "aa",
      parent: "abc",
    });
    // HTML stripped from rich text field
    expect(parsed.data[0].testRunUdfs.Jal_Largetext).toBe("hello world");

    // Row without udfjson: no testRunUdfs added, original fields preserved
    expect(parsed.data[1].udfjson).toBeUndefined();
    expect(parsed.data[1].testRunUdfs).toBeUndefined();
    expect(parsed.data[1].entityKey).toBe("VKT-TC-20");
  });

  describe("Create Requirement folder", () => {
    it.each([
      ["is auto-resolved to the root folder when omitted", {}, "633"],
      ["is kept when supplied", { rqFolderId: "999" }, "999"],
    ])("rqFolderId %s", async (_label, args, expected) => {
      (project.getProjectContext as any).mockResolvedValue({
        rootFolders: { RQ: { id: 633 } },
      });
      (requirement.createRequirement as any).mockResolvedValue({ id: 2073 });

      await getHandler("Create Requirement")({ name: "New login", ...args });

      expect(project.getProjectContext).toHaveBeenCalledWith(
        TOKEN,
        BASE_URL,
        TEST_PROJECT_KEY,
      );
      expect(
        (requirement.createRequirement as any).mock.calls[0][3],
      ).toStrictEqual({ name: "New login", rqFolderId: expected });
    });
  });

  it("should apply stepDefaultValues to steps without overriding explicit UDF values", async () => {
    (project.getProjectContext as any).mockResolvedValue({});
    (udf.fetchUdfLayout as any).mockResolvedValue({
      fields: [],
      defaultValues: {},
      stepDefaultValues: { status: 5232630 },
    });
    (testcase.createTestCases as any).mockResolvedValue({
      id: 12347,
      entityKey: "TC-003",
      name: "Steps Default Test",
    });

    const handler = getHandler("Create Test Case");
    await handler({
      tcFolderID: "102653",
      name: "Steps Default Test",
      steps: [
        { orderId: 1, description: "Step with no UDF" },
        {
          orderId: 2,
          description: "Step with explicit UDF",
          UDF: { status: 9999999 },
        },
      ],
    });

    expect(testcase.createTestCases).toHaveBeenCalledWith(
      TOKEN,
      BASE_URL,
      TEST_PROJECT_KEY,
      expect.objectContaining({
        steps: [
          expect.objectContaining({ orderId: 1, UDF: { status: 5232630 } }),
          expect.objectContaining({ orderId: 2, UDF: { status: 9999999 } }),
        ],
      }),
    );
  });

  describe("UDF layout fetched once per create call", () => {
    const layout = {
      systemFields: [],
      fields: [],
      defaultValues: {},
      listOptions: {},
    };

    it.each([
      [
        "Create Defect or Issue",
        () => issues.createIssue,
        { summary: "x", issueType: 1, issuePriority: 2 },
        "IS",
      ],
      [
        "Create Requirement",
        () => requirement.createRequirement,
        { name: "x", rqFolderId: "1" },
        "RQ",
      ],
    ])("%s passes the preflight layout to its handler instead of fetching it again", async (title, createFn, args, entityType) => {
      (project.getProjectContext as any).mockResolvedValue({});
      (udf.fetchUdfLayout as any).mockResolvedValue(layout);
      (createFn() as any).mockResolvedValue({ id: 1 });

      await getHandler(title)(args);

      expect(udf.fetchUdfLayout).toHaveBeenCalledTimes(1);
      expect(udf.fetchUdfLayout).toHaveBeenCalledWith(
        TOKEN,
        BASE_URL,
        TEST_PROJECT_KEY,
        { entityType, pageName: "ADD" },
      );
      expect(createFn()).toHaveBeenCalledWith(
        TOKEN,
        BASE_URL,
        TEST_PROJECT_KEY,
        expect.objectContaining(args),
        // The integration gate's project flags ride along in the same context.
        { udfLayout: layout, projectInfo: {} },
      );
    });

    it("passes no layout when the preflight fetch failed, so the handler fetches its own", async () => {
      (project.getProjectContext as any).mockResolvedValue({});
      (udf.fetchUdfLayout as any).mockRejectedValue(new Error("down"));
      (issues.createIssue as any).mockResolvedValue({ id: 1 });

      await getHandler("Create Defect or Issue")({
        summary: "x",
        issueType: 1,
        issuePriority: 2,
      });

      // Only the integration gate's project info is passed — no layout.
      expect((issues.createIssue as any).mock.calls[0][4]).toEqual({
        projectInfo: {},
      });
    });

    it("does not pass the layout to other handlers that share the date preflight", async () => {
      (project.getProjectContext as any).mockResolvedValue({});
      (udf.fetchUdfLayout as any).mockResolvedValue(layout);
      (issues.updateIssue as any).mockResolvedValue({ id: 1 });

      await getHandler("Update Issue")({ DefectId: 5, summary: "y" });

      // Update Issue gets the gate's project info, but never the layout.
      expect((issues.updateIssue as any).mock.calls[0][4]).toEqual({
        projectInfo: {},
      });
    });
  });

  describe("Create Test Case mandatory step UDF preflight", () => {
    const stepLayout = (stepDefaultValues: Record<string, unknown> = {}) => ({
      systemFields: [],
      fields: [],
      defaultValues: {},
      stepFields: [
        {
          name: "env",
          label: "Environment",
          fieldTypeName: "STRING",
          isMandatory: true,
        },
        {
          name: "note",
          label: "Note",
          fieldTypeName: "STRING",
          isMandatory: false,
        },
      ],
      stepDefaultValues,
    });

    beforeEach(() => {
      (project.getProjectContext as any).mockResolvedValue({});
      (testcase.createTestCases as any).mockResolvedValue({ id: 1 });
    });

    it("stops without creating and lists each step missing a mandatory step UDF", async () => {
      (udf.fetchUdfLayout as any).mockResolvedValue(stepLayout());

      const result = await getHandler("Create Test Case")({
        tcFolderID: "102653",
        name: "Steps",
        steps: [
          { orderId: 1, description: "a", UDF: { env: "QA" } },
          { orderId: 2, description: "b" },
          { orderId: 3, description: "c", UDF: { env: "" } },
        ],
      });

      expect(testcase.createTestCases).not.toHaveBeenCalled();
      const body = JSON.parse(result.content[0].text);
      expect(body.code).toBe("PREFLIGHT.MANDATORY_STEP_UDF_MISSING");
      expect(body.message).toContain("Environment (STRING)");
      expect(body.message).toContain("Ask the user");
      expect(body.missingFields).toEqual([
        { orderId: 2, name: "env", label: "Environment", fieldType: "STRING" },
        { orderId: 3, name: "env", label: "Environment", fieldType: "STRING" },
      ]);
    });

    it("creates the test case when a step default fills the mandatory step UDF", async () => {
      (udf.fetchUdfLayout as any).mockResolvedValue(
        stepLayout({ env: "Staging" }),
      );

      await getHandler("Create Test Case")({
        tcFolderID: "102653",
        name: "Steps",
        steps: [{ orderId: 1, description: "a" }],
      });

      expect(testcase.createTestCases).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.objectContaining({
          steps: [expect.objectContaining({ UDF: { env: "Staging" } })],
        }),
      );
    });

    it("creates the test case when every step has the user's value", async () => {
      (udf.fetchUdfLayout as any).mockResolvedValue(stepLayout());

      await getHandler("Create Test Case")({
        tcFolderID: "102653",
        name: "Steps",
        steps: [{ orderId: 1, description: "a", UDF: { env: "QA" } }],
      });

      expect(testcase.createTestCases).toHaveBeenCalled();
    });

    it("skips the step check when the user asked for no steps", async () => {
      (udf.fetchUdfLayout as any).mockResolvedValue(stepLayout());

      await getHandler("Create Test Case")({
        tcFolderID: "102653",
        name: "No steps",
        skipSteps: true,
      });

      expect(testcase.createTestCases).toHaveBeenCalled();
    });
  });

  describe("Create Test Case / Create Test Suite server preflight", () => {
    const layoutWithDefaults = (stateKey: string) => ({
      systemFields: [
        { name: "priority", fieldTypeName: "LOOKUPLIST" },
        { name: "component", fieldTypeName: "MULTILOOKUPLIST" },
      ],
      fields: [],
      defaultValues: { priority: 5232497, component: 5232632, str1: "Tony" },
      listOptions: {
        [stateKey]: [
          { id: 1, isArchived: true },
          { id: 2, isArchived: false },
        ],
      },
    });

    describe.each([
      [
        "Create Test Case",
        "testCaseState",
        () => testcase.createTestCases,
        { tcFolderID: "102653" },
      ],
      [
        "Create Test Suite",
        "testSuiteState",
        () => testsuite.createTestSuites,
        { parentFolderId: "113557" },
      ],
    ])("%s", (title, stateKey, createFn, folder) => {
      beforeEach(() => {
        (project.getProjectContext as any).mockResolvedValue({});
        (udf.fetchUdfLayout as any).mockResolvedValue(
          layoutWithDefaults(stateKey),
        );
        (createFn() as any).mockResolvedValue({ id: 1 });
      });

      it(`fills layout defaults the caller left out and sets the first non-archived ${stateKey}`, async () => {
        await getHandler(title)({
          ...folder,
          name: "Preflight",
          priority: 9,
          udfFields: {},
        });

        expect(createFn()).toHaveBeenCalledWith(
          TOKEN,
          BASE_URL,
          TEST_PROJECT_KEY,
          expect.objectContaining({
            priority: 9, // caller value wins over the default
            component: [5232632], // system MULTILOOKUPLIST default wrapped
            udfFields: { str1: "Tony" }, // UDF default applied
            [stateKey]: 2, // first non-archived state
          }),
        );
      });

      it(`keeps a caller-supplied ${stateKey}`, async () => {
        await getHandler(title)({
          ...folder,
          name: "Preflight",
          [stateKey]: 7,
        });

        expect(createFn()).toHaveBeenCalledWith(
          expect.anything(),
          expect.anything(),
          expect.anything(),
          expect.objectContaining({ [stateKey]: 7 }),
        );
      });
    });
  });

  describe("Fetch Test Suites for Test Case folder lookup", () => {
    it("should fetch test suites for test case with auto-resolution", async () => {
      (project.getProjectContext as any).mockResolvedValue({
        rootFolders: { TS: { id: 113557 } },
      });
      (testsuite.fetchTestSuitesForTestCase as any).mockResolvedValue({
        data: [
          { id: 101, name: "Available Suite 1" },
          { id: 102, name: "Available Suite 2" },
        ],
      });

      const handler = getHandler("Fetch Test Suites for Test Case");
      const result = await handler({});

      expect(project.getProjectContext).toHaveBeenCalled();
      expect(testsuite.fetchTestSuitesForTestCase).toHaveBeenCalledWith(
        TOKEN,
        BASE_URL,
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tsFolderID: 113557,
        }),
      );

      expect(result.content[0].text).toContain("Available Suite 1");
    });

    it("should add tool context when the folder ID lookup fails with a QMetry API error", async () => {
      (project.getProjectContext as any).mockRejectedValue(
        new QMetryApiError({
          kind: "client",
          url: "https://qmetry.example/rest/api/1/client/data",
          status: 403,
          code: "CO.ACCESS_DENIED",
        }),
      );

      const handler = getHandler("Fetch Test Suites for Test Case");
      const error = await handler({}).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(QMetryApiError);
      expect((error as QMetryApiError).context.tool).toBe(
        "qmetry_fetch_test_suites_for_test_case",
      );
      expect((error as QMetryApiError).context.step).toContain(
        "auto-resolving 'tsFolderID' for Test Suites",
      );
      expect(testsuite.fetchTestSuitesForTestCase).not.toHaveBeenCalled();
    });

    it("should throw a ToolError naming the field when the folder ID lookup fails otherwise", async () => {
      (project.getProjectContext as any).mockRejectedValue(
        new Error("network down"),
      );

      const handler = getHandler("Fetch Test Suites for Test Case");
      const error = await handler({}).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ToolError);
      expect(error).not.toBeInstanceOf(QMetryApiError);
      expect((error as Error).message).toContain(
        "Failed to auto-resolve 'tsFolderID' for Test Suites in project TEST",
      );
      expect((error as Error).message).toContain("network down");
      expect(testsuite.fetchTestSuitesForTestCase).not.toHaveBeenCalled();
    });
  });

  describe("Integration gate (internal issues and requirements only)", () => {
    const jiraIntegrated = { isExtTrackerConfigured: true, extTrackerType: 1 };

    it.each([
      ["Update Issue", { DefectId: 118150, summary: "x" }],
      [
        "Create Defect or Issue",
        { issueType: 1, issuePriority: 2, summary: "Login Issue" },
      ],
    ])("'%s' is refused for an integrated Issue module with one lookup of each kind and no write", async (title, args) => {
      (project.getProjectContext as any).mockResolvedValueOnce({});
      (project.getExternalTrackerInfo as any).mockResolvedValueOnce(
        jiraIntegrated,
      );

      await expect(getHandler(title)(args)).rejects.toThrow(
        "INTEGRATION.MODULE_SYNCED",
      );

      expect(project.getProjectContext).toHaveBeenCalledTimes(1);
      expect(project.getExternalTrackerInfo).toHaveBeenCalledTimes(1);
      expect(udf.fetchUdfLayout).not.toHaveBeenCalled();
      expect(issues.updateIssue).not.toHaveBeenCalled();
      expect(issues.createIssue).not.toHaveBeenCalled();
    });

    it("refuses Update Requirement when the Requirement module is synced", async () => {
      (project.getProjectContext as any).mockResolvedValueOnce({
        isRQConfigured: true,
      });
      (project.getExternalTrackerInfo as any).mockResolvedValueOnce(
        jiraIntegrated,
      );

      await expect(
        getHandler("Update Requirement")({ rqId: 1, rqVersionId: 2 }),
      ).rejects.toThrow("Requirements must be updated in Jira");
      expect(requirement.updateRequirement).not.toHaveBeenCalled();
    });

    it("allows Update Requirement when only issues are integrated, fetching each lookup once and passing the merged flags on", async () => {
      (project.getProjectContext as any).mockResolvedValueOnce({
        isRQConfigured: false,
      });
      (project.getExternalTrackerInfo as any).mockResolvedValueOnce(
        jiraIntegrated,
      );
      (udf.fetchUdfLayout as any).mockResolvedValueOnce({
        fields: [],
        systemFields: [],
      });
      (requirement.updateRequirement as any).mockResolvedValueOnce({ id: 1 });

      await getHandler("Update Requirement")({
        rqId: 1,
        rqVersionId: 2,
        name: "Renamed",
      });

      expect(project.getProjectContext).toHaveBeenCalledTimes(1);
      expect(project.getExternalTrackerInfo).toHaveBeenCalledTimes(1);
      expect(requirement.updateRequirement).toHaveBeenCalledWith(
        TOKEN,
        BASE_URL,
        TEST_PROJECT_KEY,
        expect.objectContaining({ rqId: 1, name: "Renamed" }),
        { projectInfo: { isRQConfigured: false, ...jiraIntegrated } },
      );
    });

    it("leaves the check to the domain client when the early lookup fails", async () => {
      (project.getProjectContext as any).mockRejectedValue(new Error("down"));
      (issues.updateIssue as any).mockResolvedValueOnce({ success: true });

      await getHandler("Update Issue")({ DefectId: 5, summary: "x" });

      expect(issues.updateIssue).toHaveBeenCalledWith(
        TOKEN,
        BASE_URL,
        TEST_PROJECT_KEY,
        expect.objectContaining({ DefectId: 5 }),
        { projectInfo: undefined },
      );
    });
  });
  describe("Update tools: mandatory fields", () => {
    const layout = {
      systemFields: [
        {
          name: "priority",
          label: "Priority",
          fieldTypeName: "LOOKUPLIST",
          isMandatory: true,
        },
      ],
      fields: [
        {
          name: "severity",
          label: "Severity",
          fieldTypeName: "LOOKUPLIST",
          isMandatory: true,
        },
        {
          name: "notes",
          label: "Notes",
          fieldTypeName: "STRING",
          isMandatory: false,
        },
      ],
      defaultValues: { notes: "default note", priority: 10 },
    };

    beforeEach(() => {
      (project.getProjectContext as any).mockResolvedValue({});
    });

    it.each([
      [
        "Update Test Case",
        { tcID: 1, tcVersionID: 2, udfFields: { severity: "" } },
        testcase.updateTestCase,
      ],
      [
        "Update Test Suite",
        {
          id: 1,
          entityKey: "MAC-TS-1",
          TsFolderID: 9,
          UDF: { severity: { fieldID: 3, value: null } },
        },
        testsuite.updateTestSuite,
      ],
      ["Update Issue", { DefectId: 1, priority: null }, issues.updateIssue],
      [
        "Update Requirement",
        { rqId: 1, rqVersionId: 2, udfFields: { severity: [] } },
        requirement.updateRequirement,
      ],
    ])("'%s' refuses to send a mandatory field empty and asks for it", async (title, args, api) => {
      (udf.fetchUdfLayout as any).mockResolvedValueOnce(layout);

      const result = await getHandler(title)(args);

      expect(result.isError).toBe(true);
      const body = JSON.parse(result.content[0].text);
      expect(body.code).toBe("PREFLIGHT.MANDATORY_FIELDS_EMPTY_ON_UPDATE");
      expect(body.message).toContain("mandatory");
      expect(body.message).toContain("cannot be updated without it");
      expect(api).not.toHaveBeenCalled();
    });

    it("sends only the requested fields: no defaults, mandatory fields left out keep their value", async () => {
      (udf.fetchUdfLayout as any).mockResolvedValueOnce(layout);
      (testcase.updateTestCase as any).mockResolvedValueOnce({ id: 1 });

      const result = await getHandler("Update Test Case")({
        tcID: 1,
        tcVersionID: 2,
        name: "Renamed",
      });

      expect(result.isError).toBeUndefined();
      const sent = (testcase.updateTestCase as any).mock.calls[0][3];
      expect(sent).toMatchObject({ tcID: 1, tcVersionID: 2, name: "Renamed" });
      expect(sent).not.toHaveProperty("priority");
      expect(sent).not.toHaveProperty("notes");
      expect(sent.udfFields ?? {}).not.toHaveProperty("notes");
    });

    it("still sends the update when the layout fetch fails", async () => {
      (udf.fetchUdfLayout as any).mockRejectedValueOnce(new Error("down"));
      (testsuite.updateTestSuite as any).mockResolvedValueOnce({ id: 1 });

      await getHandler("Update Test Suite")({
        id: 1,
        entityKey: "MAC-TS-1",
        TsFolderID: 9,
        name: "x",
      });

      expect(testsuite.updateTestSuite).toHaveBeenCalled();
    });
  });
});
