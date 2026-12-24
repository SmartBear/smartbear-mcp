export const QMETRY_DEFAULTS = {
  BASE_URL: process.env.QMETRY_BASE_URL || "https://testmanagement.qmetry.com",
  PROJECT_KEY: "default",
};

export const UDF_MODULES = [
  { id: 1, name: "Requirement" },
  { id: 3, name: "Test Case" },
  { id: 5, name: "Test Step" },
  { id: 6, name: "Test Suite" },
  { id: 11, name: "Issue" },
  { id: 32, name: "Test Run" },
] as const;

export const UDF_FIELD_TYPES = [
  {
    Id: 6,
    Fieldtype: "STRING",
    Description: "Any text string can be entered in this field in plain text.",
    Preview: "ad-string-ico",
  },
  {
    Id: 2,
    Fieldtype: "LARGETEXT",
    Description: "A large plain text field.",
    Preview: "ad-large-text-ico",
  },
  {
    Id: 3,
    Fieldtype: "LOOKUPLIST",
    Description:
      "An input which can be associated to any custom list define within the current project. Only one item can be selected at a time from this list.",
    Preview: "ad-lookup-list-ico",
  },
  {
    Id: 4,
    Fieldtype: "MULTILOOKUPLIST",
    Description:
      "An input which can be associated to any custom list define within the current project. Multiple is can be selected at a time.",
    Preview: "ad-multi-select-lookup-list-ico",
  },
  {
    Id: 5,
    Fieldtype: "NUMBER",
    Description: "Any number can be entered into this field.",
    Preview: "ad-number-ico",
  },
  {
    Id: 1,
    Fieldtype: "DATETIMEPICKER",
    Description:
      "This will open a calendar control which will allow the user to select a date.",
    Preview: "ad-date-picker-ico",
  },
  {
    Id: 7,
    Fieldtype: "CASCADINGLIST",
    Description:
      "A single-level cascading select list where child values depend on the parent selection.",
    Preview: "ad-cascading-list-ico",
  },
] as const;

/**
 * QMetry's date formats. A user's `dateTimeFormatID` (from applicationContext
 * `userInfo`) selects one; `unique_value` is the pattern QMetry expects for
 * date values in API payloads.
 */
export const QMETRY_DATE_TIME_FORMATS = [
  { id: 1, name: "MM-DD-YYYY", unique_value: "MM-dd-yyyy" },
  { id: 2, name: "DD-MM-YYYY", unique_value: "dd-MM-yyyy" },
  { id: 3, name: "YYYY-MM-DD", unique_value: "yyyy-MM-dd" },
  { id: 4, name: "DD-MMM-YYYY", unique_value: "dd-MMM-yyyy" },
] as const;

export const QMetryToolsHandlers = {
  FETCH_PROJECTS: "getProjects",
  FETCH_PROJECT_INFO: "getProjectInfo",
  FETCH_EXECUTION_STATUSES: "getExecutionStatuses",
  FETCH_CUSTOM_LISTS: "getCustomLists",
  FETCH_RELEASES: "getReleases",
  FETCH_CYCLES: "getCycles",
  FETCH_BUILDS: "getBuilds",
  FETCH_PLATFORMS: "getPlatforms",
  FETCH_API_QUOTA_STATUS: "getApiQuotaStatus",
  CREATE_TEST_CASE: "createTestCases",
  UPDATE_TEST_CASE: "updateTestCase",
  FETCH_TEST_CASES: "getTestCases",
  FETCH_TEST_CASE_DETAILS: "getTestCaseDetails",
  FETCH_TEST_CASE_VERSION_DETAILS: "getTestCaseVersionDetails",
  FETCH_TEST_CASE_STEPS: "getTestCaseSteps",
  FETCH_TEST_CASE_STEPS_WITH_UDF: "getTestCaseStepsWithUdf",
  FETCH_TEST_CASE_EXECUTIONS: "getTestCaseExecutions",
  LINK_REQUIREMENT_TO_TESTCASE: "linkRequirementToTestCase",
  LINK_TESTCASE_TO_ISSUES: "linkTestcaseToIssues",
  LINK_RELEASE_CYCLE_WITH_TESTCASE: "linkReleaseCycleWithTestCase",
  CREATE_REQUIREMENT: "createRequirement",
  UPDATE_REQUIREMENT: "updateRequirement",
  LINK_RELEASE_CYCLE_WITH_REQUIREMENT: "linkReleaseCycleWithRequirement",
  FETCH_REQUIREMENTS: "getRequirements",
  FETCH_REQUIREMENT_DETAILS: "getRequirementDetails",
  FETCH_TESTCASES_LINKED_TO_REQUIREMENT: "getTestCasesLinkedToRequirement",
  FETCH_REQUIREMENTS_LINKED_TO_TESTCASE: "getRequirementsLinkedToTestCase",
  CREATE_TEST_SUITE: "createTestSuite",
  UPDATE_TEST_SUITE: "updateTestSuite",
  FETCH_TEST_SUITES: "getTestSuites",
  FETCH_TESTSUITES_FOR_TESTCASE: "getTestSuitesForTestCase",
  FETCH_TESTCASES_BY_TESTSUITE: "getTestCasesByTestSuite",
  FETCH_EXECUTIONS_BY_TESTSUITE: "getExecutionsByTestSuite",
  BULK_UPDATE_EXECUTION_STATUS: "bulkUpdateExecutionStatus",
  FETCH_TESTCASE_RUNS_BY_TESTSUITE_RUN: "getTestCaseRunsByTestSuiteRun",
  FETCH_LINKED_ISSUES_BY_TESTCASE_RUN: "getLinkedIssuesByTestCaseRun",
  FETCH_ISSUES_LINKED_TO_TESTCASE: "getIssuesLinkedToTestCase",
  LINK_TESTCASES_TO_TESTSUITE: "linkTestCasesToTestSuite",
  REQUIREMENTS_LINKED_TESTCASES_TO_TESTSUITE: "reqLinkedTestCasesToTestSuite",
  CREATE_ISSUE: "createIssue",
  UPDATE_ISSUE: "updateIssue",
  FETCH_ISSUES: "getIssues",
  LINK_ISSUES_TO_TESTCASE_RUN: "linkIssuesToTestcaseRun",
  FETCH_ISSUES_LINKED_TO_EXECUTION: "getIssuesLinkedToExecution",
  LINK_PLATFORMS_TO_TESTSUITE: "linkPlatformsToTestSuite",
  IMPORT_AUTOMATION_RESULTS: "importAutomationResults",
  FETCH_AUTOMATION_STATUS: "fetchAutomationStatus",
  CREATE_RELEASE: "createRelease",
  CREATE_CYCLE: "createCycle",
  UPDATE_CYCLE: "updateCycle",
  UPDATE_RELEASE: "updateRelease",
  FETCH_UDF_FIELD_TYPES: "fetchUdfFieldTypes",
  FETCH_UDF_MODULES: "fetchUdfModules",
  BULK_UPDATE_TEST_RUN_UDFS: "bulkUpdateTestRunUdfs",
  FETCH_TEST_RUN_UDF_METADATA: "fetchTestRunUdfMetadata",
  FETCH_TEST_RUN_UDF_VALUES: "fetchTestRunUdfValues",
  FETCH_ISSUE_EXECUTIONS: "getIssueExecutions",
  FETCH_CASCADE_CHILD_VALUES: "fetchCascadeChildValues",
  FETCH_GATE_CONFIGURATION: "getGateConfiguration",
  EXECUTE_GATE_REPORT: "executeGateReport",
  EXPORT_HTML_REPORT: "exportHtmlReport",
  FETCH_UDF_LAYOUT: "fetchUdfLayout",
  FETCH_TEST_SUITE_DETAILS: "fetchTestSuiteDetails",
  FETCH_ISSUE_DETAILS: "fetchIssueDetails",
};
