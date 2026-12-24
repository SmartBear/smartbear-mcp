import { QMetryToolsHandlers } from "../config/constants";
import {
  executeGateReport,
  exportHtmlReport,
  getGateConfiguration,
} from "./ai-agent";
import { getAutomationStatus, importAutomationResults } from "./automation";
import {
  createIssue,
  fetchIssueDetails,
  fetchIssueExecutions,
  fetchIssues,
  fetchIssuesLinkedToExecution,
  fetchIssuesLinkedToTestCase,
  linkIssuesToTestcaseRun,
  updateIssue,
} from "./issues";
import {
  createCycle,
  createRelease,
  getApiQuotaStatus,
  getBuilds,
  getCustomLists,
  getCycles,
  getExecutionStatuses,
  getPlatforms,
  getProjectInfo,
  getProjects,
  getReleases,
  updateCycle,
  updateRelease,
} from "./project";
import {
  createRequirement,
  fetchRequirementDetails,
  fetchRequirements,
  fetchRequirementsLinkedToTestCase,
  linkReleaseCycleWithRequirement,
  updateRequirement,
} from "./requirement";
import {
  createTestCases,
  fetchTestCaseDetails,
  fetchTestCaseExecutions,
  fetchTestCaseSteps,
  fetchTestCaseStepsWithUdf,
  fetchTestCases,
  fetchTestCasesLinkedToRequirement,
  fetchTestCaseVersionDetails,
  linkReleaseCycleWithTestCase,
  linkRequirementToTestCase,
  linkTestcaseToIssues,
  updateTestCase,
} from "./testcase";
import {
  bulkUpdateExecutionStatus,
  createTestSuites,
  fetchExecutionsByTestSuite,
  fetchLinkedIssuesByTestCaseRun,
  fetchTestCaseRunsByTestSuiteRun,
  fetchTestCasesByTestSuite,
  fetchTestSuiteDetails,
  fetchTestSuites,
  fetchTestSuitesForTestCase,
  linkPlatformsToTestSuite,
  linkTestCasesToTestSuite,
  reqLinkedTestCasesToTestSuite,
  updateTestSuite,
} from "./testsuite";
import {
  bulkUpdateTestRunUdfs,
  fetchCascadeChildValues,
  fetchTestRunUdfMetadata,
  fetchTestRunUdfValues,
  fetchUdfFieldTypes,
  fetchUdfLayout,
  fetchUdfModules,
  type QMetryHandlerContext,
} from "./udf";

/**
 * Mapping of QMetry tool handlers to their implementation functions
 * Used by the client to dynamically call the appropriate handler for each tool
 *
 * Note: Using explicit function type definition for better type safety.
 * All handlers are expected to return Promise<any> and take at least token, baseUrl, project.
 */
type QMetryHandler = (
  token: string,
  baseUrl: string,
  project: string,
  payload?: any,
  context?: QMetryHandlerContext,
) => Promise<any>;

export const QMETRY_HANDLER_MAP: Record<string, QMetryHandler> = {
  [QMetryToolsHandlers.FETCH_PROJECTS]: getProjects,
  [QMetryToolsHandlers.FETCH_PROJECT_INFO]: getProjectInfo,
  [QMetryToolsHandlers.FETCH_EXECUTION_STATUSES]: getExecutionStatuses,
  [QMetryToolsHandlers.FETCH_CUSTOM_LISTS]: getCustomLists,
  [QMetryToolsHandlers.FETCH_RELEASES]: getReleases,
  [QMetryToolsHandlers.FETCH_CYCLES]: getCycles,
  [QMetryToolsHandlers.FETCH_BUILDS]: getBuilds,
  [QMetryToolsHandlers.FETCH_PLATFORMS]: getPlatforms,
  [QMetryToolsHandlers.FETCH_API_QUOTA_STATUS]: getApiQuotaStatus,
  [QMetryToolsHandlers.CREATE_RELEASE]: createRelease,
  [QMetryToolsHandlers.CREATE_CYCLE]: createCycle,
  [QMetryToolsHandlers.UPDATE_CYCLE]: updateCycle,
  [QMetryToolsHandlers.UPDATE_RELEASE]: updateRelease,
  [QMetryToolsHandlers.CREATE_TEST_CASE]: createTestCases,
  [QMetryToolsHandlers.UPDATE_TEST_CASE]: updateTestCase,
  [QMetryToolsHandlers.FETCH_TEST_CASES]: fetchTestCases,
  [QMetryToolsHandlers.FETCH_TEST_CASE_DETAILS]: fetchTestCaseDetails,
  [QMetryToolsHandlers.FETCH_TEST_CASE_VERSION_DETAILS]:
    fetchTestCaseVersionDetails,
  [QMetryToolsHandlers.FETCH_TEST_CASE_STEPS]: fetchTestCaseSteps,
  [QMetryToolsHandlers.FETCH_TEST_CASE_STEPS_WITH_UDF]:
    fetchTestCaseStepsWithUdf,
  [QMetryToolsHandlers.FETCH_TEST_CASE_EXECUTIONS]: fetchTestCaseExecutions,
  [QMetryToolsHandlers.LINK_REQUIREMENT_TO_TESTCASE]: linkRequirementToTestCase,
  [QMetryToolsHandlers.LINK_TESTCASE_TO_ISSUES]: linkTestcaseToIssues,
  [QMetryToolsHandlers.LINK_RELEASE_CYCLE_WITH_TESTCASE]:
    linkReleaseCycleWithTestCase,
  [QMetryToolsHandlers.CREATE_REQUIREMENT]: createRequirement,
  [QMetryToolsHandlers.UPDATE_REQUIREMENT]: updateRequirement,
  [QMetryToolsHandlers.LINK_RELEASE_CYCLE_WITH_REQUIREMENT]:
    linkReleaseCycleWithRequirement,
  [QMetryToolsHandlers.FETCH_REQUIREMENTS]: fetchRequirements,
  [QMetryToolsHandlers.FETCH_REQUIREMENT_DETAILS]: fetchRequirementDetails,
  [QMetryToolsHandlers.FETCH_TESTCASES_LINKED_TO_REQUIREMENT]:
    fetchTestCasesLinkedToRequirement,
  [QMetryToolsHandlers.FETCH_REQUIREMENTS_LINKED_TO_TESTCASE]:
    fetchRequirementsLinkedToTestCase,
  [QMetryToolsHandlers.CREATE_TEST_SUITE]: createTestSuites,
  [QMetryToolsHandlers.UPDATE_TEST_SUITE]: updateTestSuite,
  [QMetryToolsHandlers.FETCH_TEST_SUITES]: fetchTestSuites,
  [QMetryToolsHandlers.FETCH_TEST_SUITE_DETAILS]: fetchTestSuiteDetails,
  [QMetryToolsHandlers.FETCH_TESTSUITES_FOR_TESTCASE]:
    fetchTestSuitesForTestCase,
  [QMetryToolsHandlers.LINK_TESTCASES_TO_TESTSUITE]: linkTestCasesToTestSuite,
  [QMetryToolsHandlers.REQUIREMENTS_LINKED_TESTCASES_TO_TESTSUITE]:
    reqLinkedTestCasesToTestSuite,
  [QMetryToolsHandlers.FETCH_TESTCASES_BY_TESTSUITE]: fetchTestCasesByTestSuite,
  [QMetryToolsHandlers.FETCH_EXECUTIONS_BY_TESTSUITE]:
    fetchExecutionsByTestSuite,
  [QMetryToolsHandlers.BULK_UPDATE_EXECUTION_STATUS]: bulkUpdateExecutionStatus,
  [QMetryToolsHandlers.FETCH_TESTCASE_RUNS_BY_TESTSUITE_RUN]:
    fetchTestCaseRunsByTestSuiteRun,
  [QMetryToolsHandlers.FETCH_LINKED_ISSUES_BY_TESTCASE_RUN]:
    fetchLinkedIssuesByTestCaseRun,
  [QMetryToolsHandlers.FETCH_ISSUES_LINKED_TO_TESTCASE]:
    fetchIssuesLinkedToTestCase,
  [QMetryToolsHandlers.CREATE_ISSUE]: createIssue,
  [QMetryToolsHandlers.UPDATE_ISSUE]: updateIssue,
  [QMetryToolsHandlers.FETCH_ISSUES]: fetchIssues,
  [QMetryToolsHandlers.FETCH_ISSUE_DETAILS]: fetchIssueDetails,
  [QMetryToolsHandlers.LINK_ISSUES_TO_TESTCASE_RUN]: linkIssuesToTestcaseRun,
  [QMetryToolsHandlers.FETCH_ISSUES_LINKED_TO_EXECUTION]:
    fetchIssuesLinkedToExecution,
  [QMetryToolsHandlers.LINK_PLATFORMS_TO_TESTSUITE]: linkPlatformsToTestSuite,
  [QMetryToolsHandlers.IMPORT_AUTOMATION_RESULTS]: importAutomationResults,
  [QMetryToolsHandlers.FETCH_AUTOMATION_STATUS]: getAutomationStatus,
  [QMetryToolsHandlers.FETCH_UDF_FIELD_TYPES]: fetchUdfFieldTypes,
  [QMetryToolsHandlers.FETCH_UDF_MODULES]: fetchUdfModules,
  [QMetryToolsHandlers.BULK_UPDATE_TEST_RUN_UDFS]: bulkUpdateTestRunUdfs,
  [QMetryToolsHandlers.FETCH_TEST_RUN_UDF_METADATA]: fetchTestRunUdfMetadata,
  [QMetryToolsHandlers.FETCH_TEST_RUN_UDF_VALUES]: fetchTestRunUdfValues,
  [QMetryToolsHandlers.FETCH_ISSUE_EXECUTIONS]: fetchIssueExecutions,
  [QMetryToolsHandlers.FETCH_CASCADE_CHILD_VALUES]: fetchCascadeChildValues,
  [QMetryToolsHandlers.FETCH_GATE_CONFIGURATION]: getGateConfiguration,
  [QMetryToolsHandlers.EXECUTE_GATE_REPORT]: executeGateReport,
  [QMetryToolsHandlers.EXPORT_HTML_REPORT]: exportHtmlReport,
  [QMetryToolsHandlers.FETCH_UDF_LAYOUT]: fetchUdfLayout,
};
