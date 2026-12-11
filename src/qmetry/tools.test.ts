import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToolError } from "../common/tools";
import { QmetryClient, requiresProjectKey } from "./client";
import { QMetryApiError } from "./client/api/error-handler";
import * as issues from "./client/issues";
// Mock API clients
import * as project from "./client/project";
import * as requirement from "./client/requirement";
import * as testcase from "./client/testcase";
import * as testsuite from "./client/testsuite";

import * as udf from "./client/udf";

vi.mock("./client/project");
vi.mock("./client/testcase");
vi.mock("./client/requirement");
vi.mock("./client/issues");
vi.mock("./client/testsuite");
vi.mock("./client/udf");

const TEST_PROJECT_KEY = "TEST";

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

describe("QmetryClient tools", () => {
  let client: QmetryClient;
  let mockRegister: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    client = await createConfiguredClient();
    mockRegister = vi.fn();
    vi.clearAllMocks();
  });

  // Project-scoped tools require an explicit projectKey; these tests use
  // TEST_PROJECT_KEY unless a test passes its own. Exempt tools get nothing.
  const getHandler = (title: string) => {
    client.registerTools(mockRegister, vi.fn());
    const call = mockRegister.mock.calls.find((c) => c[0].title === title);
    if (!call) throw new Error(`Tool not registered: ${title}`);
    const handler = call[1];
    return (args: Record<string, unknown> = {}, ctx?: unknown) =>
      handler(
        !requiresProjectKey(call[0].handler, args) || "projectKey" in args
          ? args
          : { projectKey: TEST_PROJECT_KEY, ...args },
        ctx,
      );
  };

  describe("Fetch QMetry Project Info", () => {
    it("should fetch project info with defaults", async () => {
      (project.getProjectInfo as any).mockResolvedValue({
        id: 1,
        name: "Proj",
      });

      const handler = getHandler("Fetch QMetry Project Info");
      const result = await handler({});

      expect(project.getProjectInfo).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        "default", // from QMETRY_DEFAULTS
        {}, // empty payload object
      );

      expect(result.content[0].text).toContain("Proj");
    });

    it("should propagate API errors to the common tool wrapper", async () => {
      // Mock console.error to suppress expected error logging during test
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      (project.getProjectInfo as any).mockRejectedValue(new Error("boom"));

      const handler = getHandler("Fetch QMetry Project Info");

      // Errors propagate to the common tool wrapper, which returns `isError`
      await expect(handler({})).rejects.toThrow("boom");

      // Restore console.error
      consoleSpy.mockRestore();
    });
  });

  describe.each([
    [
      "Fetch Execution Statuses",
      () => project.getExecutionStatuses,
      [{ id: 1 }],
    ],
    ["Fetch Custom Lists", () => project.getCustomLists, { testCaseState: [] }],
  ] as const)("%s", (title, apiFn, response) => {
    it("forwards the project key with an empty payload and no project-context lookup", async () => {
      (apiFn() as any).mockResolvedValue(response);

      const result = await getHandler(title)({ projectKey: "MAC" });

      expect(apiFn()).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        "MAC",
        {},
      );
      expect(project.getProjectContext).not.toHaveBeenCalled();
      expect(result.content[0].text).toContain(
        Object.keys(Array.isArray(response) ? response[0] : response)[0],
      );
    });

    it("rejects a call without projectKey", async () => {
      const handler = getHandler(title);
      await expect(handler({ projectKey: undefined })).rejects.toThrow(
        "projectKey is required",
      );
      expect(apiFn()).not.toHaveBeenCalled();
    });
  });

  describe("Fetch Test Cases", () => {
    it("should call fetchTestCases without a project info lookup", async () => {
      (testcase.fetchTestCases as any).mockResolvedValue({
        data: [
          { id: 1, name: "Test1" },
          { id: 2, name: "Test2" },
        ],
      });

      const handler = getHandler("Fetch Test Cases");
      const result = await handler({});

      expect(project.getProjectContext).not.toHaveBeenCalled();

      // folderPath defaults to root inside fetchTestCases (covered in api/testcase.test.ts)
      const forwarded = (testcase.fetchTestCases as any).mock.calls[0][3];
      expect(forwarded).not.toHaveProperty("viewId");
      expect(forwarded).not.toHaveProperty("folderPath");

      expect(result.content[0].text).toContain("Test1");
      expect(result.content[0].text).toContain("Test2");
    });

    it("should pass a caller-supplied folderPath through", async () => {
      (testcase.fetchTestCases as any).mockResolvedValue({
        data: [{ id: 4, name: "Test4" }],
      });

      const handler = getHandler("Fetch Test Cases");
      const result = await handler({ folderPath: "test" });

      expect(project.getProjectContext).not.toHaveBeenCalled();
      expect(testcase.fetchTestCases).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({ folderPath: "test" }),
      );

      expect(result.content[0].text).toContain("Test4");
    });
  });

  describe("Fetch Test Case Details", () => {
    it("should pass tcID and pagination correctly", async () => {
      (testcase.fetchTestCaseDetails as any).mockResolvedValue({ id: "TC-1" });

      const handler = getHandler("Fetch Test Case Details");
      const result = await handler({ tcID: "TC-1" });

      expect(testcase.fetchTestCaseDetails).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({ tcID: "TC-1" }),
      );

      expect(result.content[0].text).toContain("TC-1");
    });
  });

  describe("Fetch Test Case Version Details", () => {
    it("should pass id and version", async () => {
      (testcase.fetchTestCaseVersionDetails as any).mockResolvedValue({
        id: "TC-2",
        version: 3,
      });

      const handler = getHandler("Fetch Test Case Version Details");
      const result = await handler({ id: "TC-2", version: 3 });

      expect(testcase.fetchTestCaseVersionDetails).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({ id: "TC-2", version: 3 }),
      );

      expect(result.content[0].text).toContain("version");
    });
  });

  describe("Fetch Test Case Steps", () => {
    it("should fetch steps with defaults", async () => {
      (testcase.fetchTestCaseSteps as any).mockResolvedValue({
        steps: ["step1", "step2"],
      });

      const handler = getHandler("Fetch Test Case Steps");
      const result = await handler({ id: "TC-3" });

      expect(testcase.fetchTestCaseSteps).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({ id: "TC-3" }),
      );

      expect(result.content[0].text).toContain("step1");
    });
  });

  describe("Create Requirement", () => {
    it("should create requirement with required parameters", async () => {
      (project.getProjectContext as any).mockResolvedValue({
        rootFolders: { RQ: { id: 633 } },
      });
      (requirement.createRequirement as any).mockResolvedValue({
        id: 2073,
        entityKey: "MAC-RQ-730",
        name: "New login requirement",
      });

      const handler = getHandler("Create Requirement");
      const result = await handler({ name: "New login requirement" });

      expect(requirement.createRequirement).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          name: "New login requirement",
          rqFolderId: "633",
        }),
        expect.objectContaining({}),
      );

      expect(result.content[0].text).toContain("MAC-RQ-730");
    });

    it("should auto-resolve rqFolderId when omitted", async () => {
      (project.getProjectContext as any).mockResolvedValue({
        rootFolders: { RQ: { id: 633 } },
      });
      (requirement.createRequirement as any).mockResolvedValue({ id: 2073 });

      const handler = getHandler("Create Requirement");
      await handler({ name: "New login requirement" });

      expect(project.getProjectContext).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
      );
      expect(requirement.createRequirement).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({ rqFolderId: "633" }),
        expect.objectContaining({}),
      );
    });

    it("should not overwrite rqFolderId when already supplied", async () => {
      // Even though folderPath auto-resolution still fires a getProjectContext call
      // (it always defaults folderPath to "" for any handler with an auto-resolve
      // entry), the caller-supplied rqFolderId must be preserved, not overwritten.
      (project.getProjectContext as any).mockResolvedValue({
        rootFolders: { RQ: { id: 633 } },
      });
      (requirement.createRequirement as any).mockResolvedValue({ id: 2073 });

      const handler = getHandler("Create Requirement");
      await handler({ name: "New login requirement", rqFolderId: "999" });

      expect(requirement.createRequirement).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({ rqFolderId: "999" }),
        expect.objectContaining({}),
      );
    });

    it("should create requirement with metadata and udfFields", async () => {
      (requirement.createRequirement as any).mockResolvedValue({
        id: 2074,
        entityKey: "MAC-RQ-731",
      });

      const handler = getHandler("Create Requirement");
      const result = await handler({
        name: "Requirement with metadata",
        rqFolderId: "633",
        priority: 688864,
        requirementOwner: 8,
        udfFields: { custom_text: "value" },
      });

      expect(requirement.createRequirement).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          name: "Requirement with metadata",
          priority: 688864,
          requirementOwner: 8,
          udfFields: { custom_text: "value" },
        }),
        expect.objectContaining({}),
      );

      expect(result.content[0].text).toContain("MAC-RQ-731");
    });
  });

  describe("Update Requirement", () => {
    it("should update requirement priority", async () => {
      (requirement.updateRequirement as any).mockResolvedValue({
        id: 2073,
        entityKey: "MAC-RQ-730",
        priority: 688865,
      });

      const handler = getHandler("Update Requirement");
      const result = await handler({
        rqId: 2073,
        rqVersionId: 2087,
        updateWithVersion: false,
        priority: 688865,
      });

      expect(requirement.updateRequirement).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          rqId: 2073,
          rqVersionId: 2087,
          updateWithVersion: false,
          priority: 688865,
        }),
        expect.objectContaining({}),
      );

      expect(result.content[0].text).toContain("688865");
    });

    it("should update requirement name, description, component, owner, and state", async () => {
      (requirement.updateRequirement as any).mockResolvedValue({
        id: 2073,
        entityKey: "MAC-RQ-730",
        name: "Updated login requirement",
      });

      const handler = getHandler("Update Requirement");
      const result = await handler({
        rqId: 2073,
        rqVersionId: 2087,
        name: "Updated login requirement",
        description: "Users must be able to log in with SSO.",
        component: [689030],
        requirementOwner: 8,
        requirementState: 688912,
      });

      expect(requirement.updateRequirement).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          rqId: 2073,
          rqVersionId: 2087,
          name: "Updated login requirement",
          description: "Users must be able to log in with SSO.",
          component: [689030],
          requirementOwner: 8,
          requirementState: 688912,
        }),
        expect.objectContaining({}),
      );

      expect(result.content[0].text).toContain("Updated login requirement");
    });

    it("should update requirement with UDF wrapper and udfFields", async () => {
      (requirement.updateRequirement as any).mockResolvedValue({
        id: 2073,
        entityKey: "MAC-RQ-730",
      });

      const handler = getHandler("Update Requirement");
      const result = await handler({
        rqId: 2073,
        rqVersionId: 2087,
        udfFields: { custom_text: "value" },
        UDF: { custom_text: { fieldID: 2001, value: "value" } },
      });

      expect(requirement.updateRequirement).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          rqId: 2073,
          rqVersionId: 2087,
          udfFields: { custom_text: "value" },
          UDF: { custom_text: { fieldID: 2001, value: "value" } },
        }),
        expect.objectContaining({}),
      );

      expect(result.content[0].text).toContain("MAC-RQ-730");
    });
  });

  describe("Link Release Cycle with Test Case", () => {
    const args = {
      destinationProjectId: 46893,
      releaseCycleMapping: [
        { releaseId: 92340, cycleIds: [131142] },
        { releaseId: 92341, cycleIds: [131143] },
      ],
      testCases: [
        { tcID: 4611391, tcVersionID: 4705299 },
        { tcID: 4611393, tcVersionID: 4705304 },
      ],
    };

    it("should pass the IDs to the client with the default project", async () => {
      (testcase.linkReleaseCycleWithTestCase as any).mockResolvedValue({
        success: true,
        code: "CO.REL_CYCLE_LINK_SUCCESS",
        message: "Release(s) and Cycle(s) associated successfully.",
        data: [{}],
      });

      const handler = getHandler("Link Release Cycle with Test Case");
      const result = await handler(args);

      expect(testcase.linkReleaseCycleWithTestCase).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining(args),
      );
      const passed = (testcase.linkReleaseCycleWithTestCase as any).mock
        .calls[0][3];
      expect(passed).not.toHaveProperty("projectKey");
      expect(passed).not.toHaveProperty("baseUrl");
      expect(result.content[0].text).toContain("CO.REL_CYCLE_LINK_SUCCESS");
    });

    it("should use the provided projectKey and return already-linked pairs", async () => {
      (testcase.linkReleaseCycleWithTestCase as any).mockResolvedValue({
        duplicate_rel_cycle: [
          { release: "Default Release", cycle: "Default Cycle" },
        ],
        success: true,
        code: "TC.REL_CYC_EXIST",
        message: "The selected Release(s)/Cycle(s) is already linked.",
      });

      const handler = getHandler("Link Release Cycle with Test Case");
      const result = await handler({ ...args, projectKey: "S98e" });

      expect(testcase.linkReleaseCycleWithTestCase).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        "S98e",
        expect.objectContaining(args),
      );
      expect(result.content[0].text).toContain("TC.REL_CYC_EXIST");
      expect(result.content[0].text).toContain("duplicate_rel_cycle");
    });
  });

  describe("Link Release Cycle with Requirement", () => {
    const args = {
      destinationProjectId: 46893,
      releaseCycleMapping: [
        { releaseId: 92342, cycleIds: [131144] },
        { releaseId: 92341, cycleIds: [131143] },
      ],
      requirements: [
        { rqId: 3976920, rqVersionId: 3987149 },
        { rqId: 3976932, rqVersionId: 3987161 },
      ],
    };

    it("should pass the IDs to the client with the default project", async () => {
      (requirement.linkReleaseCycleWithRequirement as any).mockResolvedValue({
        success: true,
        code: "CO.REL_CYCLE_LINK_SUCCESS",
        message: "Release(s) and Cycle(s) associated successfully.",
        data: [{}],
      });

      const handler = getHandler("Link Release Cycle with Requirement");
      const result = await handler(args);

      expect(requirement.linkReleaseCycleWithRequirement).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining(args),
      );
      const passed = (requirement.linkReleaseCycleWithRequirement as any).mock
        .calls[0][3];
      expect(passed).not.toHaveProperty("projectKey");
      expect(passed).not.toHaveProperty("baseUrl");
      expect(result.content[0].text).toContain("CO.REL_CYCLE_LINK_SUCCESS");
    });

    it("should use the provided projectKey and return already-linked pairs", async () => {
      (requirement.linkReleaseCycleWithRequirement as any).mockResolvedValue({
        duplicate_rel_cycle: [{ release: "Releases :- A", cycle: "ABC" }],
        success: true,
        code: "RQ.REL_CYC_EXIST",
        message: "The selected Release(s)/Cycle(s) is already linked.",
      });

      const handler = getHandler("Link Release Cycle with Requirement");
      const result = await handler({ ...args, projectKey: "S98e" });

      expect(requirement.linkReleaseCycleWithRequirement).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        "S98e",
        expect.objectContaining(args),
      );
      expect(result.content[0].text).toContain("RQ.REL_CYC_EXIST");
      expect(result.content[0].text).toContain("duplicate_rel_cycle");
    });
  });

  describe("Fetch Requirements", () => {
    it("should call fetchRequirements without a project info lookup", async () => {
      (requirement.fetchRequirements as any).mockResolvedValue({
        data: [
          { id: 1, name: "Requirement1", entityKey: "MAC-RQ-1" },
          { id: 2, name: "Requirement2", entityKey: "MAC-RQ-2" },
        ],
      });

      const handler = getHandler("Fetch Requirements");
      const result = await handler({});

      expect(project.getProjectContext).not.toHaveBeenCalled();

      // folderPath defaults to root inside fetchRequirements (covered in api/requirement.test.ts)
      const forwarded = (requirement.fetchRequirements as any).mock.calls[0][3];
      expect(forwarded).not.toHaveProperty("viewId");
      expect(forwarded).not.toHaveProperty("folderPath");

      expect(result.content[0].text).toContain("Requirement1");
    });

    it("should propagate API errors to the common tool wrapper", async () => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      (requirement.fetchRequirements as any).mockRejectedValue(
        new Error("API failure"),
      );

      const handler = getHandler("Fetch Requirements");

      await expect(handler({})).rejects.toThrow("API failure");

      consoleSpy.mockRestore();
    });
  });

  describe("Fetch Requirement Details", () => {
    it("should fetch requirement details with required parameters", async () => {
      (requirement.fetchRequirementDetails as any).mockResolvedValue({
        id: 12345,
        entityKey: "MAC-RQ-748",
        name: "Test Requirement",
        summary: "This is a test requirement",
        version: 1,
      });

      const handler = getHandler("Fetch Requirement Details");
      const result = await handler({ id: 12345, version: 1 });

      expect(requirement.fetchRequirementDetails).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          id: 12345,
          version: 1,
        }),
      );

      expect(result.content[0].text).toContain("MAC-RQ-748");
      expect(result.content[0].text).toContain("Test Requirement");
    });

    it("should propagate API errors to the common tool wrapper", async () => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      (requirement.fetchRequirementDetails as any).mockRejectedValue(
        new Error("Requirement not found"),
      );

      const handler = getHandler("Fetch Requirement Details");
      await expect(handler({ id: 99999, version: 1 })).rejects.toThrow(
        "Requirement not found",
      );

      consoleSpy.mockRestore();
    });

    it("should use custom project key when provided", async () => {
      (requirement.fetchRequirementDetails as any).mockResolvedValue({
        id: 67890,
        entityKey: "PROJ-RQ-123",
      });

      const handler = getHandler("Fetch Requirement Details");
      const result = await handler({
        id: 67890,
        version: 2,
        projectKey: "PROJ",
      });

      expect(requirement.fetchRequirementDetails).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        "PROJ",
        expect.objectContaining({
          id: 67890,
          version: 2,
        }),
      );

      expect(result.content[0].text).toContain("PROJ-RQ-123");
    });
  });

  describe("Fetch Test Cases Linked to Requirement", () => {
    it("should fetch linked test cases with required rqID", async () => {
      (testcase.fetchTestCasesLinkedToRequirement as any).mockResolvedValue({
        data: [
          {
            entityKey: "MAC-TC-1692",
            summary: "Table Testing functionality",
            testingTypeAlias: "Automated",
            latestExecutionStatus: "Passed",
          },
          {
            entityKey: "MAC-TC-1693",
            summary: "Login validation",
            testingTypeAlias: "Manual",
            latestExecutionStatus: "Not Run",
          },
        ],
        total: 2,
      });

      const handler = getHandler("Fetch Test Cases Linked to Requirement");
      const result = await handler({ rqID: 2499315 });

      expect(testcase.fetchTestCasesLinkedToRequirement).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          rqID: 2499315,
        }),
      );

      expect(result.content[0].text).toContain("MAC-TC-1692");
      expect(result.content[0].text).toContain("Table Testing functionality");
      expect(result.content[0].text).toContain("MAC-TC-1693");
    });

    it("should handle getLinked parameter for gap analysis", async () => {
      (testcase.fetchTestCasesLinkedToRequirement as any).mockResolvedValue({
        data: [
          {
            entityKey: "MAC-TC-9999",
            summary: "Unlinked test case",
            testingTypeAlias: "Manual",
          },
        ],
        total: 1,
      });

      const handler = getHandler("Fetch Test Cases Linked to Requirement");
      const result = await handler({
        rqID: 2499315,
        getLinked: false, // Get NOT linked test cases
      });

      expect(testcase.fetchTestCasesLinkedToRequirement).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          rqID: 2499315,
          getLinked: false,
        }),
      );

      expect(result.content[0].text).toContain("MAC-TC-9999");
      expect(result.content[0].text).toContain("Unlinked test case");
    });

    it("should propagate API errors to the common tool wrapper", async () => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      (testcase.fetchTestCasesLinkedToRequirement as any).mockRejectedValue(
        new Error("Requirement ID not found"),
      );

      const handler = getHandler("Fetch Test Cases Linked to Requirement");
      await expect(handler({ rqID: 99999 })).rejects.toThrow(
        "Requirement ID not found",
      );

      consoleSpy.mockRestore();
    });
  });

  describe("Fetch Test Case Executions", () => {
    it("should fetch test case executions with required tcid parameter", async () => {
      const mockExecutions = {
        data: [
          {
            id: 1,
            executionStatus: "PASS",
            testSuiteName: "Regression Suite",
            platformID: 12345,
            executedBy: "john.doe",
            executedDate: "2024-10-15T10:30:00Z",
            executedVersion: 1,
          },
          {
            id: 2,
            executionStatus: "FAIL",
            testSuiteName: "Smoke Suite",
            platformID: 67890,
            executedBy: "jane.smith",
            executedDate: "2024-10-14T14:20:00Z",
            executedVersion: 2,
          },
        ],
        totalCount: 2,
      };

      (testcase.fetchTestCaseExecutions as any).mockResolvedValue(
        mockExecutions,
      );

      const handler = getHandler("Fetch Test Case Executions");
      const result = await handler({ tcid: 1223922 });

      expect(testcase.fetchTestCaseExecutions).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tcid: 1223922,
        }),
      );

      expect(result.content[0].text).toContain("PASS");
      expect(result.content[0].text).toContain("FAIL");
      expect(result.content[0].text).toContain("Regression Suite");
      expect(result.content[0].text).toContain("john.doe");
    });

    it("should fetch test case executions with filtering and optional parameters", async () => {
      const mockFilteredExecutions = {
        data: [
          {
            id: 3,
            executionStatus: "PASS",
            testSuiteName: "API Test Suite",
            platformID: 11111,
            executedBy: "automation.user",
            executedDate: "2024-10-15T16:45:00Z",
            executedVersion: 3,
          },
        ],
        totalCount: 1,
      };

      (testcase.fetchTestCaseExecutions as any).mockResolvedValue(
        mockFilteredExecutions,
      );

      const handler = getHandler("Fetch Test Case Executions");
      const result = await handler({
        tcid: 1223922,
        tcversion: 3,
        filter:
          '[{"value":["PASS"],"type":"list","field":"executionStatus"},{"value":"API Test Suite","type":"string","field":"testSuiteName"}]',
        limit: 5,
        page: 2,
      });

      expect(testcase.fetchTestCaseExecutions).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tcid: 1223922,
          tcversion: 3,
          filter:
            '[{"value":["PASS"],"type":"list","field":"executionStatus"},{"value":"API Test Suite","type":"string","field":"testSuiteName"}]',
          limit: 5,
          page: 2,
        }),
      );

      expect(result.content[0].text).toContain("API Test Suite");
      expect(result.content[0].text).toContain("automation.user");
      expect(result.content[0].text).toContain("PASS");
    });

    it("should propagate API errors to the common tool wrapper", async () => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      (testcase.fetchTestCaseExecutions as any).mockRejectedValue(
        new Error("Test case ID not found"),
      );

      const handler = getHandler("Fetch Test Case Executions");
      await expect(handler({ tcid: 99999 })).rejects.toThrow(
        "Test case ID not found",
      );

      consoleSpy.mockRestore();
    });
  });

  describe("Fetch Issues Linked to Test Case", () => {
    it("should fetch issues linked to test case with required linkedAsset parameter", async () => {
      const mockIssues = {
        data: [
          {
            id: 1001,
            summary: "Login button not working",
            issueType: "Bug",
            issuePriority: "High",
            issueState: "Open",
            linkageLevel: "Test Case",
            executedVersion: "1",
            owner: "john.doe",
          },
          {
            id: 1002,
            summary: "UI alignment issue",
            issueType: "Enhancement",
            issuePriority: "Medium",
            issueState: "In Progress",
            linkageLevel: "Test Step",
            executedVersion: "2",
            owner: "jane.smith",
          },
        ],
        totalCount: 2,
      };

      (issues.fetchIssuesLinkedToTestCase as any).mockResolvedValue(mockIssues);

      const handler = getHandler("Fetch Issues Linked to Test Case");
      const result = await handler({
        linkedAsset: { type: "TC", id: 3878816 },
      });

      expect(issues.fetchIssuesLinkedToTestCase).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          linkedAsset: { type: "TC", id: 3878816 },
        }),
      );

      expect(result.content[0].text).toContain("Login button not working");
      expect(result.content[0].text).toContain("Bug");
      expect(result.content[0].text).toContain("High");
      expect(result.content[0].text).toContain("Test Case");
      expect(result.content[0].text).toContain("john.doe");
    });

    it("should fetch issues with filtering and optional parameters", async () => {
      const mockFilteredIssues = {
        data: [
          {
            id: 1003,
            summary: "Authentication timeout",
            issueType: "Bug",
            issuePriority: "High",
            issueState: "Open",
            linkageLevel: "Test Case",
            executedVersion: "3",
            owner: "test.user",
          },
        ],
        totalCount: 1,
      };

      (issues.fetchIssuesLinkedToTestCase as any).mockResolvedValue(
        mockFilteredIssues,
      );

      const handler = getHandler("Fetch Issues Linked to Test Case");
      const result = await handler({
        linkedAsset: { type: "TC", id: 3878816 },
        filter:
          '[{"value":"authentication","type":"string","field":"summary"},{"value":[1],"type":"list","field":"issuePriority"}]',
        limit: 20,
        page: 1,
      });

      expect(issues.fetchIssuesLinkedToTestCase).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          linkedAsset: { type: "TC", id: 3878816 },
          filter:
            '[{"value":"authentication","type":"string","field":"summary"},{"value":[1],"type":"list","field":"issuePriority"}]',
          limit: 20,
          page: 1,
        }),
      );

      expect(result.content[0].text).toContain("Authentication timeout");
      expect(result.content[0].text).toContain("High");
      expect(result.content[0].text).toContain("test.user");
    });

    it("should propagate API errors to the common tool wrapper", async () => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      (issues.fetchIssuesLinkedToTestCase as any).mockRejectedValue(
        new Error("Test case not found or no issues linked"),
      );

      const handler = getHandler("Fetch Issues Linked to Test Case");
      await expect(
        handler({ linkedAsset: { type: "TC", id: 99999 } }),
      ).rejects.toThrow("Test case not found or no issues linked");

      consoleSpy.mockRestore();
    });
  });

  describe("Fetch Test Cases Linked to Test Suite", () => {
    it("should fetch test cases linked to test suite with defaults", async () => {
      (testsuite.fetchTestCasesByTestSuite as any).mockResolvedValue({
        data: [
          {
            tcID: 123456,
            entityKey: "MAC-TC-1684",
            name: "User Login Test",
            priorityAlias: "High",
            testCaseStateAlias: "Active",
            testingTypeAlias: "Manual",
            owner: "test.user",
          },
          {
            tcID: 123457,
            entityKey: "MAC-TC-1685",
            name: "Password Reset Test",
            priorityAlias: "Medium",
            testCaseStateAlias: "Active",
            testingTypeAlias: "Automated",
            owner: "test.user",
          },
        ],
        totalCount: 2,
        page: 1,
        limit: 10,
      });

      const handler = getHandler("Fetch Test Cases Linked to Test Suite");
      const result = await handler({ tsID: 92091 });

      expect(testsuite.fetchTestCasesByTestSuite).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tsID: 92091,
        }),
      );

      expect(result.content[0].text).toContain("User Login Test");
      expect(result.content[0].text).toContain("MAC-TC-1684");
      expect(result.content[0].text).toContain("Password Reset Test");
      expect(result.content[0].text).toContain("MAC-TC-1685");
    });

    it("should fetch test cases with custom filters and pagination", async () => {
      (testsuite.fetchTestCasesByTestSuite as any).mockResolvedValue({
        data: [
          {
            tcID: 123456,
            entityKey: "MAC-TC-1684",
            name: "Automated Login Test",
            priorityAlias: "High",
            testCaseStateAlias: "Active",
            testingTypeAlias: "Automated",
            isShared: 0,
            owner: "automation.user",
          },
        ],
        totalCount: 1,
        page: 1,
        limit: 25,
      });

      const handler = getHandler("Fetch Test Cases Linked to Test Suite");
      const result = await handler({
        tsID: 92091,
        filter:
          '[{"value":[2],"type":"list","field":"testingTypeAlias"},{"value":[1],"type":"list","field":"priorityAlias"}]',
        limit: 25,
        page: 1,
      });

      expect(testsuite.fetchTestCasesByTestSuite).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tsID: 92091,
          filter:
            '[{"value":[2],"type":"list","field":"testingTypeAlias"},{"value":[1],"type":"list","field":"priorityAlias"}]',
          limit: 25,
          page: 1,
        }),
      );

      expect(result.content[0].text).toContain("Automated Login Test");
      expect(result.content[0].text).toContain("Automated");
      expect(result.content[0].text).toContain("High");
    });
  });

  describe("Bulk Update Test Case Execution Status", () => {
    it("should forward the status payload without a view lookup or scope id", async () => {
      (testsuite.bulkUpdateExecutionStatus as any).mockResolvedValue({
        success: true,
      });

      const handler = getHandler("Bulk Update Test Case Execution Status");
      await handler({
        entityIDs: "66095069",
        entityType: "TCR",
        qmTsRunId: "2720260",
        runStatusID: 123268,
        udfValuesByRun: { "66095069": { test_env: { value: "QA" } } },
      });

      expect(project.getProjectContext).not.toHaveBeenCalled();
      expect(testsuite.bulkUpdateExecutionStatus).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          entityIDs: "66095069",
          udfValuesByRun: { "66095069": { test_env: { value: "QA" } } },
        }),
      );
      const forwardedArgs = (testsuite.bulkUpdateExecutionStatus as any).mock
        .calls[0][3];
      expect(forwardedArgs).not.toHaveProperty("scopeId");
      expect(forwardedArgs).not.toHaveProperty("viewId");
    });
  });

  describe("Fetch Executions by Test Suite", () => {
    it("should fetch executions by test suite with required tsID", async () => {
      (testsuite.fetchExecutionsByTestSuite as any).mockResolvedValue({
        data: [
          {
            executionID: 789123,
            testCaseName: "User Login Test",
            executionStatus: "PASS",
            executedBy: "test.user",
            executedDate: "2024-01-15T10:30:00Z",
            platformName: "Chrome",
            releaseName: "Release 8.12",
            cycleName: "Cycle 8.12.1",
            isAutomated: false,
          },
          {
            executionID: 789124,
            testCaseName: "Password Reset Test",
            executionStatus: "FAIL",
            executedBy: "automation.user",
            executedDate: "2024-01-15T11:00:00Z",
            platformName: "Firefox",
            releaseName: "Release 8.12",
            cycleName: "Cycle 8.12.1",
            isAutomated: true,
          },
        ],
        totalCount: 2,
        page: 1,
        limit: 10,
      });

      const handler = getHandler("Fetch Executions by Test Suite");
      const result = await handler({ tsID: 194955 });

      expect(testsuite.fetchExecutionsByTestSuite).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tsID: 194955,
        }),
      );

      expect(result.content[0].text).toContain("User Login Test");
      expect(result.content[0].text).toContain("PASS");
      expect(result.content[0].text).toContain("Password Reset Test");
      expect(result.content[0].text).toContain("FAIL");
      expect(result.content[0].text).toContain("Chrome");
      expect(result.content[0].text).toContain("Firefox");
    });

    it("should fetch executions with filters and optional parameters", async () => {
      (testsuite.fetchExecutionsByTestSuite as any).mockResolvedValue({
        data: [
          {
            executionID: 789125,
            testCaseName: "Automated API Test",
            executionStatus: "PASS",
            executedBy: "automation.user",
            executedDate: "2024-01-15T12:00:00Z",
            platformName: "API Platform",
            releaseName: "Release 8.12",
            cycleName: "Cycle 8.12.1",
            isAutomated: true,
            isArchived: false,
          },
        ],
        totalCount: 1,
        page: 1,
        limit: 25,
      });

      const handler = getHandler("Fetch Executions by Test Suite");
      const result = await handler({
        tsID: 194955,
        tsFolderID: 126554,
        gridName: "TESTEXECUTIONLIST",
        filter:
          '[{"type":"boolean","value":true,"field":"isAutomatedFlag"},{"value":[0],"type":"list","field":"isArchived"}]',
        limit: 25,
        page: 1,
      });

      expect(testsuite.fetchExecutionsByTestSuite).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tsID: 194955,
          tsFolderID: 126554,
          gridName: "TESTEXECUTIONLIST",
          filter:
            '[{"type":"boolean","value":true,"field":"isAutomatedFlag"},{"value":[0],"type":"list","field":"isArchived"}]',
          limit: 25,
          page: 1,
        }),
      );

      expect(result.content[0].text).toContain("Automated API Test");
      expect(result.content[0].text).toContain("PASS");
      expect(result.content[0].text).toContain("automation.user");
    });
  });

  describe("Fetch Test Case Runs by Test Suite Run", () => {
    it("should fetch test case runs by test suite run with required parameters", async () => {
      (testsuite.fetchTestCaseRunsByTestSuiteRun as any).mockResolvedValue({
        data: [
          {
            id: 123456,
            entityKey: "MAC-TC-1001",
            name: "Login Authentication Test",
            executionStatus: "PASS",
            executedBy: "test.user",
            executedDate: "2024-01-15T10:30:00Z",
            platform: "Chrome Browser",
            version: 1,
            defectCount: 0,
          },
          {
            id: 123457,
            entityKey: "MAC-TC-1002",
            name: "Password Reset Test",
            executionStatus: "FAIL",
            executedBy: "test.user",
            executedDate: "2024-01-15T10:45:00Z",
            platform: "Chrome Browser",
            version: 1,
            defectCount: 2,
          },
        ],
        pagination: {
          total: 2,
          page: 1,
          limit: 10,
        },
      });

      const handler = getHandler("Fetch Test Case Runs by Test Suite Run");
      const result = await handler({
        tsrunID: 78901,
        projectKey: "MAC",
        start: 0,
        page: 1,
        limit: 10,
      });

      expect(testsuite.fetchTestCaseRunsByTestSuiteRun).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        "MAC",
        expect.objectContaining({
          tsrunID: 78901,
          start: 0,
          page: 1,
          limit: 10,
        }),
      );

      expect(result.content[0].text).toContain("Login Authentication Test");
      expect(result.content[0].text).toContain("PASS");
      expect(result.content[0].text).toContain("Password Reset Test");
      expect(result.content[0].text).toContain("FAIL");
    });

    it("should fetch test case runs with filter and showTcWithDefects", async () => {
      (testsuite.fetchTestCaseRunsByTestSuiteRun as any).mockResolvedValue({
        data: [
          {
            id: 123458,
            entityKey: "MAC-TC-1003",
            name: "Data Validation Test",
            executionStatus: "BLOCKED",
            executedBy: "qa.user",
            executedDate: "2024-01-15T11:00:00Z",
            platform: "Firefox Browser",
            version: 2,
            defectCount: 1,
            defects: [
              {
                id: "BUG-001",
                summary: "Data validation error",
                status: "Open",
              },
            ],
          },
        ],
        pagination: {
          total: 1,
          page: 1,
          limit: 25,
        },
      });

      const handler = getHandler("Fetch Test Case Runs by Test Suite Run");
      const result = await handler({
        tsrunID: 78901,
        projectKey: "MAC",
        showTcWithDefects: true,
        filter:
          '[{"type":"string","value":"BLOCKED","field":"executionStatus"}]',
        limit: 25,
        page: 1,
      });

      expect(testsuite.fetchTestCaseRunsByTestSuiteRun).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        "MAC",
        expect.objectContaining({
          tsrunID: 78901,
          showTcWithDefects: true,
          filter:
            '[{"type":"string","value":"BLOCKED","field":"executionStatus"}]',
          limit: 25,
          page: 1,
        }),
      );

      expect(result.content[0].text).toContain("Data Validation Test");
      expect(result.content[0].text).toContain("BLOCKED");
      expect(result.content[0].text).toContain("BUG-001");
      expect(result.content[0].text).toContain("Data validation error");
    });

    it("should filter test case runs by Test Run UDF using tcrUdfFilter", async () => {
      (testsuite.fetchTestCaseRunsByTestSuiteRun as any).mockResolvedValue({
        data: [
          {
            tcRunID: 41572006,
            entityKey: "VKT-TC-19",
            runStatus: "Failed",
            udfjson: '{"8260LUP":"l1","look_554":"99"}',
          },
        ],
        total: 1,
        tcrUdfFilter: '[{"type":"list","value":[5108701],"field":"8260LUP"}]',
      });

      const handler = getHandler("Fetch Test Case Runs by Test Suite Run");
      const result = await handler({
        tsrunID: "728995",
        projectKey: "VKT",
        tcrUdfFilter: '[{"type":"list","value":[5108701],"field":"8260LUP"}]',
        page: 1,
        limit: 20,
      });

      expect(testsuite.fetchTestCaseRunsByTestSuiteRun).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        "VKT",
        expect.objectContaining({
          tsrunID: "728995",
          tcrUdfFilter: '[{"type":"list","value":[5108701],"field":"8260LUP"}]',
        }),
      );

      expect(result.content[0].text).toContain("VKT-TC-19");
      expect(result.content[0].text).toContain("testRunUdfs");
      expect(result.content[0].text).toContain("8260LUP");
      expect(result.content[0].text).toContain("l1");
    });

    it("should parse udfjson and strip HTML from rich text UDF values in response", async () => {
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
  });

  describe("Fetch Linked Issues of Test Case Run", () => {
    it("should fetch linked issues by test case run with required parameters", async () => {
      (testsuite.fetchLinkedIssuesByTestCaseRun as any).mockResolvedValue({
        data: [
          {
            id: 456789,
            entityKey: "BUG-001",
            name: "Login functionality failure",
            type: "Bug",
            state: "Open",
            priority: "High",
            owner: "dev.user",
            createdDate: "2024-01-15T09:00:00Z",
            updatedDate: "2024-01-15T14:30:00Z",
            linkedTcrCount: 3,
            linkedRqCount: 1,
            attachmentCount: 2,
          },
          {
            id: 456790,
            entityKey: "BUG-002",
            name: "Data validation error",
            type: "Bug",
            state: "In Progress",
            priority: "Medium",
            owner: "qa.user",
            createdDate: "2024-01-15T10:15:00Z",
            updatedDate: "2024-01-15T15:45:00Z",
            linkedTcrCount: 1,
            linkedRqCount: 2,
            attachmentCount: 0,
          },
        ],
        pagination: {
          total: 2,
          page: 1,
          limit: 10,
        },
      });

      const handler = getHandler("Fetch Linked Issues of Test Case Run");
      const result = await handler({
        entityId: 1121218,
        projectKey: "MAC",
        start: 0,
        page: 1,
        limit: 10,
      });

      expect(testsuite.fetchLinkedIssuesByTestCaseRun).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        "MAC",
        expect.objectContaining({
          entityId: 1121218,
          start: 0,
          page: 1,
          limit: 10,
        }),
      );

      expect(result.content[0].text).toContain("Login functionality failure");
      expect(result.content[0].text).toContain("BUG-001");
      expect(result.content[0].text).toContain("Data validation error");
      expect(result.content[0].text).toContain("BUG-002");
    });

    it("should fetch issues with getLinked false and filter", async () => {
      (testsuite.fetchLinkedIssuesByTestCaseRun as any).mockResolvedValue({
        data: [
          {
            id: 456791,
            entityKey: "ENH-001",
            name: "Performance improvement request",
            type: "Enhancement",
            state: "New",
            priority: "Low",
            owner: "product.manager",
            createdDate: "2024-01-10T08:00:00Z",
            updatedDate: "2024-01-12T16:20:00Z",
            linkedTcrCount: 0,
            linkedRqCount: 3,
            attachmentCount: 1,
            environmentText: "Production",
            affectedRelease: "Release 8.12",
          },
        ],
        pagination: {
          total: 1,
          page: 1,
          limit: 25,
        },
      });

      const handler = getHandler("Fetch Linked Issues of Test Case Run");
      const result = await handler({
        entityId: 1121218,
        projectKey: "MAC",
        getLinked: false,
        istcrFlag: true,
        filter:
          '[{"type":"list","value":[2],"field":"typeAlias"},{"type":"string","value":"Performance","field":"name"}]',
        limit: 25,
        page: 1,
      });

      expect(testsuite.fetchLinkedIssuesByTestCaseRun).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        "MAC",
        expect.objectContaining({
          entityId: 1121218,
          getLinked: false,
          istcrFlag: true,
          filter:
            '[{"type":"list","value":[2],"field":"typeAlias"},{"type":"string","value":"Performance","field":"name"}]',
          limit: 25,
          page: 1,
        }),
      );

      expect(result.content[0].text).toContain(
        "Performance improvement request",
      );
      expect(result.content[0].text).toContain("ENH-001");
      expect(result.content[0].text).toContain("Enhancement");
      expect(result.content[0].text).toContain("Production");
    });
  });

  describe("Fetch QMetry list Projects", () => {
    it("should fetch project list with default parameters", async () => {
      (project.getProjects as any).mockResolvedValue({
        data: [
          {
            projectID: 1,
            name: "Project A",
            projectKey: "PA",
            isArchived: false,
          },
          {
            projectID: 2,
            name: "Project B",
            projectKey: "PB",
            isArchived: false,
          },
        ],
        total: 2,
      });

      const handler = getHandler("Fetch QMetry list Projects");
      const result = await handler({ params: { showArchive: false } });

      expect(project.getProjects).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        "default", // exempt tool: no projectKey needed
        expect.objectContaining({
          params: { showArchive: false },
        }),
      );

      expect(result.content[0].text).toContain("Project A");
      expect(result.content[0].text).toContain("Project B");
    });

    it("should fetch project list with filter and pagination", async () => {
      (project.getProjects as any).mockResolvedValue({
        data: [
          {
            projectID: 3,
            name: "MAC Project",
            projectKey: "MAC",
            isArchived: false,
          },
        ],
        total: 1,
      });

      const handler = getHandler("Fetch QMetry list Projects");
      const result = await handler({
        params: { showArchive: true },
        filter: '[{"value":"MAC","type":"string","field":"name"}]',
        limit: 10,
        page: 1,
      });

      expect(project.getProjects).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        "default", // exempt tool: no projectKey needed
        expect.objectContaining({
          params: { showArchive: true },
          filter: '[{"value":"MAC","type":"string","field":"name"}]',
          limit: 10,
          page: 1,
        }),
      );

      expect(result.content[0].text).toContain("MAC Project");
    });
  });

  describe("Fetch Releases and Cycles", () => {
    it("should fetch releases and cycles with default parameters", async () => {
      (project.getReleasesCycles as any).mockResolvedValue({
        projects: [
          {
            releases: [
              { releaseID: 123, name: "Release 1.0", isArchived: false },
              { releaseID: 124, name: "Release 2.0", isArchived: false },
            ],
          },
        ],
      });

      const handler = getHandler("Fetch Releases and Cycles");
      const result = await handler({});

      expect(project.getReleasesCycles).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        {},
      );

      expect(result.content[0].text).toContain("Release 1.0");
      expect(result.content[0].text).toContain("Release 2.0");
    });

    it("should fetch releases including archived with showArchive true", async () => {
      (project.getReleasesCycles as any).mockResolvedValue({
        projects: [
          {
            releases: [
              { releaseID: 125, name: "Archived Release", isArchived: true },
            ],
          },
        ],
      });

      const handler = getHandler("Fetch Releases and Cycles");
      const result = await handler({ showArchive: true });

      expect(project.getReleasesCycles).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({ showArchive: true }),
      );

      expect(result.content[0].text).toContain("Archived Release");
    });

    it("passes allProjects and projectID through and keeps projectKey out of the payload", async () => {
      (project.getReleasesCycles as any).mockResolvedValue({ children: [] });

      const handler = getHandler("Fetch Releases and Cycles");
      await handler({ projectKey: "MAC", projectID: 42, allProjects: true });

      expect(project.getReleasesCycles).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        "MAC",
        { projectID: 42, allProjects: true },
      );
    });
  });

  describe("Fetch Builds", () => {
    it("should fetch builds with default pagination", async () => {
      (project.getBuilds as any).mockResolvedValue({
        data: [
          { buildID: 1, name: "Build 1.0", isArchived: false },
          { buildID: 2, name: "Build 1.1", isArchived: false },
        ],
        total: 2,
      });

      const handler = getHandler("Fetch Builds");
      const result = await handler({});

      expect(project.getBuilds).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({}),
      );

      expect(result.content[0].text).toContain("Build 1.0");
      expect(result.content[0].text).toContain("Build 1.1");
    });

    it("should fetch builds with filter by name", async () => {
      (project.getBuilds as any).mockResolvedValue({
        data: [{ buildID: 3, name: "Build 2.0", isArchived: false }],
        total: 1,
      });

      const handler = getHandler("Fetch Builds");
      const result = await handler({
        filter: '[{"value":"Build 2.0","type":"string","field":"name"}]',
        limit: 20,
      });

      expect(project.getBuilds).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          filter: '[{"value":"Build 2.0","type":"string","field":"name"}]',
          limit: 20,
        }),
      );

      expect(result.content[0].text).toContain("Build 2.0");
    });
  });

  describe("Fetch Platforms", () => {
    it("should fetch platforms with default parameters", async () => {
      (project.getPlatforms as any).mockResolvedValue({
        data: [
          { platformID: 1, name: "Chrome", isPlatformArchived: false },
          { platformID: 2, name: "Firefox", isPlatformArchived: false },
        ],
        total: 2,
      });

      const handler = getHandler("Fetch Platforms");
      const result = await handler({});

      expect(project.getPlatforms).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({}),
      );

      expect(result.content[0].text).toContain("Chrome");
      expect(result.content[0].text).toContain("Firefox");
    });

    it("should fetch platforms with archive filter", async () => {
      (project.getPlatforms as any).mockResolvedValue({
        data: [{ platformID: 3, name: "Safari", isPlatformArchived: false }],
        total: 1,
      });

      const handler = getHandler("Fetch Platforms");
      const result = await handler({
        filter: '[{"value":[0],"type":"list","field":"isArchived"}]',
      });

      expect(project.getPlatforms).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          filter: '[{"value":[0],"type":"list","field":"isArchived"}]',
        }),
      );

      expect(result.content[0].text).toContain("Safari");
    });
  });

  describe("Fetch API Call Quota", () => {
    it("should fetch quota status with default baseUrl and project", async () => {
      (project.getApiQuotaStatus as any).mockResolvedValue({
        limitEnabled: true,
        hourly: { limit: 1000, consumed: 0, remaining: 1000 },
        daily: { limit: 10000, consumed: 128, remaining: 9872 },
      });

      const handler = getHandler("Fetch API Call Quota");
      const result = await handler({});

      expect(project.getApiQuotaStatus).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        "default", // exempt tool: no projectKey needed
        expect.objectContaining({}),
      );

      expect(result.content[0].text).toContain("9872");
    });

    it("should propagate API errors to the common tool wrapper", async () => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      (project.getApiQuotaStatus as any).mockRejectedValue(
        new Error("Invalid API key"),
      );

      const handler = getHandler("Fetch API Call Quota");

      await expect(handler({})).rejects.toThrow("Invalid API key");

      consoleSpy.mockRestore();
    });
  });

  describe("Create Test Case", () => {
    it("should create test case with required parameters", async () => {
      (testcase.createTestCases as any).mockResolvedValue({
        id: 12345,
        entityKey: "TC-001",
        name: "New Test Case",
      });

      const handler = getHandler("Create Test Case");
      const result = await handler({
        tcFolderID: "102653",
        name: "New Test Case",
      });

      expect(testcase.createTestCases).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tcFolderID: "102653",
          name: "New Test Case",
        }),
      );

      expect(result.content[0].text).toContain("TC-001");
      expect(result.content[0].text).toContain("New Test Case");
    });

    it("should create test case with steps and metadata", async () => {
      (testcase.createTestCases as any).mockResolvedValue({
        id: 12346,
        entityKey: "TC-002",
        name: "Test with Steps",
      });

      const handler = getHandler("Create Test Case");
      const result = await handler({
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
      });

      expect(testcase.createTestCases).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tcFolderID: "102653",
          name: "Test with Steps",
          steps: expect.arrayContaining([
            expect.objectContaining({
              orderId: 1,
              description: "Step 1",
            }),
          ]),
          priority: 123,
        }),
      );

      expect(result.content[0].text).toContain("TC-002");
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
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          steps: [
            expect.objectContaining({ orderId: 1, UDF: { status: 5232630 } }),
            expect.objectContaining({ orderId: 2, UDF: { status: 9999999 } }),
          ],
        }),
      );
    });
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
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        { entityType, pageName: "ADD" },
      );
      expect(createFn()).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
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

    it.each([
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
    ])("%s fills layout defaults the caller left out and sets the first non-archived %s", async (title, stateKey, createFn, folder) => {
      (project.getProjectContext as any).mockResolvedValue({});
      (udf.fetchUdfLayout as any).mockResolvedValue(
        layoutWithDefaults(stateKey),
      );
      (createFn() as any).mockResolvedValue({ id: 1 });

      await getHandler(title)({
        ...folder,
        name: "Preflight",
        priority: 9,
        udfFields: {},
      });

      expect(createFn()).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          priority: 9, // caller value wins over the default
          component: [5232632], // system MULTILOOKUPLIST default wrapped
          udfFields: { str1: "Tony" }, // UDF default applied
          [stateKey]: 2, // first non-archived state
        }),
      );
    });

    it.each([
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
    ])("%s keeps a caller-supplied %s", async (title, stateKey, createFn, folder) => {
      (project.getProjectContext as any).mockResolvedValue({});
      (udf.fetchUdfLayout as any).mockResolvedValue(
        layoutWithDefaults(stateKey),
      );
      (createFn() as any).mockResolvedValue({ id: 1 });

      await getHandler(title)({ ...folder, name: "Preflight", [stateKey]: 7 });

      expect(createFn()).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.objectContaining({ [stateKey]: 7 }),
      );
    });
  });

  describe("Update Test Case", () => {
    it("should update test case with basic fields", async () => {
      (testcase.updateTestCase as any).mockResolvedValue({
        id: 4519260,
        entityKey: "TC-003",
        name: "Updated Test Case",
      });

      const handler = getHandler("Update Test Case");
      const result = await handler({
        tcID: 4519260,
        tcVersionID: 5448492,
        name: "Updated Test Case",
      });

      expect(testcase.updateTestCase).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tcID: 4519260,
          tcVersionID: 5448492,
          name: "Updated Test Case",
        }),
      );

      expect(result.content[0].text).toContain("Updated Test Case");
    });

    it("should update test case with steps", async () => {
      (testcase.updateTestCase as any).mockResolvedValue({
        id: 4519260,
        entityKey: "TC-004",
        name: "Test with Updated Steps",
      });

      const handler = getHandler("Update Test Case");
      const result = await handler({
        tcID: 4519260,
        tcVersionID: 5448492,
        steps: [
          {
            orderId: 1,
            description: "Updated Step",
            tcStepID: 3014032,
          },
        ],
        isStepUpdated: true,
      });

      expect(testcase.updateTestCase).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tcID: 4519260,
          tcVersionID: 5448492,
          steps: expect.arrayContaining([
            expect.objectContaining({
              orderId: 1,
              description: "Updated Step",
            }),
          ]),
          isStepUpdated: true,
        }),
      );

      expect(result.content[0].text).toContain("TC-004");
    });
  });

  describe("Create Test Suite", () => {
    it("should create test suite with required parameters", async () => {
      (testsuite.createTestSuites as any).mockResolvedValue({
        id: 1505898,
        entityKey: "TS-001",
        name: "New Test Suite",
      });

      const handler = getHandler("Create Test Suite");
      const result = await handler({
        parentFolderId: "113557",
        name: "New Test Suite",
      });

      expect(testsuite.createTestSuites).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          parentFolderId: "113557",
          name: "New Test Suite",
        }),
      );

      expect(result.content[0].text).toContain("TS-001");
      expect(result.content[0].text).toContain("New Test Suite");
    });

    it("should create test suite with metadata and release mapping", async () => {
      (testsuite.createTestSuites as any).mockResolvedValue({
        id: 1505899,
        entityKey: "TS-002",
        name: "Suite with Metadata",
      });

      const handler = getHandler("Create Test Suite");
      const result = await handler({
        parentFolderId: "113557",
        name: "Suite with Metadata",
        description: "Test suite description",
        testsuiteOwner: 6963,
        associateRelCyc: true,
        releaseCycleMapping: [{ buildID: 18411, releaseId: 10286 }],
      });

      expect(testsuite.createTestSuites).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          parentFolderId: "113557",
          name: "Suite with Metadata",
          testsuiteOwner: 6963,
          associateRelCyc: true,
        }),
      );

      expect(result.content[0].text).toContain("TS-002");
    });

    it("should create test suite with login failure summary, system fields, and UDF data", async () => {
      (testsuite.createTestSuites as any).mockResolvedValue({
        id: 1505900,
        entityKey: "TS-003",
        name: "login failure",
      });

      const handler = getHandler("Create Test Suite");
      const result = await handler({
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
      });

      expect(testsuite.createTestSuites).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          parentFolderId: "113557",
          name: "login failure",
          description: "Test suite covering login failure scenarios",
          testsuiteOwner: 6963,
          testSuiteState: 1,
          isAutomatedFlag: false,
          associateRelCyc: true,
          releaseCycleMapping: [{ buildID: 18411, releaseId: 10286 }],
          udfFields: expect.objectContaining({
            "Affected Module": "Authentication",
            "Priority Score": 8,
            Environment: 201,
            Tags: [301, 302],
            Region: { parent: 401, child: 402 },
            "Reviewed By": null,
          }),
        }),
      );

      expect(result.content[0].text).toContain("TS-003");
      expect(result.content[0].text).toContain("login failure");
    });
  });

  describe("Update Test Suite", () => {
    it("should update test suite name", async () => {
      (testsuite.updateTestSuite as any).mockResolvedValue({
        id: 1505898,
        entityKey: "TS-003",
        name: "Updated Suite Name",
      });

      const handler = getHandler("Update Test Suite");
      const result = await handler({
        id: 1505898,
        entityKey: "TS-003",
        TsFolderID: 1644087,
        name: "Updated Suite Name",
      });

      expect(testsuite.updateTestSuite).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          id: 1505898,
          entityKey: "TS-003",
          TsFolderID: 1644087,
          name: "Updated Suite Name",
        }),
      );

      expect(result.content[0].text).toContain("Updated Suite Name");
    });

    it("should update test suite state and owner", async () => {
      (testsuite.updateTestSuite as any).mockResolvedValue({
        id: 1505898,
        entityKey: "TS-004",
        testSuiteState: 505036,
        testsuiteOwner: 6963,
      });

      const handler = getHandler("Update Test Suite");
      const result = await handler({
        id: 1505898,
        entityKey: "TS-004",
        TsFolderID: 1644087,
        testSuiteState: 505036,
        testsuiteOwner: 6963,
      });

      expect(testsuite.updateTestSuite).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          id: 1505898,
          testSuiteState: 505036,
          testsuiteOwner: 6963,
        }),
      );

      expect(result.content[0].text).toContain("505036");
    });
  });

  describe("Fetch Test Suites", () => {
    it("should fetch test suites without a project info lookup", async () => {
      (testsuite.fetchTestSuites as any).mockResolvedValue({
        data: [
          { id: 1, name: "Suite 1", entityKey: "TS-001" },
          { id: 2, name: "Suite 2", entityKey: "TS-002" },
        ],
      });

      const handler = getHandler("Fetch Test Suites");
      const result = await handler({});

      expect(project.getProjectContext).not.toHaveBeenCalled();
      // folderPath defaults to root inside fetchTestSuites (covered in api/testsuite.test.ts)
      const forwarded = (testsuite.fetchTestSuites as any).mock.calls[0][3];
      expect(forwarded).not.toHaveProperty("viewId");
      expect(forwarded).not.toHaveProperty("folderPath");

      expect(result.content[0].text).toContain("Suite 1");
      expect(result.content[0].text).toContain("Suite 2");
    });

    it("should pass a caller-supplied folderPath through", async () => {
      (testsuite.fetchTestSuites as any).mockResolvedValue({
        data: [{ id: 3, name: "Suite 3", entityKey: "TS-003" }],
      });

      const handler = getHandler("Fetch Test Suites");
      const result = await handler({ folderPath: "Regression" });

      expect(project.getProjectContext).not.toHaveBeenCalled();
      expect(testsuite.fetchTestSuites).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({ folderPath: "Regression" }),
      );

      expect(result.content[0].text).toContain("Suite 3");
    });
  });

  describe("Fetch Test Suites for Test Case", () => {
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
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tsFolderID: 113557,
        }),
      );

      expect(result.content[0].text).toContain("Available Suite 1");
    });

    it("should fetch test suites with filter", async () => {
      (testsuite.fetchTestSuitesForTestCase as any).mockResolvedValue({
        data: [{ id: 103, name: "Filtered Suite" }],
      });

      const handler = getHandler("Fetch Test Suites for Test Case");
      const result = await handler({
        tsFolderID: 113557,
        filter: '[{"value":[0],"type":"list","field":"isArchived"}]',
      });

      expect(testsuite.fetchTestSuitesForTestCase).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tsFolderID: 113557,
          filter: '[{"value":[0],"type":"list","field":"isArchived"}]',
        }),
      );

      expect(result.content[0].text).toContain("Filtered Suite");
    });

    it("should skip the project info lookup when tsFolderID is supplied", async () => {
      (testsuite.fetchTestSuitesForTestCase as any).mockResolvedValue({
        data: [],
      });

      const handler = getHandler("Fetch Test Suites for Test Case");
      await handler({ tsFolderID: 42 });

      expect(project.getProjectContext).not.toHaveBeenCalled();
    });

    it("should add tool context when the folder ID lookup fails with a QMetry API error", async () => {
      (project.getProjectContext as any).mockRejectedValue(
        new QMetryApiError({
          kind: "client",
          url: "https://qmetry.example/rest/admin/v1/applicationContext",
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

  describe("Link Requirements to Testcase", () => {
    it("should link requirements to test case", async () => {
      (testcase.linkRequirementToTestCase as any).mockResolvedValue({
        success: true,
        message: "Requirements linked successfully",
      });

      const handler = getHandler("Link Requirements to Testcase");
      const result = await handler({
        tcID: "VT-TC-26",
        tcVersionId: 5448515,
        rqVersionIds: "5009939,5009937",
      });

      expect(testcase.linkRequirementToTestCase).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tcID: "VT-TC-26",
          tcVersionId: 5448515,
          rqVersionIds: "5009939,5009937",
        }),
      );

      expect(result.content[0].text).toContain("linked");
    });

    it("should propagate API errors to the common tool wrapper", async () => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      (testcase.linkRequirementToTestCase as any).mockRejectedValue(
        new Error("Test case not found"),
      );

      const handler = getHandler("Link Requirements to Testcase");
      await expect(
        handler({ tcID: "VT-TC-99", tcVersionId: 999, rqVersionIds: "111" }),
      ).rejects.toThrow("Test case not found");

      consoleSpy.mockRestore();
    });
  });

  describe("Fetch Requirements Linked to Test Case", () => {
    it("should fetch requirements linked to test case", async () => {
      (requirement.fetchRequirementsLinkedToTestCase as any).mockResolvedValue({
        data: [
          { entityKey: "RQ-001", name: "Requirement 1" },
          { entityKey: "RQ-002", name: "Requirement 2" },
        ],
      });

      const handler = getHandler("Fetch Requirements Linked to Test Case");
      const result = await handler({ tcID: 594294 });

      expect(
        requirement.fetchRequirementsLinkedToTestCase,
      ).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tcID: 594294,
        }),
      );

      expect(result.content[0].text).toContain("RQ-001");
      expect(result.content[0].text).toContain("Requirement 1");
    });

    it("should fetch unlinked requirements with getLinked false", async () => {
      (requirement.fetchRequirementsLinkedToTestCase as any).mockResolvedValue({
        data: [{ entityKey: "RQ-003", name: "Unlinked Requirement" }],
      });

      const handler = getHandler("Fetch Requirements Linked to Test Case");
      const result = await handler({ tcID: 594294, getLinked: false });

      expect(
        requirement.fetchRequirementsLinkedToTestCase,
      ).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tcID: 594294,
          getLinked: false,
        }),
      );

      expect(result.content[0].text).toContain("RQ-003");
    });
  });

  describe("Link Test Cases to Test Suite", () => {
    it("should link test cases to test suite", async () => {
      (testsuite.linkTestCasesToTestSuite as any).mockResolvedValue({
        success: true,
        message: "Test cases linked successfully",
      });

      const handler = getHandler("Link Test Cases to Test Suite");
      const result = await handler({
        tsID: 1487397,
        tcvdIDs: [5448504, 5448503],
        fromReqs: false,
      });

      expect(testsuite.linkTestCasesToTestSuite).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tsID: 1487397,
          tcvdIDs: [5448504, 5448503],
          fromReqs: false,
        }),
      );

      expect(result.content[0].text).toContain("linked");
    });

    it("should handle linking multiple test cases", async () => {
      (testsuite.linkTestCasesToTestSuite as any).mockResolvedValue({
        success: true,
        linkedCount: 4,
      });

      const handler = getHandler("Link Test Cases to Test Suite");
      const result = await handler({
        tsID: 1487397,
        tcvdIDs: [5448504, 5448503, 5448505, 5448506],
        fromReqs: false,
      });

      expect(testsuite.linkTestCasesToTestSuite).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tsID: 1487397,
          tcvdIDs: expect.arrayContaining([5448504, 5448503, 5448505, 5448506]),
        }),
      );

      expect(result.content[0].text).toContain("4");
    });
  });

  describe("Requirements Linked Test Cases to Test Suite", () => {
    it("should link requirement-linked test cases to test suite", async () => {
      (testsuite.reqLinkedTestCasesToTestSuite as any).mockResolvedValue({
        success: true,
        message: "Requirement-linked test cases linked successfully",
      });

      const handler = getHandler(
        "Requirements Linked Test Cases to Test Suite",
      );
      const result = await handler({
        tsID: 1487397,
        tcvdIDs: [5448504, 5448503],
        fromReqs: true,
      });

      expect(testsuite.reqLinkedTestCasesToTestSuite).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tsID: 1487397,
          tcvdIDs: [5448504, 5448503],
          fromReqs: true,
        }),
      );

      expect(result.content[0].text).toContain("linked");
    });

    it("should link multiple requirement-linked test cases", async () => {
      (testsuite.reqLinkedTestCasesToTestSuite as any).mockResolvedValue({
        success: true,
        linkedCount: 4,
      });

      const handler = getHandler(
        "Requirements Linked Test Cases to Test Suite",
      );
      const result = await handler({
        tsID: 8674,
        tcvdIDs: [5448504, 5448503, 5448505, 5448506],
        fromReqs: true,
      });

      expect(testsuite.reqLinkedTestCasesToTestSuite).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tsID: 8674,
          fromReqs: true,
        }),
      );

      expect(result.content[0].text).toContain("4");
    });
  });

  describe("Create Defect or Issue", () => {
    it("should create issue with required parameters", async () => {
      (issues.createIssue as any).mockResolvedValue({
        id: 5057882,
        entityKey: "IS-001",
        summary: "Login button not working",
      });

      const handler = getHandler("Create Defect or Issue");
      const result = await handler({
        summary: "Login button not working",
        issueType: 2231983,
        issuePriority: 2231988,
      });

      expect(issues.createIssue).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          summary: "Login button not working",
          issueType: 2231983,
          issuePriority: 2231988,
        }),
        expect.objectContaining({}),
      );

      expect(result.content[0].text).toContain("IS-001");
      expect(result.content[0].text).toContain("Login button not working");
    });

    it("should create issue with all optional parameters", async () => {
      (issues.createIssue as any).mockResolvedValue({
        id: 5057883,
        entityKey: "IS-002",
        summary: "Complete Issue",
      });

      const handler = getHandler("Create Defect or Issue");
      const result = await handler({
        summary: "Complete Issue",
        issueType: 2231983,
        issuePriority: 2231988,
        issueOwner: 15112,
        description: "Detailed description",
        affectedRelease: [111840],
        affectedCycles: [112345],
        tcRunID: 567890,
      });

      expect(issues.createIssue).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          summary: "Complete Issue",
          issueOwner: 15112,
          affectedRelease: [111840],
          tcRunID: 567890,
        }),
        expect.objectContaining({}),
      );

      expect(result.content[0].text).toContain("IS-002");
    });
  });

  describe("Update Issue", () => {
    it("should update issue summary", async () => {
      (issues.updateIssue as any).mockResolvedValue({
        id: 118150,
        summary: "Updated summary",
      });

      const handler = getHandler("Update Issue");
      const result = await handler({
        DefectId: 118150,
        summary: "Updated summary",
      });

      expect(issues.updateIssue).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          DefectId: 118150,
          summary: "Updated summary",
        }),
        expect.objectContaining({}),
      );

      expect(result.content[0].text).toContain("Updated summary");
    });

    it("should update issue priority and type", async () => {
      (issues.updateIssue as any).mockResolvedValue({
        id: 118150,
        issuePriority: 189340,
        issueType: 189337,
      });

      const handler = getHandler("Update Issue");
      const result = await handler({
        DefectId: 118150,
        issuePriority: 189340,
        issueType: 189337,
      });

      expect(issues.updateIssue).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          DefectId: 118150,
          issuePriority: 189340,
          issueType: 189337,
        }),
        expect.objectContaining({}),
      );

      expect(result.content[0].text).toContain("189340");
    });
  });

  describe("Fetch Defects or Issues", () => {
    it("should fetch issues without a project info lookup or viewId", async () => {
      (issues.fetchIssues as any).mockResolvedValue({
        data: [
          { id: 1, entityKey: "IS-001", name: "Issue 1" },
          { id: 2, entityKey: "IS-002", name: "Issue 2" },
        ],
      });

      const handler = getHandler("Fetch Defects or Issues");
      const result = await handler({});

      expect(project.getProjectContext).not.toHaveBeenCalled();
      expect(issues.fetchIssues).toHaveBeenCalledTimes(1);
      expect((issues.fetchIssues as any).mock.calls[0][3]).not.toHaveProperty(
        "viewId",
      );

      expect(result.content[0].text).toContain("IS-001");
      expect(result.content[0].text).toContain("IS-002");
    });

    it("should fetch issues with filter", async () => {
      (issues.fetchIssues as any).mockResolvedValue({
        data: [{ id: 3, entityKey: "IS-003", name: "Filtered Issue" }],
      });

      const handler = getHandler("Fetch Defects or Issues");
      const result = await handler({
        filter: '[{"type":"string","value":"IS-003","field":"entityKeyId"}]',
      });

      expect(issues.fetchIssues).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          filter: '[{"type":"string","value":"IS-003","field":"entityKeyId"}]',
        }),
      );

      expect(result.content[0].text).toContain("IS-003");
    });
  });

  describe("Link Issues to Testcase Run", () => {
    it("should link single issue to testcase run", async () => {
      (issues.linkIssuesToTestcaseRun as any).mockResolvedValue({
        success: true,
        message: "Issue linked successfully",
      });

      const handler = getHandler("Link Issues to Testcase Run");
      const result = await handler({
        issueIds: ["5054834"],
        tcrId: 567890,
      });

      expect(issues.linkIssuesToTestcaseRun).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          issueIds: ["5054834"],
          tcrId: 567890,
        }),
      );

      expect(result.content[0].text).toContain("linked");
    });

    it("should link multiple issues to testcase run", async () => {
      (issues.linkIssuesToTestcaseRun as any).mockResolvedValue({
        success: true,
        linkedCount: 2,
      });

      const handler = getHandler("Link Issues to Testcase Run");
      const result = await handler({
        issueIds: ["5054834", "5054835"],
        tcrId: 567890,
      });

      expect(issues.linkIssuesToTestcaseRun).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          issueIds: ["5054834", "5054835"],
          tcrId: 567890,
        }),
      );

      expect(result.content[0].text).toContain("2");
    });
  });

  describe("Fetch Issues Linked to Execution", () => {
    it("should pass tsRunID and pagination to the client with default project", async () => {
      (issues.fetchIssuesLinkedToExecution as any).mockResolvedValue({
        header: {
          testSuiteKey: "PT-TS-1",
          testSuiteSummary: "All Test Cases Suite",
          release: "Default Release",
          cycle: "Default Cycle",
          platform: "No Platform",
        },
        total: 1,
        data: [{ dfId: 9719420, entityKey: "PT-IS-1", summary: "Bug" }],
      });

      const handler = getHandler("Fetch Issues Linked to Execution");
      const result = await handler({ tsRunID: 819218 });

      expect(issues.fetchIssuesLinkedToExecution).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({ tsRunID: 819218 }),
      );
      const passed = (issues.fetchIssuesLinkedToExecution as any).mock
        .calls[0][3];
      expect(passed).not.toHaveProperty("projectKey");
      expect(passed).not.toHaveProperty("baseUrl");
      expect(result.content[0].text).toContain("PT-TS-1");
      expect(result.content[0].text).toContain("PT-IS-1");
    });

    it("should use the provided projectKey", async () => {
      (issues.fetchIssuesLinkedToExecution as any).mockResolvedValue({
        total: 0,
        data: [],
      });

      const handler = getHandler("Fetch Issues Linked to Execution");
      await handler({ tsRunID: 819218, projectKey: "PT", page: 2, limit: 5 });

      expect(issues.fetchIssuesLinkedToExecution).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        "PT",
        expect.objectContaining({ tsRunID: 819218, page: 2, limit: 5 }),
      );
    });
  });

  describe("Link Platforms to Test Suite", () => {
    it("should link single platform to test suite", async () => {
      (testsuite.linkPlatformsToTestSuite as any).mockResolvedValue({
        success: true,
        message: "Platform linked successfully",
      });

      const handler = getHandler("Link Platforms to Test Suite");
      const result = await handler({
        qmTsId: 1511970,
        qmPlatformId: "63004",
      });

      expect(testsuite.linkPlatformsToTestSuite).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          qmTsId: 1511970,
          qmPlatformId: "63004",
        }),
      );

      expect(result.content[0].text).toContain("linked");
    });

    it("should link multiple platforms to test suite", async () => {
      (testsuite.linkPlatformsToTestSuite as any).mockResolvedValue({
        success: true,
        linkedCount: 3,
      });

      const handler = getHandler("Link Platforms to Test Suite");
      const result = await handler({
        qmTsId: 1511970,
        qmPlatformId: "63004,63005,63006",
      });

      expect(testsuite.linkPlatformsToTestSuite).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          qmTsId: 1511970,
          qmPlatformId: "63004,63005,63006",
        }),
      );

      expect(result.content[0].text).toContain("linked");
    });
  });

  describe("Link Test Case to Issues", () => {
    it("should link issues to test case", async () => {
      (testcase.linkTestcaseToIssues as any).mockResolvedValue({
        success: true,
        message: "Issues linked successfully",
      });

      const handler = getHandler("Link Test Case to Issues");
      const result = await handler({
        tcID: "8d7b-TC-63",
        dfIDs: [2039, 2038, 2037, 1528],
      });

      expect(testcase.linkTestcaseToIssues).toHaveBeenCalledWith(
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({
          tcID: "8d7b-TC-63",
          dfIDs: [2039, 2038, 2037, 1528],
        }),
      );

      expect(result.content[0].text).toContain("linked");
    });

    it("should propagate API errors to the common tool wrapper", async () => {
      const consoleSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      (testcase.linkTestcaseToIssues as any).mockRejectedValue(
        new Error("Test case not found"),
      );

      const handler = getHandler("Link Test Case to Issues");
      await expect(
        handler({ tcID: "8d7b-TC-99", dfIDs: [111] }),
      ).rejects.toThrow("Test case not found");

      consoleSpy.mockRestore();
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
        "fake-token",
        "https://qmetry.example",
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
        "fake-token",
        "https://qmetry.example",
        TEST_PROJECT_KEY,
        expect.objectContaining({ DefectId: 5 }),
        { projectInfo: undefined },
      );
      (project.getProjectContext as any).mockReset();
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
