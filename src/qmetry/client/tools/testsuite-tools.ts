import { QMetryToolsHandlers } from "../../config/constants";
import {
  BulkUpdateExecutionStatusArgsSchema,
  CreateTestSuiteArgsSchema,
  ExecutionsByTestSuiteArgsSchema,
  FetchTestSuiteDetailsArgsSchema,
  LinkPlatformsToTestSuiteArgsSchema,
  LinkTestCasesToTestSuiteArgsSchema,
  RequirementsLinkedTestCasesToTestSuiteArgsSchema,
  TestCaseRunsByTestSuiteRunArgsSchema,
  TestCasesByTestSuiteArgsSchema,
  TestSuiteListArgsSchema,
  TestSuitesForTestCaseArgsSchema,
  UpdateTestSuiteArgsSchema,
} from "../../types/common";
import { parseUdfJson } from "../utils";
import {
  DATE_FIELD_HINTS,
  linkedListFilterHints,
  namedFieldHints,
  udfUpdateHints,
  updateMandatoryFieldHints,
} from "./shared-hints";
import type { QMetryToolParams } from "./types";

export const TESTSUITE_TOOLS: QMetryToolParams[] = [
  {
    title: "Create Test Suite",
    toolset: "Test Suites",
    summary:
      "Create a new test suite in QMetry with name, folder, owner, state, release/cycle mapping and UDF values. To change an existing suite, use 'Update Test Suite'.",
    handler: QMetryToolsHandlers.CREATE_TEST_SUITE,
    inputSchema: CreateTestSuiteArgsSchema,
    purpose:
      "Create a test suite in QMetry. Before creating, the server fetches the test suite UDF layout itself, fills every configured default value " +
      "for fields left empty, sets the first non-archived state if testSuiteState is omitted, converts date UDFs to the project's format, " +
      "and stops without creating anything if a mandatory field still has no value. parentFolderId defaults to the root test suite folder.",

    useCases: [
      "Create a basic test suite with just a name (root folder auto-resolved)",
      "Create a test suite in a specific folder using parentFolderId",
      "Set description, testsuiteOwner, testSuiteState and isAutomatedFlag",
      "Map the test suite to releases and cycles (builds)",
      "Create a test suite with UDF values",
    ],
    examples: [
      {
        description: "Create a test suite in the root folder (auto-resolved)",
        parameters: {
          projectKey: "MAC",
          name: "Demo Test Suite",
        },
        expectedOutput:
          "Test suite created in the root test suite folder with ID and summary details",
      },
      {
        description: "Create a simple test suite in folder 102653",
        parameters: {
          projectKey: "MAC",
          parentFolderId: "102653",
          name: "Login Test Suite",
        },
        expectedOutput: "Test suite created with ID and summary details",
      },
      {
        description:
          "Create a test suite with owner, state and a release/cycle mapping",
        parameters: {
          projectKey: "MAC",
          parentFolderId: "113557",
          isAutomatedFlag: false,
          name: "Testsuite Summary",
          description: "desc",
          testsuiteOwner: 6963,
          testSuiteState: 505035,
          associateRelCyc: true,
          releaseCycleMapping: [
            {
              buildID: 18411,
              releaseId: 10286,
            },
          ],
        },
        expectedOutput:
          "Test suite created with details and metadata. testSuiteState comes from 'Fetch Custom Lists' and testsuiteOwner from customListObjs.owner in 'Fetch QMetry Project Info'; releaseId and buildID (the cycleId) come from the cycle's row in 'Fetch Cycles'.",
      },
    ],
    hints: [
      "DEFAULTS AND MANDATORY FIELDS ARE HANDLED BY THE SERVER: before creating, this tool fetches the test suite layout (entityType='TS', pageName='ADD'), fills every configured default value for fields you left out, sets the first non-archived testSuiteState if none is given, and checks mandatory fields. Don't call 'Fetch UDF Layout' just to apply defaults.",
      "Call 'Fetch UDF Layout' (entityType='TS', pageName='ADD') only when the user gives UDF values (to get field names and list option IDs) or after a missing-mandatory-fields error.",
      "MANDATORY FIELDS WITHOUT A DEFAULT: if a mandatory field (UDF or system field) has no configured default and the user hasn't given a value, ask the user for it, then create. Never fill it with a placeholder or made-up value.",
      "MISSING MANDATORY FIELDS: if the tool returns code 'PREFLIGHT.MANDATORY_FIELDS_MISSING' (nothing was created; missingFields lists them) or QMetry returns 'CO.MANDATORY_FIELDS_MISSING' with a MISSING_FIELDS list, match each label to fields[].label or systemFields[].label from 'Fetch UDF Layout', ask the user for those values, then retry with them added.",
      "NAME NOT FOUND: if the user names an owner or state that isn't in the project's lists, leave that field out and tell the user the test suite was created without it (e.g. 'Test suite created without owner, as given owner is not available in the current project.').",
      "RELEASE/CYCLE: resolve IDs with 'Fetch Cycles' (releaseName and filter.name), not project info, set associateRelCyc: true, and pass releaseCycleMapping: [{ releaseId: <releaseId>, buildID: <cycleId> }] with both IDs from the cycle's row. If the release or cycle isn't found, omit the mapping and say: 'Test suite created without release/cycle association, as given release/cycle is not available in the current project.'",
      "UDF VALUES go in udfFields as { fieldName: value }: LOOKUPLIST → one ID from listOptions[field.listName][].id; MULTILOOKUPLIST → array of IDs; CASCADINGLIST → { parent, child } (child IDs from 'Fetch Cascade Child Values'); STRING/LARGETEXT → text; NUMBER → number.",
      "If listOptions[field.listName] is empty after 'Fetch UDF Layout', ask the user for the option ID from the QMetry UI. Never guess numeric IDs.",
      "DATES: send DATETIMEPICKER UDF values as ISO 'YYYY-MM-DD' (user says '25 Dec 2024' → '2024-12-25'). The server converts them to the project's date format, so don't call 'Fetch QMetry Project Info' just for the date format.",
      "AFTER CREATING (required): QMetry needs a platform on every test suite, or the suite can't be executed and shows validation errors in the UI. Call 'Fetch Platforms', pick the platform the user named (or the first one returned if none was named; archived platforms are left out by default), then call 'Link Platforms to Test Suite' with qmTsId=<new suite id> and qmPlatformId=<platformId>. Don't report the suite as created until this link is done.",
    ],
    outputDescription:
      "JSON object containing the new test suite ID, summary, and creation metadata.",
    readOnly: false,
    idempotent: false,
  },
  {
    title: "Update Test Suite",
    toolset: "Test Suites",
    summary:
      "Update an existing QMetry test suite's name, description, owner, state or custom fields by its numeric id and entityKey. " +
      "TsFolderID is filled in automatically. Use 'Create Test Suite' for a new suite.",
    handler: QMetryToolsHandlers.UPDATE_TEST_SUITE,
    inputSchema: UpdateTestSuiteArgsSchema,
    purpose:
      "Update a QMetry test suite's metadata or custom fields. Only fields provided are changed.",
    useCases: [
      "Rename a test suite or change its description",
      "Change the owner or state of a test suite",
      "Update custom field (UDF) values on a test suite",
    ],
    examples: [
      {
        description: "Rename a test suite",
        parameters: {
          projectKey: "MAC",
          id: 1505898,
          entityKey: "MAC-TS-7",
          name: "MAC Test11",
        },
        expectedOutput:
          "Test suite renamed; TsFolderID filled in from project info (projectInfo.rootFolders.TS.id).",
      },
      {
        description: "Change state to Open and owner",
        parameters: {
          projectKey: "MAC",
          id: 1505898,
          entityKey: "MAC-TS-7",
          testSuiteState: 505036,
          testsuiteOwner: 6963,
        },
        expectedOutput:
          "State and owner updated (IDs from 'Fetch Custom Lists' testSuiteState and 'Fetch QMetry Project Info' customListObjs.owner).",
      },
      {
        description: "Update only the description, with an explicit folder ID",
        parameters: {
          projectKey: "MAC",
          id: 1505898,
          entityKey: "MAC-TS-7",
          TsFolderID: 1644087,
          description: "Updated description for the test suite.",
        },
        expectedOutput: "Description updated; nothing else changed.",
      },
    ],
    hints: [
      "Both id (numeric test suite ID) and entityKey (e.g. MAC-TS-7) are required. If the user gives only the entityKey, call 'Fetch Test Suites' with filter.entityKey and use data[].tsID as id.",
      "Leave TsFolderID out unless the user names a folder — the server fills it from project info (projectInfo.rootFolders.TS.id).",
      ...updateMandatoryFieldHints("TS", "Fetch Test Suite Details"),
      ...namedFieldHints(
        "TS",
        "owner→testsuiteOwner via customListObjs.owner ('Fetch QMetry Project Info'), state→testSuiteState via testSuiteState",
      ),
      ...DATE_FIELD_HINTS,
      ...udfUpdateHints("TS", "ts_field", 2001),
    ],
    outputDescription:
      "JSON object confirming the updated test suite and its changed fields. " +
      "On a mandatory-field refusal: { success: false, code: 'PREFLIGHT.MANDATORY_FIELDS_EMPTY_ON_UPDATE', missingFields }.",
    readOnly: false,
    destructive: false,
    idempotent: false,
  },
  {
    title: "Fetch Test Suites",
    toolset: "Test Suites",
    summary:
      "List or search the test suites of a QMetry project, one page at a time, or look up test suites by key",
    handler: QMetryToolsHandlers.FETCH_TEST_SUITES,
    inputSchema: TestSuiteListArgsSchema,
    purpose:
      "Find test suites by key, name, state, owner, platform, release, cycle, folder, date or custom field, and get the tsID other tools need. " +
      "For the test cases in a suite use 'Fetch Test Cases Linked to Test Suite'; for its runs use 'Fetch Executions by Test Suite'.",
    useCases: [
      "Resolve test suite keys to the numeric tsID",
      "List a project's or folder's test suites",
      "Find the test suites of a release, cycle or platform",
      "Find test suites by state, owner, creator, date or words in the name",
      "Read or filter by custom field values across many test suites",
      "Find archived test suites",
    ],
    examples: [
      {
        description: "List the project's active test suites",
        parameters: { projectKey: "MAC" },
        expectedOutput:
          "First 10 active test suites, oldest first, with the default fields and pagination",
      },
      {
        description: "Resolve test suite keys to IDs",
        parameters: {
          projectKey: "MAC",
          filter: { entityKey: ["MAC-TS-1684", "MAC-TS-1685"] },
        },
        expectedOutput: "Both test suites with their tsID",
      },
      {
        description: "Test suites of a release and cycle",
        parameters: {
          projectKey: "MAC",
          filter: {
            releaseNameList: ["Release 8.12"],
            cycleNameList: ["Cycle 8.12.1"],
          },
          limit: 100,
        },
        expectedOutput:
          "First 100 active test suites linked to Release 8.12 and to Cycle 8.12.1",
      },
      {
        description:
          "Test suites on Chrome or Edge with the word 'login', last executed in December 2026",
        parameters: {
          projectKey: "MAC",
          filter: {
            platform: ["Chrome", "Edge"],
            name: "login",
            dateLastExecuted: { from: "2026-12-01", to: "2026-12-31" },
          },
        },
        expectedOutput: "Active test suites matching all three filters",
      },
      {
        description: "Test suites of a folder and its subfolders",
        parameters: {
          projectKey: "MAC",
          filter: { folderPath: "/Mobile App/Regression" },
        },
        expectedOutput: "First 10 active test suites in that folder tree",
      },
      {
        description: "Get the following page",
        parameters: {
          projectKey: "MAC",
          next: "<pagination.next of the previous response>",
          limit: 10,
        },
        expectedOutput: "The next 10 test suites, with the first call's filter",
      },
      {
        description: "Filter by a custom field and return it",
        parameters: {
          projectKey: "MAC",
          filter: { customFields: { Browser: ["Chrome"] } },
          fields: ["entityKey", "name", "Browser"],
        },
        expectedOutput:
          "Matching test suites with tsID, entityKey, name and Browser",
      },
    ],
    hints: [
      "PAGING: while pagination.hasMore is true, call again with next=pagination.next, the same projectKey, limit and fields. There is no page number. To change the filter, start again without next.",
      "'Invalid or expired pagination cursor' means the cursor was changed, expired, or belongs to another project or tool: start again without next.",
      "There is no total count. To count test suites, page through all of them with limit 500 and fields ['entityKey'], and say so if you stop early.",
      "ORDER: always oldest first, and it cannot be changed. For recent test suites, filter by createdDate, updatedDate or dateLastExecuted.",
      "NAMES, NOT IDS: testSuiteState, testsuiteStatus, platform, releaseNameList, cycleNameList and the people filters take the full names shown in the results; testSuiteState also needs the same capitals ('New', not 'new'). A name that does not exist returns no rows and no error, so check it before telling the user there are none: states with 'Fetch Custom Lists', platforms with 'Fetch Platforms'.",
      "RELEASE/CYCLE: exact names, always as lists. If the user gave part of a name or an ID, get the exact name from 'Fetch Releases' or 'Fetch Cycles' first. Cycle names repeat across releases (e.g. 'Default Cycle'), so give the release too.",
      "RELEASE AND CYCLE TOGETHER: for now QMetry checks each one separately, so a suite in several releases can be returned although it is not in that cycle of that release. Before reporting a suite whose releaseNameList has more than one release, confirm it with 'Fetch Executions by Test Suite': releaseName and cycleName must be in the same row.",
      "NAME SEARCH matches whole words, and words under 3 characters are ignored. For a full name put it in double quotes inside the text: '\"tcrun A5\"'. If nothing is found, retry with word* before telling the user there are none.",
      "ARCHIVED test suites are left out unless filter.isArchived is true, which returns archived ones only. If a key is not found, retry with isArchived: true.",
      "CUSTOM FIELDS: get their exact names and types from 'Fetch UDF Layout' (entityType 'TS'). They are returned only when listed in fields.",
      "Execution time cannot be used as a filter, and for now QMetry returns totalExecutionTime as 0 for every test suite. Do not report it as the real time.",
      "The description is not available here: use 'Fetch Test Suite Details' with the suite's tsID as id.",
      "This tool needs QMetry 8.31.0 or later.",
    ],
    outputDescription:
      "JSON object with data (test suites) and pagination { hasMore, next }. " +
      "tsID is the numeric test suite ID other tools take as tsID, qmTsId or id; entityKey is the key. " +
      "Default fields: tsID, entityKey, name, testSuiteState, testsuiteStatus, testsuiteOwner, platform, releaseNameList, cycleNameList, linkedTcCount, folderPath, createdBy, createdDate. " +
      "A field without a value is an empty string. Dates are in the API key user's own date format.",
    readOnly: true,
    idempotent: true,
    openWorld: false,
  },
  {
    title: "Fetch Test Suites for Test Case",
    toolset: "Test Suites",
    summary: "Get test suites that can be linked to test cases in QMetry",
    handler: QMetryToolsHandlers.FETCH_TESTSUITES_FOR_TESTCASE,
    inputSchema: TestSuitesForTestCaseArgsSchema,
    purpose:
      "Retrieve test suites available for linking with test cases. " +
      "This tool helps organize test cases into test suites for better test management, " +
      "execution planning, and reporting. You can filter test suites by various criteria " +
      "to find the most appropriate suites for test case organization. " +
      "The tsFolderID parameter is required and represents the Test Suite folder ID.",
    useCases: [
      "Get test suites available for linking with test cases",
      "Find appropriate test suites for test case organization",
      "Browse test suites in specific folders for better management",
      "Filter test suites by release, cycle, or archive status",
      "Organize test execution by grouping test cases into test suites",
      "Plan test suite structure for comprehensive test coverage",
      "Manage test case categorization for reporting purposes",
      "Search for existing test suites before creating new ones",
      "Get root test suite folder contents using project info",
    ],
    examples: [
      {
        description: "Get test suites from root folder",
        parameters: { projectKey: "MAC", tsFolderID: 113557 },
        expectedOutput:
          "List of test suites available in the root test suite folder",
      },
      {
        description: "Get test suites with custom pagination",
        parameters: {
          projectKey: "MAC",
          tsFolderID: 113557,
          page: 1,
          limit: 25,
        },
        expectedOutput: "Paginated list of test suites with 20 items per page",
      },
      {
        description: "Filter test suites by release",
        parameters: {
          projectKey: "MAC",
          tsFolderID: 113557,
          filter: '[{"type":"list","value":[55178],"field":"release"}]',
        },
        expectedOutput: "Test suites associated with Release 8.12 (ID: 55178)",
      },
      {
        description: "Filter test suites by cycle",
        parameters: {
          projectKey: "MAC",
          tsFolderID: 113557,
          filter: '[{"type":"list","value":[111577],"field":"cycle"}]',
        },
        expectedOutput: "Test suites associated with Cycle 8.12.1 (ID: 111577)",
      },
      {
        description: "Get only active (non-archived) test suites",
        parameters: {
          projectKey: "MAC",
          tsFolderID: 113557,
          filter: '[{"value":[0],"type":"list","field":"isArchived"}]',
        },
        expectedOutput: "List of active test suites (not archived)",
      },
      {
        description: "Filter test suites by release and cycle",
        parameters: {
          projectKey: "MAC",
          tsFolderID: 113557,
          filter:
            '[{"type":"list","value":[55178],"field":"release"},{"type":"list","value":[111577],"field":"cycle"}]',
        },
        expectedOutput:
          "Test suites associated with both Release 8.12 (ID: 55178) and Cycle 8.12.1 (ID: 111577)",
      },
      {
        description: "Get test suites with column information",
        parameters: { projectKey: "MAC", tsFolderID: 113557, getColumns: true },
        expectedOutput:
          "Test suites list with detailed column metadata for better interpretation",
      },
      {
        description: "Search test suites from specific sub-folder",
        parameters: { projectKey: "MAC", tsFolderID: 42 },
        expectedOutput:
          "Test suites available in specific folder ID 42 for test case linking",
      },
    ],
    hints: [
      "CRITICAL: tsFolderID is REQUIRED - Test Suite folder ID will be auto-resolved if not provided",
      "HOW TO GET tsFolderID:",
      "1. Call 'Fetch QMetry Project Info' first to get project configuration",
      "2. From the response, use projectInfo.rootFolders.TS.id for the root test suite folder",
      "3. Example: projectInfo.rootFolders.TS.id = 113557 (MAC project root TS folder)",
      "4. If user doesn't specify tsFolderID, automatically use projectInfo.rootFolders.TS.id from project info",
      "WORKFLOW: System automatically handles project info if tsFolderID is not provided",
      "PROJECT INFO STRUCTURE: projectInfo.rootFolders.TS.id contains the root test suite folder ID",
      "For sub-folders: Use specific folder IDs if you know them, or call folder listing APIs",
      "FILTER CAPABILITIES: Same as other QMetry list operations",
      "FILTER FIELDS: release, cycle, isArchived, name, status, priority",
      "RELEASE/CYCLE FILTERING: Use numeric IDs in list format (release IDs from 'Fetch Releases', cycle IDs from 'Fetch Cycles')",
      "ARCHIVE FILTERING: 0=Active, 1=Archived",
      "getColumns=true provides additional metadata for result interpretation",
      "Multiple filter conditions are combined with AND logic",
      "Pagination supported for large result sets (start, page, limit parameters)",
      "This tool helps organize test cases into logical test suites",
      "Essential for test execution planning and test case management",
      "Use this before creating new test suites to check existing ones",
    ],
    outputDescription:
      "JSON object with test suites array and pagination metadata",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Link Test Cases to Test Suite",
    toolset: "Test Suites",
    summary: "Link test cases to a test suite in QMetry.",
    handler: QMetryToolsHandlers.LINK_TESTCASES_TO_TESTSUITE,
    inputSchema: LinkTestCasesToTestSuiteArgsSchema,
    purpose:
      "Link one or more test cases to a test suite. " +
      "Requires tcvdIDs, which can be auto-resolved from the test case entityKey using the test case list and version detail tools. " +
      "Supports direct test case linkage.",
    useCases: [
      "Link test cases to a test suite by entity keys",
      "Bulk link multiple test cases to a suite",
      "Automate test suite composition from test cases",
    ],
    examples: [
      {
        description: "Link test cases to a test suite",
        parameters: {
          projectKey: "MAC",
          tsID: 8674,
          tcvdIDs: [5448504, 5448503],
          fromReqs: false,
        },
        expectedOutput:
          "Test cases QTM-TC-32 and QTM-TC-35 linked to test suite 8674.",
      },
      {
        description:
          "Link test cases directly to test suites with test cases entityKeys VT-TC-9, VT-TC-10 to test suite id 1487397",
        parameters: {
          projectKey: "MAC",
          tsID: 1487397,
          tcvdIDs: [5448504, 5448503],
          fromReqs: false,
        },
        expectedOutput:
          "Test cases VT-TC-9 and VT-TC-10 linked to test suite 1487397.",
      },
      {
        description:
          "Link test case VT-TC-4, VT-TC-1,VT-TC-101, VT-TC-22 to test suite VT-TS-3",
        parameters: {
          projectKey: "MAC",
          tsID: 1487397,
          tcvdIDs: [5448504, 5448503, 5448505, 5448506],
          fromReqs: false,
        },
        expectedOutput:
          "Test cases VT-TC-4, VT-TC-1, VT-TC-101, and VT-TC-22 linked to test suite VT-TS-3.",
      },
    ],
    hints: [
      "To get the tsID, call the Fetch Test Suites for Test Case API with rootFolderId otherwise if given folderid so use that and from response get the id.",
      "To get the tcvdIDs by testcase entityKey, call the Testcase/Fetch Versions API and use data[<index>].tcVersionID.",
      "Set fromReqs to false to direct test case linkage.",
    ],
    outputDescription: "JSON object with linkage status and details.",
    readOnly: false,
    idempotent: false,
  },
  {
    title: "Requirements Linked Test Cases to Test Suite",
    toolset: "Test Suites",
    summary:
      "Link test cases (including those linked to requirements) to a test suite in QMetry.",
    handler: QMetryToolsHandlers.REQUIREMENTS_LINKED_TESTCASES_TO_TESTSUITE,
    inputSchema: RequirementsLinkedTestCasesToTestSuiteArgsSchema,
    purpose:
      "Link one or more test cases to a test suite. " +
      "Requires tcvdIDs, which can be auto-resolved from the Fetch Test Cases Linked to Requirement API by <requirementEntityKey> to fetch If user provides entityKey (e.g., MAC-RQ-1011), first call FETCH_REQUIREMENTS with filter on entityKeyId to resolve the numeric rqID and get the linked test cases version ids from the tools." +
      "Supports requirement-based test case linkage.",
    useCases: [
      "Link requirements linked test cases to a test suite",
      "Bulk link multiple requirements linked test cases to a suite",
      "Automate test suite composition from requirements linked test cases",
    ],
    examples: [
      {
        description: "VT-RQ-18 Requirements Linked test cases to a test suite",
        parameters: {
          projectKey: "MAC",
          tsID: 8674,
          tcvdIDs: [5448504, 5448503],
          fromReqs: true,
        },
        expectedOutput:
          "Test cases QTM-TC-32 and QTM-TC-35 linked to test suite 8674.",
      },
      {
        description:
          "VT-RQ-19 Requirements Linked test cases to test suites id 1487397",
        parameters: {
          projectKey: "MAC",
          tsID: 1487397,
          tcvdIDs: [5448504, 5448503],
          fromReqs: true,
        },
        expectedOutput:
          "Test cases VT-TC-9 and VT-TC-10 linked to test suite 1487397.",
      },
      {
        description:
          "VT-RQ-20 Requirements Linked test case to test suite VT-TS-3",
        parameters: {
          projectKey: "MAC",
          tsID: 1487397,
          tcvdIDs: [5448504, 5448503, 5448505, 5448506],
          fromReqs: true,
        },
        expectedOutput:
          "Test cases VT-TC-4, VT-TC-1, VT-TC-101, and VT-TC-22 linked to test suite VT-TS-3.",
      },
    ],
    hints: [
      "To get the tsID, call the Fetch Test Suites for Test Case API with rootFolderId otherwise if given folderid so use that and from response get the id.",
      "To get the requirement linked tcvdIDs by requirement entityKey, call the Fetch Test Cases Linked to Requirement API by <requirementEntityKey> to fetch If user provides entityKey (e.g., MAC-RQ-1011), first call FETCH_REQUIREMENTS with filter on entityKeyId to resolve the numeric rqID and get the linked test cases version ids.",
      "Set fromReqs to true to link requirements linked test cases instead of direct test case linkage.",
    ],
    outputDescription: "JSON object with linkage status and details.",
    readOnly: false,
    idempotent: false,
  },
  {
    title: "Link Platforms to Test Suite",
    toolset: "Test Suites",
    summary: "Link one or more platforms to a QMetry Test Suite.",
    handler: QMetryToolsHandlers.LINK_PLATFORMS_TO_TESTSUITE,
    inputSchema: LinkPlatformsToTestSuiteArgsSchema,
    purpose:
      "Associate testing platforms (browsers, OS, devices, or environments) with a specific Test Suite. " +
      "This enables tracking which platforms a test suite should be executed on and helps organize test execution across different environments.",
    useCases: [
      "Link a single platform to a test suite",
      "Link multiple platforms to a test suite for cross-platform testing",
      "Define execution environments for a test suite",
      "Organize test suites by supported platforms",
      "Set up platform-specific test suite configurations",
    ],
    examples: [
      {
        description: "Link single platform to a test suite",
        parameters: {
          projectKey: "MAC",
          qmTsId: 1511970,
          qmPlatformId: "63004",
        },
        expectedOutput:
          "Platform 63004 linked to test suite 1511970 successfully.",
      },
      {
        description: "Link multiple platforms to a test suite",
        parameters: {
          projectKey: "MAC",
          qmTsId: 1511970,
          qmPlatformId: "63004,63005,63006",
        },
        expectedOutput:
          "Platforms 63004, 63005, 63006 linked to test suite 1511970 successfully.",
      },
    ],
    hints: [
      "CRITICAL: qmTsId and qmPlatformId are REQUIRED parameters",
      "To get the qmTsId (Test Suite ID):",
      "  1. Call 'Fetch Test Suites' (filter.entityKey for a key, filter.name for a name)",
      "  2. From response, use data[].tsID",
      "  3. Example: Test Suite 'Login Tests' might have ID 1511970",
      "To get the qmPlatformId (Platform ID):",
      "  1. Call 'Fetch Platforms'",
      "  2. From response, use data[<index>].platformId",
      "  3. Example: Platform 'Chrome' might have ID 63004",
      "qmPlatformId accepts comma-separated values for multiple platforms",
      "Format for multiple platforms: '63004,63005,63006'",
      "No spaces in the comma-separated list",
      "If test suite entity key (e.g., VT-TS-12) is provided, first fetch test suites to resolve numeric ID",
      "Platforms represent browsers, operating systems, devices, or custom environments",
      "This tool helps organize cross-platform test execution",
      "Essential for comprehensive platform coverage testing",
    ],
    outputDescription:
      "JSON object with linkage status, success message, and details.",
    readOnly: false,
    idempotent: false,
  },
  {
    title: "Fetch Test Cases Linked to Test Suite",
    toolset: "Test Suites",
    summary:
      "List the test cases linked (or, with getLinked=false, not linked) to ONE test suite, identified by its numeric tsID. " +
      "Shows the suite's composition, not execution results — for run status use 'Fetch Executions by Test Suite' and 'Fetch Test Case Runs by Test Suite Run'.",
    handler: QMetryToolsHandlers.FETCH_TESTCASES_BY_TESTSUITE,
    inputSchema: TestCasesByTestSuiteArgsSchema,
    purpose:
      "Check which test cases a suite contains (or which are missing from it) before planning or running it.",
    useCases: [
      "Show the test cases in test suite MAC-TS-12",
      "Find test cases NOT yet in a test suite",
    ],
    examples: [
      {
        description: "Test cases linked to test suite 1497291",
        parameters: { projectKey: "MAC", tsID: 1497291 },
        expectedOutput:
          "data[] of linked test cases with tcID, tcVersionID, entityKey, summary",
      },
      {
        description: "Test cases NOT linked to the suite",
        parameters: { projectKey: "MAC", tsID: 1497291, getLinked: false },
        expectedOutput: "data[] of test cases that are not in the suite",
      },
      {
        description:
          "Linked test cases with a given state (ID from 'Fetch Custom Lists' testCaseState), 25 per page",
        parameters: {
          projectKey: "MAC",
          tsID: 1497291,
          limit: 25,
          filter:
            '[{"type":"list","value":[5232501],"field":"testCaseStateAlias"}]',
        },
        expectedOutput: "Up to 25 linked test cases in that state",
      },
    ],
    hints: [
      "tsID is the numeric test suite ID, not the key and not tsFolderID: for a key like MAC-TS-12, call 'Fetch Test Suites' with filter.entityKey and use data[].tsID.",
      ...linkedListFilterHints(
        "entityKeyId (string); priorityAlias, testCaseStateAlias, testingTypeAlias, testCaseTypeAlias, componentAlias, owner (list)",
      ),
    ],
    outputDescription:
      "{ data: test case rows (tcID, tcVersionID, tcVersion, tctsID, entityKey, summary, priorityAlias, testCaseStateAlias, latestExecutionStatus, …), total, filter }",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Fetch Executions by Test Suite",
    toolset: "Test Suites",
    summary: "Get executions for a given test suite in QMetry",
    handler: QMetryToolsHandlers.FETCH_EXECUTIONS_BY_TESTSUITE,
    inputSchema: ExecutionsByTestSuiteArgsSchema,
    purpose:
      "Retrieve test executions that belong to a specific test suite. " +
      "This tool provides comprehensive execution data including test results, " +
      "execution status, platforms, releases, cycles, and other execution metadata. " +
      "Essential for test execution reporting, trend analysis, and test suite performance monitoring.",
    useCases: [
      "Get all executions for a specific test suite for reporting purposes",
      "Analyze test execution results and trends within a test suite",
      "Filter executions by release, cycle, platform, or automation status",
      "Monitor test suite execution performance across different environments",
      "Generate execution reports for specific test suites",
      "Track execution history and patterns for test suite optimization",
      "Validate test suite execution coverage across releases and cycles",
      "Audit test execution data for compliance and quality assurance",
      "Export execution data for external reporting and analytics",
    ],
    examples: [
      {
        description: "Get all executions for test suite ID 194955",
        parameters: { projectKey: "MAC", tsID: 194955 },
        expectedOutput:
          "List of executions for the test suite with execution details, status, and metadata",
      },
      {
        description: "Get executions with test suite folder",
        parameters: {
          projectKey: "MAC",
          tsID: 194955,
          tsFolderID: 126554,
        },
        expectedOutput: "Executions filtered by test suite folder",
      },
      {
        description: "Filter executions by release and cycle",
        parameters: {
          projectKey: "MAC",
          tsID: 194955,
          filter:
            '[{"type":"list","value":[55178],"field":"releaseID"},{"type":"list","value":[111577],"field":"cycleID"}]',
        },
        expectedOutput:
          "Executions filtered by specific release (55178) and cycle (111577)",
      },
      {
        description: "Filter executions by platform and automation status",
        parameters: {
          projectKey: "MAC",
          tsID: 194955,
          filter:
            '[{"type":"list","value":[12345],"field":"platformID"},{"type":"boolean","value":true,"field":"isAutomatedFlag"}]',
        },
        expectedOutput:
          "Automated executions filtered by specific platform (12345)",
      },
      {
        description: "Get only active (non-archived) executions",
        parameters: {
          projectKey: "MAC",
          tsID: 194955,
          filter: '[{"value":[0],"type":"list","field":"isArchived"}]',
        },
        expectedOutput: "Active executions that are not archived",
      },
      {
        description: "Get executions with custom pagination and grid name",
        parameters: {
          projectKey: "MAC",
          tsID: 194955,
          gridName: "TESTEXECUTIONLIST",
          page: 1,
          limit: 25,
        },
        expectedOutput:
          "Paginated list of executions with 25 items per page using specific grid configuration",
      },
    ],
    hints: [
      "CRITICAL: tsID parameter is REQUIRED - this is the Test Suite numeric ID",
      "HOW TO GET tsID:",
      "1. Call 'Fetch Test Suites' (filter.entityKey for a key, filter.name for a name)",
      "2. From the response, get value of following attribute -> data[].tsID",
      "3. Example: Test Suite 'Regression Suite' might have ID 194955",
      "HOW TO GET tsFolderID (optional):",
      "1. Call API 'Testsuite/List of folders' to get test suite folders",
      "2. From the response, get value of following attribute -> data[<index>].id",
      "3. Example: Test Suite folder might have ID 126554",
      "FILTER CAPABILITIES: Extensive filtering by execution properties",
      "FILTER FIELDS: releaseID (list), cycleID (list), platformID (list), isAutomatedFlag (boolean), isArchived (list)",
      "RELEASE/CYCLE FILTERING: Use numeric IDs in list format (release IDs from 'Fetch Releases', cycle IDs from 'Fetch Cycles')",
      "PLATFORM FILTERING: Use numeric platform IDs (platformId from 'Fetch Platforms')",
      "AUTOMATION STATUS: Use boolean true/false for isAutomatedFlag field",
      "ARCHIVE STATUS: 0=Active executions, 1=Archived executions",
      "GRID NAME: Default is 'TESTEXECUTIONLIST' - used for execution list display configuration",
      "VIEW ID: Optional numeric identifier for specific execution view configurations",
      "Multiple filter conditions are combined with AND logic",
      "Use pagination for large execution result sets (start, page, limit parameters)",
      "This tool is essential for test execution analysis and reporting",
      "Critical for monitoring test suite performance and execution trends",
      "Use for compliance reporting and execution audit trails",
      "Essential for test execution planning and resource optimization",
      "LINKED DEFECTS/ISSUES: Each execution record can expose TWO separate defect counts - " +
        "'linkedDfCount' is the count of defects/issues linked to the TEST EXECUTION itself, " +
        "and 'linkedStepDfCount' is the count of defects/issues linked to that execution's TEST STEP executions. " +
        "Whenever asked about linked defects/issues for an execution, report BOTH counts (linkedDfCount and linkedStepDfCount) - do not report only one.",
    ],
    outputDescription:
      "JSON object with executions array containing execution details, status, platforms, releases, and execution metadata. " +
      "Each execution entry may include 'linkedDfCount' (defects linked to the test execution) and " +
      "'linkedStepDfCount' (defects linked to the test step executions) - report both when linked defects are asked about.",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Fetch Test Case Runs by Test Suite Run",
    toolset: "Test Suites",
    summary:
      "Get test case runs under a specific test suite run execution in QMetry, including Test Run UDF values. " +
      "ALWAYS present results as a unified table: Test Case Key | Test Case Summary | Executed Version | Execution Status | Linked Defects (Execution) | Linked Defects (Steps) | <UDF Label columns…>. " +
      "NEVER show a separate type+value breakdown — always combine identification fields and UDF values in one table per run. " +
      "Linked defects are TWO separate counts, never combine them into one 'Issues Linked' column.",
    handler: QMetryToolsHandlers.FETCH_TESTCASE_RUNS_BY_TESTSUITE_RUN,
    inputSchema: TestCaseRunsByTestSuiteRunArgsSchema,
    formatResponse: (result: any) => {
      if (!result?.data || !Array.isArray(result.data)) return result;
      if (result.hasTcRunUdf === false) {
        return {
          ...result,
          testRunUdfNote:
            "No Test Run UDFs are configured for this project. " +
            "The 'testRunUdfs' field will not be present in execution records. " +
            "To enable Test Run UDF features, a project administrator must define Test Run UDF fields in the project settings.",
        };
      }
      return {
        ...result,
        data: result.data.map((row: any) => {
          if (!row.udfjson) return row;
          const testRunUdfs = Object.fromEntries(
            Object.entries(parseUdfJson(row.udfjson)).map(([key, val]) => {
              if (typeof val === "string" && /<[^>]+>/.test(val)) {
                const text = val
                  .replace(/<[^>]*>/g, " ")
                  .replace(/&(nbsp|amp|lt|gt|quot);/g, (_, entity) => {
                    if (entity === "nbsp") return " ";
                    if (entity === "amp") return "&";
                    if (entity === "lt") return "<";
                    if (entity === "gt") return ">";
                    if (entity === "quot") return '"';
                    return `&${entity};`;
                  })
                  .replace(/\s+/g, " ")
                  .trim();
                return [key, text];
              }
              return [key, val];
            }),
          );
          const { udfjson: _udfjson, ...rest } = row;
          return { ...rest, testRunUdfs };
        }),
      };
    },
    purpose:
      "Retrieve detailed test case run information for a specific test suite run execution. " +
      "This tool provides comprehensive test case run data including execution status, " +
      "test results, tester information, execution dates, Test Run UDF values, and other run metadata. " +
      "Supports filtering by standard fields, test case UDFs (udfFilter), and Test Run UDFs (tcrUdfFilter). " +
      "Essential for detailed execution analysis, test run reporting, UDF value inspection, and execution audit trails. " +
      "IMPORTANT: Every response row contains key identification fields — Test Case Key (entityKey), " +
      "Test Case Summary (summary), Executed Version (latestVersion), Execution Status (runStatus), and Test Run UDF values (testRunUdfs). " +
      "These MUST always be shown in the response so users can identify which test case run each record represents. " +
      "IMPORTANT — LINKED DEFECTS ARE TWO SEPARATE COUNTS: 'linkedDfCount' (defects/issues linked to the test case run/execution itself) " +
      "and 'linkedStepDfCount' (defects/issues linked to that run's test step executions). " +
      "Whenever the user asks for linked defects/issues, ALWAYS report BOTH counts separately — never merge them into a single 'Issues Linked' value.",
    useCases: [
      "Get all test case runs under a specific test suite run execution",
      "Fetch Test Run UDF values for all test case executions in a test suite run — always show Test Case Key, Summary, and Execution Status alongside UDFs",
      "Fetch Test Run UDF values for a specific test case execution by tcRunID",
      "Filter test case runs by Test Run UDF field values (e.g. show only runs where dropdown UDF = specific option)",
      "Analyze individual test case execution results, status, and custom UDF metadata",
      "Monitor test case run performance and execution trends",
      "Generate detailed test execution reports including custom UDF data",
      "Track test case run history and execution patterns",
      "Validate test case run coverage and execution completeness",
      "Audit test case run data with UDF values for compliance and quality assurance",
      "Export detailed test case run data including Test Run UDFs for external reporting",
      "Retrieve paginated test case run results for large test suite executions",
    ],
    examples: [
      {
        description: "Get all test case runs for test suite run ID '107021'",
        parameters: { projectKey: "MAC", tsrunID: "107021" },
        expectedOutput:
          "Present as ONE unified table — never as a separate type+value breakdown. Example:\n" +
          "| Test Case Key | Test Case Summary        | Executed Version | Execution Status | Tested By | Environments UDF     | Execution Type | Country    |\n" +
          "| MAC-TC-5      | Login - valid credential | v1               | Passed           | varis     | chrome, edge, safari | Functional     | India > i3 |\n" +
          "| MAC-TC-6      | Login - invalid password | v2               | Failed           | john      | firefox              | Regression     | -          |\n" +
          "Columns: Test Case Key (entityKey) | Test Case Summary (summary) | Executed Version (latestVersion) | Execution Status (runStatus) | then one column per UDF label. " +
          "Use the UDF 'label' as column header. Show null UDF values as '-'.",
      },
      {
        description:
          "Fetch Test Run UDF values for all executions in test suite run '728995'",
        parameters: {
          projectKey: "MAC",
          tsrunID: "728995",
          start: 0,
          page: 1,
          limit: 20,
        },
        expectedOutput:
          "Present as ONE unified table combining identification fields and UDF values — never a separate type+value breakdown. Example:\n" +
          "| Test Case Key | Test Case Summary | Executed Version | Execution Status | Tested By | Environments UDF     | Planned Execution Date | Execution Type |\n" +
          "| MAC-TC-5      | Login test        | v1               | Passed           | varis     | chrome, edge, safari | -                      | Functional     |\n" +
          "HTML is stripped from LARGETEXT UDF fields. Null values shown as '-'.",
      },
      {
        description:
          "Filter by Test Run UDF list/dropdown field (single-select or multi-select lookup) — runs where UDF '8260LUP' has list item IDs 5108701 or 5108697",
        parameters: {
          projectKey: "MAC",
          tsrunID: "728995",
          tcrUdfFilter:
            '[{"type":"list","value":[5108701,5108697],"field":"8260LUP"}]',
        },
        expectedOutput:
          "Filtered test case runs matching the lookup list UDF values",
      },
      {
        description:
          "Filter by Test Run UDF multi-lookup list field — runs where multi-select UDF 'PGTE_MULTILOOKUPLIST' contains list item IDs 5126503 or 5126502",
        parameters: {
          projectKey: "MAC",
          tsrunID: "728995",
          tcrUdfFilter:
            '[{"type":"list","value":[5126503,5126502],"field":"PGTE_MULTILOOKUPLIST"}]',
        },
        expectedOutput:
          "Filtered test case runs where multi-lookup UDF matches any of the given list item IDs",
      },
      {
        description:
          "Filter by Test Run UDF cascading dropdown field — runs where cascading UDF 'cascade_vK' has list item IDs 5126498 or 5126499 (must set isCascading:true)",
        parameters: {
          projectKey: "MAC",
          tsrunID: "728995",
          tcrUdfFilter:
            '[{"type":"list","value":[5126498,5126499],"field":"cascade_vK","isCascading":true}]',
        },
        expectedOutput:
          "Filtered test case runs matching the cascading dropdown UDF values",
      },
      {
        description:
          "Filter by Test Run UDF short text field — runs where text UDF 'TRString' contains the value 'str'",
        parameters: {
          projectKey: "MAC",
          tsrunID: "728995",
          tcrUdfFilter: '[{"type":"string","field":"TRString","value":"str"}]',
        },
        expectedOutput:
          "Filtered test case runs where short text UDF matches the search string",
      },
      {
        description:
          "Filter by Test Run UDF large text field — runs where large text UDF 'vk_large_text' contains 'this is large text'",
        parameters: {
          projectKey: "MAC",
          tsrunID: "728995",
          tcrUdfFilter:
            '[{"type":"string","field":"vk_large_text","value":"this is large text"}]',
        },
        expectedOutput:
          "Filtered test case runs where large text UDF matches the search string",
      },
      {
        description:
          "Filter by Test Run UDF date field — runs where date UDF 'PGTE_DATEPICKER' is after a specific date (comparison: gt) and before another date (comparison: lt)",
        parameters: {
          projectKey: "MAC",
          tsrunID: "728995",
          tcrUdfFilter:
            '[{"type":"date","field":"PGTE_DATEPICKER","comparison":"gt","value":"06-01-2026"},{"type":"date","field":"PGTE_DATEPICKER","comparison":"lt","value":"06-30-2026"}]',
        },
        expectedOutput:
          "Filtered test case runs where date UDF falls within the specified range",
      },
      {
        description:
          "Filter by Test Run UDF numeric field — runs where numeric UDF 'NB_number_TR' equals 2",
        parameters: {
          projectKey: "MAC",
          tsrunID: "728995",
          tcrUdfFilter: '[{"type":"numeric","value":2,"field":"NB_number_TR"}]',
        },
        expectedOutput:
          "Filtered test case runs where numeric UDF equals the specified value",
      },
      {
        description:
          "Combine multiple Test Run UDF filters — filter by list UDF AND string UDF AND numeric UDF simultaneously",
        parameters: {
          projectKey: "MAC",
          tsrunID: "728995",
          start: 0,
          page: 1,
          limit: 20,
          tcrUdfFilter:
            '[{"type":"list","value":[5108701,5108697],"field":"8260LUP"},{"type":"string","field":"TRString","value":"str"},{"type":"numeric","value":2,"field":"NB_number_TR"}]',
        },
        expectedOutput:
          "Test case runs matching ALL specified UDF filter conditions (AND logic)",
      },
      {
        description:
          "Full filter combination — standard field filter + Test Run UDF filter + show only runs with defects",
        parameters: {
          projectKey: "MAC",
          tsrunID: "728995",
          start: 0,
          page: 1,
          limit: 20,
          filter: "[]",
          udfFilter: "[]",
          tcrUdfFilter:
            '[{"type":"list","value":[5108701,5108697],"field":"8260LUP"},{"type":"string","field":"TRString","value":"str"},{"type":"string","field":"vk_large_text","value":"this is large text"},{"type":"date","field":"PGTE_DATEPICKER","comparison":"gt","value":""},{"type":"date","field":"PGTE_DATEPICKER","comparison":"lt","value":""},{"type":"list","value":[5126503,5126502],"field":"PGTE_MULTILOOKUPLIST"},{"type":"list","value":[5126498,5126499],"field":"cascade_vK","isCascading":true},{"type":"numeric","value":2,"field":"NB_number_TR"}]',
          showTcWithDefects: false,
        },
        expectedOutput:
          "Test case runs filtered by all 7 UDF field type conditions simultaneously",
      },
      {
        description:
          "Get paginated test case runs with standard runStatus filter",
        parameters: {
          projectKey: "MAC",
          tsrunID: "2362144",
          start: 0,
          page: 1,
          limit: 25,
          filter: '[{"type":"string","value":"Failed","field":"runStatus"}]',
        },
        expectedOutput:
          "Paginated list of Failed test case runs with 25 items per page including testRunUdfs",
      },
      {
        description:
          "Show only test case runs with linked defects, filtered by Test Run UDF list value",
        parameters: {
          projectKey: "MAC",
          tsrunID: "107021",
          showTcWithDefects: true,
          tcrUdfFilter: '[{"type":"list","value":[5108701],"field":"8260LUP"}]',
        },
        expectedOutput:
          "Test case runs with defects where the specified Test Run UDF matches",
      },
    ],
    hints: [
      "=== MANDATORY RESPONSE FORMAT — READ THIS BEFORE RENDERING ANY OUTPUT ===",
      "",
      "PIVOT RULE — CRITICAL:",
      "The 'testRunUdfs' field on each row is a key-value map (object) of UDF field keys to their values.",
      "You MUST pivot this into TABLE COLUMNS — do NOT render it as rows.",
      "  → Each key in testRunUdfs   = use the UDF human-readable label as the column header",
      "  → Each value in testRunUdfs = the cell value for that run's row",
      "  → 'fieldType' / 'fieldID'   = INTERNAL METADATA — NEVER show these as columns",
      "",
      "FORBIDDEN PATTERNS — NEVER do any of these:",
      "  ❌ Do NOT render a separate sub-table (Label | Type | Value) per tcRunID",
      "  ❌ Do NOT show 'Type' or 'fieldType' as a visible column",
      "  ❌ Do NOT group output by tcRunID with individual breakdowns beneath each",
      "  ❌ Do NOT show raw UDF field keys (e.g. 'TRString', '8260LUP') as column headers — use human-readable labels",
      "",
      "REQUIRED OUTPUT — ONE unified table, all runs as rows:",
      "| Test Case Key | Test Case Summary | Executed Version | Execution Status | Linked Defects (Execution) | Linked Defects (Steps) | <UDF Label 1> | <UDF Label 2> | ... |",
      "|---------------|-------------------|------------------|------------------|-----------------------------|-------------------------|---------------|---------------|-----|",
      "| VKMCP-TC-1    | Login test        | v1               | Not Run          | 1                           | 0                       | varis         | chrome, edge  | ... |",
      "| VKMCP-TC-2    | Invalid password  | v2               | Not Run          | 0                           | 2                       | john          | firefox       | ... |",
      "",
      "MANDATORY COLUMNS (always first, in this order):",
      "  1. Test Case Key            → entityKey        (e.g. 'VKMCP-TC-1')",
      "  2. Test Case Summary        → summary          (test case name)",
      "  3. Executed Version         → latestVersion    (e.g. 'v1', 'v2')",
      "  4. Execution Status         → runStatus        (e.g. 'Not Run', 'Passed', 'Failed')",
      "  5. Linked Defects (Execution) → linkedDfCount  (defects/issues linked to the test case run itself)",
      "  6. Linked Defects (Steps)   → linkedStepDfCount (defects/issues linked to that run's test step executions)",
      "  7. Tested By                → testedBy/executedBy when present",
      "  8+. One column per UDF field — use the human-readable label as header, the value as the cell.",
      "  NEVER combine columns 5 and 6 into a single 'Issues Linked' count — they are always reported separately, defaulting to 0 when absent.",
      "",
      "Null UDF values → show as '-' in the cell.",
      "If testRunUdfs is empty or hasTcRunUdf is false, still show columns 1-5.",
      "CHAINING WITH FETCH TEST RUN UDF VALUES:",
      "If the user explicitly asks for Test Run UDFs with these test case runs, call 'Fetch Test Run UDF Values' after this tool with sourceContext='testSuiteRun' and sourceRows=<this response data>. Render that tool's unifiedTableRows as the final answer.",
      "=== END MANDATORY RESPONSE FORMAT ===",
      "",
      "CRITICAL WORKFLOW FOR FETCHING ALL EXECUTIONS OF A TEST SUITE:",
      "When user asks to:",
      "  - 'fetch all executions'",
      "  - 'get all test runs'",
      "  - 'fetch all tcRunIDs for test suite X'",
      "  - 'update status for all executions of test suite X'",
      "STEP 1: First call FETCH_EXECUTIONS_BY_TESTSUITE tool with the test suite ID (tsID, not entityKey)",
      "  - This returns ALL execution records for that test suite (could be 3, 5, 9, or any number)",
      "  - Extract ALL tsRunID values from the response data array",
      "  - Example response: data: [{tsRunID: '2739237', ...}, {tsRunID: '2739236', ...}, {tsRunID: '2739235', ...}]",
      "STEP 2: For EACH tsRunID from Step 1, call this tool (FETCH_TEST_CASE_RUNS_BY_TESTSUITE_RUN)",
      "  - This returns all test case runs (tcRunID values) for that specific execution",
      "  - Repeat for ALL tsRunID values discovered in Step 1",
      "STEP 3: Collect all tcRunID values from all executions",
      "  - Now you have the complete list of test case runs across ALL executions",
      "  - Use these for bulk status updates or other operations",
      "CRITICAL ERROR TO AVOID:",
      "- NEVER assume or hard-code only 2-3 execution IDs",
      "- NEVER skip Step 1 - always discover ALL executions first",
      "- NEVER fetch tcRunIDs for only some executions - get ALL of them",
      "- If there are 9 executions, you must fetch tcRunIDs for all 9, not just 2",
      "EXAMPLE WORKFLOW:",
      "User: 'Fetch all test case runs for test suite VKMCP-TS-21'",
      "Step 1: Call FETCH_EXECUTIONS_BY_TESTSUITE with tsID (resolved from VKMCP-TS-21)",
      "  Result: Found 9 executions with tsRunIDs: 2739237, 2739236, 2739235, 2739234, 2739233, 2739232, 2739231, 2739230, 2739229",
      "Step 2: Call this tool 9 times (once for each tsRunID)",
      "  Call 1: tsrunID='2739237' -> returns 54 tcRunIDs",
      "  Call 2: tsrunID='2739236' -> returns 54 tcRunIDs",
      "  ... (repeat for all 9)",
      "Step 3: Total collected: 9 executions × 54 test cases = 486 total tcRunIDs",
      "",
      "PERFORMANCE CONSIDERATIONS FOR LARGE TEST RUNS:",
      "When dealing with large numbers of test case runs (500+, 1000+), follow these guidelines:",
      "1. ALWAYS inform the user about the scale BEFORE starting operations:",
      "   Example: 'Found 9 executions with approximately 486 test case runs. This will require fetching data from all 9 executions and may take a moment.'",
      "2. For bulk status updates on 1000+ test case runs:",
      "   - NEVER attempt to update all 1000+ in a single operation",
      "   - Break into smaller batches of 10-20 test case runs per update",
      "   - Inform user: 'Found 1000 test case runs. Will process in batches of 20 to ensure reliability and performance.'",
      "   - Show progress: 'Processing batch 1/50 (20 test runs)...', 'Batch 2/50...'",
      "3. Recommended batch sizes:",
      "   - For status updates: 10-20 test case runs per batch",
      "   - For fetching data: Can handle larger batches (50-100)",
      "   - Adjust based on API response times and timeout limits",
      "4. Always provide progress updates for long-running operations:",
      "   - Before: 'Processing 1000 test runs in 50 batches of 20...'",
      "   - During: 'Completed 200/1000 test runs (10 batches)...'",
      "   - After: 'Successfully updated all 1000 test case runs.'",
      "5. Error handling for batch operations:",
      "   - If a batch fails, report which batch and continue with remaining",
      "   - Provide summary at the end: 'Completed 48/50 batches. 2 batches failed (batch 23, 45).'",
      "   - Allow user to retry failed batches specifically",
      "EXAMPLE LARGE-SCALE WORKFLOW:",
      "User: 'Update status to Failed for all test runs in VKMCP-TS-21'",
      "Step 1: Discover all executions (9 found)",
      "Step 2: Fetch all tcRunIDs (486 total)",
      "Step 3: Inform user: 'Found 486 test case runs across 9 executions. Will update in 25 batches of 20 runs each.'",
      "Step 4: Process in batches with progress updates",
      "Step 5: Report completion: 'Successfully updated all 486 test case runs to Failed status.'",
      "",
      "CRITICAL: tsrunID parameter is REQUIRED",
      "tsrunID is a STRING identifier for the test suite run execution",
      "!MOST IMPORTANT HOW TO GET tsrunID:",
      "1. Call API 'Execution/Fetch Executions' (FETCH_EXECUTIONS_BY_TESTSUITE) to get ALL available executions",
      "2. From the response, get value of following attribute -> data[<index>].tsRunID for EVERY execution",
      "3. Example: Test Suite might have multiple executions with IDs '107021', '107022', '107023', etc.",
      "4. NEVER assume there are only 2-3 executions - always fetch to discover the actual count",
      "Example:",
      "   {",
      '     tsrunID: "2362144",',
      "     start: 0,",
      "     page: 1,",
      "     limit: 25",
      "   }",
      "This ensures the tool fetches the proper execution runs data for the selected project context.",
      "SUPPORTED PARAMETERS: start, page, limit, tsrunID, filter, udfFilter, tcrUdfFilter, showTcWithDefects",
      "PAGINATION: Use start, page, and limit for result pagination",
      'PAYLOAD FORMAT: {"start": 0, "page": 1, "limit": 10, "tsrunID": "2362144"}',
      "",
      "=== TEST RUN UDF (tcrUdfFilter) — ALL 7 FIELD TYPE FORMATS ===",
      "tcrUdfFilter filters test case RUNS by Test Run UDF values (not test case UDFs — use udfFilter for those).",
      "UDF FIELD KEYS: this tool's response does not list filterable fields. Get Test Run UDF keys (fields[].name), labels and list option IDs (lookupOptions) from 'Fetch Test Run UDF Metadata'; get test case UDF keys for udfFilter from 'Fetch UDF Layout' (entityType='TC').",
      "Value is a JSON array string. Multiple conditions are combined with AND logic.",
      'Base structure: {"type":"<fieldType>", "field":"<udfFieldKey>", "value":<value> [,"comparison":"..."] [,"isCascading":true]}',
      "",
      "--- TYPE 1: list (single-select lookup / dropdown) ---",
      "Use for: single-select lookup list UDF fields (one value selected from a list).",
      "value: array of numeric list item IDs — get IDs from lookupOptions[listName] in 'Fetch Test Run UDF Metadata'.",
      'Format: {"type":"list", "field":"<fieldKey>", "value":[<id1>,<id2>]}',
      'Example: [{"type":"list","value":[5108701,5108697],"field":"8260LUP"}]',
      "Matches runs where the UDF value is ANY of the provided list item IDs (OR within the array).",
      "",
      "--- TYPE 2: list (multi-select lookup list) ---",
      "Use for: multi-select lookup list UDF fields (multiple values can be selected).",
      "Syntax identical to single-select list — same format, just the UDF field itself is multi-select.",
      'Format: {"type":"list", "field":"<fieldKey>", "value":[<id1>,<id2>]}',
      'Example: [{"type":"list","value":[5126503,5126502],"field":"PGTE_MULTILOOKUPLIST"}]',
      "Matches runs where ANY of the UDF's selected values match any of the provided IDs.",
      "",
      "--- TYPE 3: list (cascading dropdown) ---",
      "Use for: cascading dropdown UDF fields (parent-child linked dropdowns). MUST add isCascading:true.",
      'Format: {"type":"list", "field":"<fieldKey>", "value":[<id1>,<id2>], "isCascading":true}',
      'Example: [{"type":"list","value":[5126498,5126499],"field":"cascade_vK","isCascading":true}]',
      "CRITICAL: missing isCascading:true on a cascading field will cause incorrect results or API error.",
      "",
      "--- TYPE 4: string (short text) ---",
      "Use for: single-line text UDF fields.",
      "value: the string to search for (partial match / contains).",
      'Format: {"type":"string", "field":"<fieldKey>", "value":"<searchText>"}',
      'Example: [{"type":"string","field":"TRString","value":"str"}]',
      "",
      "--- TYPE 5: string (large text / rich text) ---",
      "Use for: multi-line or rich text UDF fields. Syntax is identical to short text string type.",
      'Format: {"type":"string", "field":"<fieldKey>", "value":"<searchText>"}',
      'Example: [{"type":"string","field":"vk_large_text","value":"this is large text"}]',
      "NOTE: Search is against the raw (HTML) content stored in the field; plain text search terms work fine.",
      "",
      "--- TYPE 6: date ---",
      "Use for: date picker UDF fields. REQUIRES a 'comparison' property.",
      "comparison: 'gt' = after the date (greater than), 'lt' = before the date (less than).",
      "value: date string in 'MM-DD-YYYY' format, or empty string '' to leave the bound open.",
      'Format: {"type":"date", "field":"<fieldKey>", "comparison":"gt"|"lt", "value":"MM-DD-YYYY"}',
      'Example — date range: [{"type":"date","field":"PGTE_DATEPICKER","comparison":"gt","value":"06-01-2026"},{"type":"date","field":"PGTE_DATEPICKER","comparison":"lt","value":"06-30-2026"}]',
      'Example — open-ended (no upper bound): [{"type":"date","field":"PGTE_DATEPICKER","comparison":"gt","value":"06-01-2026"}]',
      "To filter by a single date use two conditions (gt day-before AND lt day-after) or just one bound.",
      "CRITICAL: 'comparison' field is mandatory for date type — omitting it causes API error.",
      "",
      "--- TYPE 7: numeric ---",
      "Use for: number UDF fields.",
      "value: a number (integer or decimal).",
      'Format: {"type":"numeric", "field":"<fieldKey>", "value":<number>}',
      'Example: [{"type":"numeric","value":2,"field":"NB_number_TR"}]',
      "",
      "--- COMBINING MULTIPLE FILTERS ---",
      "All conditions in tcrUdfFilter array use AND logic — runs must satisfy ALL conditions.",
      "Full example (all 7 types combined):",
      "[",
      '  {"type":"list","value":[5108701,5108697],"field":"8260LUP"},',
      '  {"type":"list","value":[5126503,5126502],"field":"PGTE_MULTILOOKUPLIST"},',
      '  {"type":"list","value":[5126498,5126499],"field":"cascade_vK","isCascading":true},',
      '  {"type":"string","field":"TRString","value":"str"},',
      '  {"type":"string","field":"vk_large_text","value":"large text"},',
      '  {"type":"date","field":"PGTE_DATEPICKER","comparison":"gt","value":"06-01-2026"},',
      '  {"type":"date","field":"PGTE_DATEPICKER","comparison":"lt","value":"06-30-2026"},',
      '  {"type":"numeric","value":2,"field":"NB_number_TR"}',
      "]",
      "--- FILTER PARAMETER SUMMARY ---",
      "tcrUdfFilter: filter by Test Run UDF fields (this section)",
      "udfFilter: filter by Test Case UDF fields (different from test run UDFs)",
      "filter: filter by standard execution fields (runStatus, executedBy, etc.)",
      "All three can be combined in a single request — they are independently applied with AND logic.",
      "",
      "hasTcRunUdf FLAG — IMPORTANT:",
      "The response contains a 'hasTcRunUdf' boolean flag at the top level.",
      "hasTcRunUdf: true  → Project has Test Run UDFs configured; each record includes 'testRunUdfs' object.",
      "hasTcRunUdf: false → Project has NO Test Run UDFs configured.",
      "  When hasTcRunUdf is false, the response includes a 'testRunUdfNote' with a professional explanation.",
      "  Inform the user: 'No Test Run UDFs are configured for this project. Contact a project administrator to set up Test Run UDF fields.'",
      "NEVER attempt to read testRunUdfs from records when hasTcRunUdf is false — the field will not be present.",
      "",
      "TEST RUN UDF RESPONSE (testRunUdfs):",
      "When the API returns Test Run UDF data, each row will include a 'testRunUdfs' object.",
      "This is a key-value map of UDF field keys to their values, parsed from the API's 'udfjson' field.",
      "HTML is stripped from rich text (large text) UDF fields for readable LLM output.",
      "Example testRunUdfs in response:",
      "  testRunUdfs: {",
      '    "8260LUP": "l1",',
      '    "look_554": "99",',
      '    "cascade_vK": {"child": "aa", "parent": "abc"},',
      '    "dateNJ": "06-02-2026",',
      '    "NB_Multilppup_TR": ["ahd"],',
      '    "Jal_Largetext": "asdef asdfads asdfasf asdf asdf asfd a sdfa"',
      "  }",
      "Use pagination for large result sets (start, page, limit parameters)",
      "This tool is essential for detailed test execution analysis and reporting",
      "Critical for monitoring individual test case execution performance and UDF values",
      "Use for compliance reporting and execution audit trails",
      "Essential for test execution quality assurance and trend analysis",
    ],
    outputDescription:
      "JSON object with test case runs array. Each row ALWAYS contains these mandatory identification fields: " +
      "'entityKey' (Test Case Key, e.g. 'MAC-TC-123'), 'summary' (Test Case Summary/name), " +
      "'latestVersion' (Executed Version, e.g. 'v1', 'v2'), " +
      "'runStatus' (Execution Status label, e.g. 'Passed', 'Failed', 'Not Run'), 'runStatusID' (numeric status ID), " +
      "'tcRunID' (numeric Test Run ID), " +
      "'linkedDfCount' (defects/issues linked to the test case run itself) and 'linkedStepDfCount' (defects/issues linked to that run's test step executions) — " +
      "these are TWO SEPARATE counts and must always be reported separately when linked defects are asked about, " +
      "and 'testRunUdfs' (object with Test Run UDF field keys mapped to their values, parsed from the raw 'udfjson' field; HTML stripped from rich text). " +
      "UDF values can also be fetched in enriched form via FETCH_TEST_RUN_UDF_VALUES or field metadata via FETCH_TEST_RUN_UDF_METADATA. " +
      "The top-level response includes 'hasTcRunUdf' (boolean), 'total' (count), and pagination metadata.",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Bulk Update Test Case Execution Status",
    toolset: "Test Suites",
    summary:
      "Update execution status for individual or multiple test case runs in bulk, enforcing mandatory Test Run UDFs",
    handler: QMetryToolsHandlers.BULK_UPDATE_EXECUTION_STATUS,
    inputSchema: BulkUpdateExecutionStatusArgsSchema,
    purpose:
      "Update the execution status (Pass, Fail, Blocked, Not Run, WIP, etc.) for one or more test case runs. " +
      "This tool enables both single and bulk status updates for test executions, providing flexibility for " +
      "manual test execution management, automated test result updates, and test execution tracking. " +
      "Essential for maintaining accurate test execution records and execution status reporting. " +
      "For TCR updates, the status is only changed when every target run has all mandatory Test Run UDFs populated; " +
      "missing values can be supplied per run via 'udfValuesByRun' and are written before the status update.",
    useCases: [
      "Update single test case run status to Pass, Fail, Blocked, or Not Run",
      "Bulk update multiple test case run statuses in a single operation",
      "Mark all selected test case runs as Not Run for re-execution",
      "Update execution status after manual test execution",
      "Set execution status based on automated test results",
      "Update test execution status across different test environments",
      "Track test execution progress and completion",
      "Manage test execution status for compliance and reporting",
      "Fill mandatory Test Run UDFs per run and update the execution status in one call",
    ],
    examples: [
      {
        description:
          "Update single test case run status to Failed (single execution)",
        parameters: {
          projectKey: "MAC",
          entityIDs: "66095087",
          entityType: "TCR",
          qmTsRunId: "2720260",
          runStatusID: 123266,
          isBulkOperation: false,
        },
        expectedOutput:
          "Test case run 66095087 status updated to Failed successfully",
      },
      {
        description:
          "Bulk update two test case runs to Pass status (bulk execution)",
        parameters: {
          projectKey: "MAC",
          entityIDs: "66095069,66095075",
          entityType: "TCR",
          qmTsRunId: "2720260",
          runStatusID: 123268,
          isBulkOperation: true,
          comments: "All test cases passed successfully",
        },
        expectedOutput:
          "Test case runs 66095069 and 66095075 updated to Pass status successfully",
      },
      {
        description:
          "Bulk update all selected test case runs to Not Run status",
        parameters: {
          projectKey: "MAC",
          entityIDs:
            "66095069,66095075,66095081,66095087,66095093,66095099,66095105",
          entityType: "TCR",
          qmTsRunId: "2720260",
          runStatusID: 123269,
          isBulkOperation: true,
        },
        expectedOutput:
          "7 test case runs updated to Not Run status successfully for re-execution",
      },
      {
        description: "Update test case run with build/drop information",
        parameters: {
          projectKey: "MAC",
          entityIDs: "66095087",
          entityType: "TCR",
          qmTsRunId: "2720260",
          runStatusID: 123266,
          dropID: 947,
          isBulkOperation: false,
        },
        expectedOutput:
          "Test case run updated with execution status and build information",
      },
      {
        description:
          "Update automated test execution status with automation flag",
        parameters: {
          projectKey: "MAC",
          entityIDs: "66095069,66095075",
          entityType: "TCR",
          qmTsRunId: "2720260",
          runStatusID: 123268,
          isAutoExecuted: "1",
          isBulkOperation: true,
          comments: "Automated test execution completed",
        },
        expectedOutput:
          "Automated test case runs updated to Pass status with automation flag",
      },
      {
        description:
          "Update test case run status with Part 11 Compliance authentication",
        parameters: {
          projectKey: "MAC",
          entityIDs: "66095087",
          entityType: "TCR",
          qmTsRunId: "2720260",
          runStatusID: 123266,
          username: "test.user",
          password: "password",
          isBulkOperation: false,
        },
        expectedOutput:
          "Test case run status updated with Part 11 Compliance authentication",
      },
      {
        description:
          "Update ALL executions of test suite VKMC-TS-20 to Failed (MULTI-CALL OPERATION)",
        parameters: {
          projectKey: "MAC",
          entityIDs: "66341841,66342887,66342893,66342899",
          entityType: "TCR",
          qmTsRunId: "2733104",
          runStatusID: 123269,
          isBulkOperation: true,
        },
        expectedOutput:
          "Execution 1/4 updated. The MCP Agent will automatically repeat this operation for executions 2733205, 2733306, and 2733407 using their corresponding entityIDs.",
      },
      {
        description:
          "Retry after MANDATORY_TEST_RUN_UDF_MISSING: fill mandatory Test Run UDF 'test_env' per run, then mark both runs Passed",
        parameters: {
          projectKey: "MAC",
          entityIDs: "66095069,66095075",
          entityType: "TCR",
          qmTsRunId: "2720260",
          runStatusID: 123268,
          isBulkOperation: true,
          udfValuesByRun: {
            "66095069": { test_env: { value: "QA" } },
            "66095075": { test_env: { value: "UAT" } },
          },
        },
        expectedOutput:
          "{ success: true, udfUpdates: [{ tcRunIDs: [66095069], ... }, { tcRunIDs: [66095075], ... }], statusUpdate: {...} }",
      },
    ],
    hints: [
      "CRITICAL: entityIDs, entityType, qmTsRunId, and runStatusID are REQUIRED parameters",
      "",
      "MANDATORY TEST RUN UDF GATE (entityType 'TCR', applies to EVERY target status including Not Run):",
      "- Before updating, the tool checks each run's Test Run UDFs; fields with allowBlank=false are mandatory.",
      "- If ANY run is missing a mandatory value, NOTHING is updated and the tool returns code 'MANDATORY_TEST_RUN_UDF_MISSING' with runsMissingFields[{ tcRunID, entityKey, missingFields[{ name, label, fieldID, fieldType, listName? }] }].",
      "- On that response: show the missing fields per run to the user, ask for the values (never invent them), then call this tool again with the same arguments plus 'udfValuesByRun'.",
      "- 'udfValuesByRun' format: { '<tcRunID>': { '<udf name>': { value } } }. Keys are tcRunIDs from entityIDs; inner keys are the UDF 'name' (not the 'FLD.' fieldKey). fieldID is optional (auto-filled).",
      "- Value formats: DATETIMEPICKER 'MM-DD-YYYY'; LOOKUPLIST option id (from lookupOptions[listName][].id); MULTILOOKUPLIST array of ids; CASCADINGLIST { parent, child }.",
      "- Supplied UDF values are written first (Bulk Update Test Run UDFs), then the status is updated. Non-mandatory UDFs can also be set this way.",
      "- entityType 'TCSR' (step runs) skips the gate; 'udfValuesByRun' is rejected for TCSR.",
      "",
      "CRITICAL - ALWAYS FETCH STATUS IDs WITH 'Fetch Execution Statuses':",
      "NEVER use hardcoded or memorized status IDs. Status IDs are PROJECT-SPECIFIC and must be fetched dynamically.",
      "MANDATORY WORKFLOW BEFORE USING runStatusID:",
      "1. Call 'Fetch Execution Statuses' with the same projectKey used for this call",
      "2. Match the desired status NAME against each status's 'displayName' (case-insensitive)",
      "3. Use the matching status's 'id' in the runStatusID parameter",
      "",
      "EXAMPLE STATUS ID RESOLUTION:",
      "User says: 'Update status to Failed'",
      "Step 1: Call 'Fetch Execution Statuses' → array of statuses",
      "Step 2: Find status where displayName='Failed' → Extract its id property",
      "Step 3: Use that id as runStatusID (e.g., 123269 for 'Failed')",
      "",
      "COMMON STATUS NAMES (IDs vary by project - MUST VALIDATE):",
      "- 'Passed' / 'Pass' - Test case executed successfully",
      "- 'Failed' / 'Fail' - Test case failed with errors",
      "- 'Blocked' - Test case cannot be executed due to blockers",
      "- 'Not Run' - Test case not yet executed or needs re-execution",
      "- 'WIP' / 'Work In Progress' - Test case execution in progress",
      "- 'Not Applicable' - Test case not applicable for this execution",
      "",
      "WHY THIS IS CRITICAL:",
      "- Status IDs are assigned per QMetry project and are NOT universal",
      "- Using wrong status ID will update tests with incorrect status",
      "- Example: ID 123268 might be 'Blocked' in one project but 'Passed' in another",
      "- 'Fetch Execution Statuses' is the AUTHORITATIVE source for all status mappings",
      "",
      "HOW TO GET entityIDs (Test Case Run IDs):",
      "1. Call API 'Execution/Fetch Testcase Run ID' (FETCH_TESTCASE_RUNS_BY_TESTSUITE_RUN tool)",
      "2. From the response, get value of following attribute -> data[<index>].tcRunID",
      "3. Example: Single ID '66095087' or Multiple IDs '66095069,66095075,66095081'",
      "4. For bulk operations, provide comma-separated IDs without spaces",
      "HOW TO GET qmTsRunId (Test Suite Run ID):",
      "1. Call API 'Execution/Fetch Executions' (FETCH_EXECUTIONS_BY_TESTSUITE tool)",
      "2. From the response, get value of following attribute -> data[<index>].tsRunID",
      "3. Example: Test Suite Run ID might be '2720260'",
      "HOW TO GET runStatusID (Execution Status ID) - DETAILED PROCESS:",
      "1. Call 'Fetch Execution Statuses' with projectKey",
      "2. Search for the status whose displayName matches your desired status (case-insensitive)",
      "3. Extract the 'id' property from the matching status object",
      "4. NEVER use example IDs from documentation - they are project-specific",
      "",
      "EXAMPLE 'Fetch Execution Statuses' RESPONSE:",
      "[",
      "  { id: 123266, name: 'passed', displayName: 'Passed' },",
      "  { id: 123269, name: 'failed', displayName: 'Failed' },",
      "  { id: 123268, name: 'blocked', displayName: 'Blocked' },",
      "  { id: 123270, name: 'notrun', displayName: 'Not Run', isDefault: true },",
      "  { id: 123267, name: 'empty', displayName: 'Not Applicable' }",
      "]",
      "Note: Above IDs are EXAMPLES ONLY - fetch actual IDs from your project",
      "HOW TO GET dropID (Build/Drop ID) - OPTIONAL:",
      "1. Call 'Fetch Builds' with the same projectKey",
      "2. From the response, use data[<index>].buildId as the dropID",
      "3. Example: Build/Drop ID might be 947",
      "ENTITY TYPES:",
      "- 'TCR' = Test Case Run (most common use case)",
      "- 'TCSR' = Test Case Step Run (for step-level execution updates)",
      "BULK OPERATION FLAG:",
      "- isBulkOperation=false: Single test case run update (one entityID)",
      "- isBulkOperation=true: Multiple test case runs update (comma-separated entityIDs)",
      "- Auto-detected: If entityIDs contains comma, defaults to true; otherwise false",
      "AUTOMATION FLAG (isAutoExecuted) - OPTIONAL:",
      "- '1' = Automated execution (test run by automation framework)",
      "- '0' = Manual execution (test run by human tester)",
      "- Used for execution tracking and reporting purposes",
      "PART 11 COMPLIANCE (username & password) - CONDITIONAL:",
      "- Required ONLY if Part 11 Compliance is active in your QMetry instance",
      "- Used for regulatory compliance and audit trail purposes",
      "- Not needed for standard QMetry installations",
      "COMMENTS FIELD - OPTIONAL:",
      "- Add execution notes, failure reasons, or status change context",
      "- Useful for tracking why status was changed",
      "- Appears in execution history and audit logs",
      "COMMON EXECUTION STATUS NAMES:",
      "- Pass: Test case executed successfully",
      "- Fail: Test case failed with errors",
      "- Blocked: Test case cannot be executed due to blockers",
      "- Not Run: Test case not yet executed or needs re-execution",
      "- WIP: Work In Progress - test case execution in progress",
      "WORKFLOW FOR USER PROMPTS:",
      "1. If user says 'execute test case run by id to failed' or 'update status to fail':",
      "   - Fetch test case runs to get tcRunID (entityIDs)",
      "   - Call 'Fetch Execution Statuses' to get the 'Failed' status ID (runStatusID)",
      "   - Set isBulkOperation=false for single ID",
      "2. If user says 'bulk update test case run status to pass' or 'update all to passed':",
      "   - Fetch test case runs to get multiple tcRunIDs",
      "   - Call 'Fetch Execution Statuses' to get the 'Passed' status ID",
      "   - Set isBulkOperation=true",
      "   - Join multiple IDs with commas (no spaces)",
      "3. If user says 'execute status to not run of given test case run ids':",
      "   - Use provided IDs or fetch if needed",
      "   - Call 'Fetch Execution Statuses' to get the 'Not Run' status ID",
      "   - Set isBulkOperation based on ID count",
      "4. If the user requests updating status for ALL executions of a test suite, the agent must:",
      "   1. Call FETCH_EXECUTIONS_BY_TESTSUITE to get all qmTsRunIds.",
      "   2. For each qmTsRunId:",
      "      - Call FETCH_TESTCASE_RUNS_BY_TESTSUITE_RUN to get tcRunID (entityIDs)",
      "      - Call 'Fetch Execution Statuses' to get the 'Failed' status ID (runStatusID)",
      "      - Call BULK_UPDATE_EXECUTION_STATUS with the corresponding qmTsRunId + tcRunID + desired runStatusID",
      "   3. Repeat until all executions are updated.",
      "   This tool is intended to be invoked multiple times in sequence for multi-execution updates.",
      "FIELD MAPPING CRITICAL NOTES:",
      "- entityIDs must be comma-separated STRING (e.g., '66095069,66095075')",
      "- qmTsRunId must be STRING format (e.g., '2720260')",
      "- runStatusID must be NUMERIC (e.g., 123268)",
      "- dropID can be numeric or string (flexible)",
      "API ENDPOINT: PUT /rest/execution/runstatus/bulkupdate",
      "This tool is essential for test execution management and status tracking",
      "Critical for maintaining accurate test execution records and reporting",
      "Use for manual test execution updates and automated test result integration",
      "Essential for test execution audit trails and compliance requirements",
    ],
    outputDescription:
      "On success: { success: true, udfUpdates: [{ tcRunIDs, response }], statusUpdate: <API response> }. " +
      "When mandatory Test Run UDFs are missing: { success: false, code: 'MANDATORY_TEST_RUN_UDF_MISSING', statusUpdated: false, runsMissingFields, lookupOptions?, _note }.",
    readOnly: false,
    idempotent: false,
  },
  {
    title: "Fetch Test Suite Details",
    toolset: "Test Suites",
    summary:
      "Fetch full detail data for a QMetry test suite including UDF field values",
    handler: QMetryToolsHandlers.FETCH_TEST_SUITE_DETAILS,
    inputSchema: FetchTestSuiteDetailsArgsSchema,
    purpose:
      "Get complete details of one test suite, including its description and every UDF value. To read a few UDFs of many test suites, use 'Fetch Test Suites' with fields instead.",
    useCases: [
      "Get UDF field values for a specific test suite",
      "Retrieve full test suite metadata including custom fields",
      "Inspect test suite details before updating UDF values",
    ],
    examples: [
      {
        description: "Fetch details for test suite with ID 142013",
        parameters: { projectKey: "MAC", id: 142013 },
        expectedOutput:
          "Full test suite detail object with UDFTypeData, UDF field values, and metadata",
      },
    ],
    outputDescription:
      "JSON object with full test suite details including UDFTypeData map and all UDF field values",
    readOnly: true,
    idempotent: true,
  },
];
