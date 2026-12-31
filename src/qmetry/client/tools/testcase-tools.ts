import { QMetryToolsHandlers } from "../../config/constants";
import {
  CreateTestCaseArgsSchema,
  LinkReleaseCycleWithTestCaseArgsSchema,
  LinkTestcaseToIssuesArgsSchema,
  TestCaseDetailsArgsSchema,
  TestCaseExecutionsArgsSchema,
  TestCaseListArgsSchema,
  TestCaseStepsArgsSchema,
  TestCaseStepsWithUdfArgsSchema,
  TestCaseVersionDetailsArgsSchema,
  UpdateTestCaseArgsSchema,
} from "../../types/common";
import {
  DATE_FIELD_HINTS,
  namedFieldHints,
  udfUpdateHints,
  updateMandatoryFieldHints,
} from "./shared-hints";
import type { QMetryToolParams } from "./types";

export const TESTCASE_TOOLS: QMetryToolParams[] = [
  {
    title: "Create Test Case",
    toolset: "Test Cases",
    summary:
      "Create a new test case in QMetry with steps, metadata (priority, owner, state, type, labels), release/cycle mapping and UDF values. To change an existing test case, use 'Update Test Case'.",
    handler: QMetryToolsHandlers.CREATE_TEST_CASE,
    inputSchema: CreateTestCaseArgsSchema,
    purpose:
      "Create a test case in QMetry, including steps, custom fields, and release/cycle mapping. " +
      "Before creating, the server fetches the test case UDF layout itself, fills every configured default value (test case and step UDF defaults) " +
      "for fields left empty, sets the first non-archived state if testCaseState is omitted, converts date UDFs to the project's format, " +
      "and stops without creating anything if a mandatory UDF or mandatory step UDF still has no value. tcFolderID defaults to the root test case folder. " +
      "Steps are included unless the user explicitly asks for none (then skipSteps: true).",

    useCases: [
      "Create a test case from just a name, with steps generated from context",
      "Create a test case with the user's own steps, including step UDFs",
      "Set priority, owner, state, type, testing type, labels and estimated time",
      "Map the new test case to releases and cycles in the same call",
      "Create a test case in a specific folder using tcFolderID",
    ],
    examples: [
      {
        description:
          "MOST COMMON: User provides only a name — steps are auto-generated from context.",
        parameters: {
          projectKey: "MAC",
          name: "Login Test Case",
          steps: [
            { orderId: 1, description: "Navigate to the login page" },
            { orderId: 2, description: "Enter valid username and password" },
            { orderId: 3, description: "Click the Login button" },
            {
              orderId: 4,
              description: "Verify successful login and dashboard is shown",
            },
          ],
        },
        expectedOutput:
          "Test case created with auto-generated steps inferred from the test case name 'Login Test Case'.",
      },
      {
        description:
          "User explicitly asked for steps — 'create test case with step 1 - Go to login page, step 2 - enter credentials'",
        parameters: {
          projectKey: "MAC",
          tcFolderID: "102653",
          name: "Login Flow Test",
          steps: [
            {
              orderId: 1,
              description: "Go to login page",
            },
            {
              orderId: 2,
              description: "Enter credentials",
            },
          ],
        },
        expectedOutput:
          "Test case created with 2 steps because user explicitly mentioned steps in prompt.",
      },
      {
        description:
          "User provided steps with full metadata and a release/cycle mapping",
        parameters: {
          projectKey: "MAC",
          tcFolderID: "102653",
          name: "Test Case 1",
          steps: [
            {
              orderId: 1,
              description: "First Step",
              inputData: "First Data",
              expectedOutcome: "First Outcome",
              UDF: {
                customField1: "Custom Field Data A",
                customField2: "Custom Field Data B",
              },
            },
          ],
          priority: 2025268,
          component: [2025328],
          testcaseOwner: 1467,
          testCaseState: 2025271,
          testCaseType: 2025282,
          estimatedTime: 10,
          description: "Description",
          testingType: 2025275,
          associateRelCyc: true,
          releaseCycleMapping: [
            {
              release: 14239,
              cycle: [21395],
              version: 1,
            },
          ],
        },
        expectedOutput:
          "Test case created with steps because user explicitly requested steps. All metadata populated.",
      },
      {
        description:
          "User explicitly says no steps — 'create a test case without any steps'",
        parameters: {
          projectKey: "MAC",
          name: "Login Test Case",
          skipSteps: true,
        },
        expectedOutput:
          "Test case created with no steps because user explicitly asked to skip them.",
      },
    ],
    hints: [
      "STEPS RULE: include 'steps' unless the user explicitly says not to (e.g. 'no steps', 'without steps', 'skip steps'). If the user gave steps ('step 1 - …, step 2 - …'), parse each into { orderId, description, inputData?, expectedOutcome? } with orderId counting up from 1. If the user didn't mention steps, generate 2-5 realistic steps from the name, description and context. If the user said no steps, set skipSteps: true and omit 'steps'. Never send steps: [].",
      "DEFAULTS AND MANDATORY FIELDS ARE HANDLED BY THE SERVER: before creating, this tool fetches the test case layout (entityType='TC', pageName='ADD'), fills every configured default value (including step UDF defaults) for fields you left out, sets the first non-archived testCaseState if none is given, and checks mandatory UDFs and mandatory step UDFs. Don't call 'Fetch UDF Layout' just to apply defaults.",
      "Call 'Fetch UDF Layout' (entityType='TC', pageName='ADD') only when the user gives UDF or step UDF values (to get field names, list option IDs and stepFields[].projectUserFieldID) or after a missing-mandatory-fields error.",
      "MANDATORY FIELDS WITHOUT A DEFAULT: if a mandatory field (test case UDF, system field, or step UDF) has no configured default and the user hasn't given a value, ask the user for it, then create. Never fill it with a placeholder or made-up value.",
      "MISSING MANDATORY FIELDS: if the tool returns code 'PREFLIGHT.MANDATORY_UDF_MISSING' or 'PREFLIGHT.MANDATORY_STEP_UDF_MISSING' (nothing was created; missingFields lists them, with the step orderId for step fields) or QMetry returns 'CO.MANDATORY_FIELDS_MISSING' with a MISSING_FIELDS list, match each label to fields[].label, stepFields[].label or systemFields[].label from 'Fetch UDF Layout', ask the user for those values, then retry with them added. QMetry sometimes enforces fields whose isMandatory is false, so trust the error over the flag.",
      "NAMES TO IDS: system field IDs come from 'Fetch Custom Lists' (see each field's description). If a name the user gave isn't in the list, call 'Fetch Custom Lists' again (the value may have just been added in the QMetry UI). If it's still missing, leave that field out and tell the user, e.g. 'Test case created without priority, as given priority is not available in the current project.'",
      "SUB-FOLDERS: project info only has the root folder ID (projectInfo.rootFolders.TC.id), which tcFolderID defaults to. If the user names a sub-folder and didn't give its numeric ID, ask them for it (it's in the QMetry URL as folderId=XXXXX). Never fall back to the root folder when the user named a sub-folder.",
      "RELEASE/CYCLE: when the user wants the new test case linked to a release or cycle, do it in THIS call: associateRelCyc: true and releaseCycleMapping: [{ release: <releaseId>, cycle: [<cycleId>], version: 1 }], with both IDs from the cycle's row in 'Fetch Cycles' (releaseName and filter.name). Don't create first and then call 'Link Release Cycle with Test Case'; that tool is only for test cases that existed before this request. If the release or cycle isn't found, omit the mapping and say: 'Test case created without release/cycle association, as given release/cycle is not available in the current project.'",
      "estimatedTime is in SECONDS (3600 = 1 hour), not minutes.",
      "UDF VALUES go in udfFields as { fieldName: value }: LOOKUPLIST → one ID from listOptions[field.listName][].id; MULTILOOKUPLIST → array of IDs; CASCADINGLIST → { parent, child } (you must call 'Fetch Cascade Child Values' for the child ID); STRING/LARGETEXT/NUMBER → value as is.",
      "If listOptions[field.listName] is empty after 'Fetch UDF Layout', ask the user for the option ID from the QMetry UI. Never guess numeric IDs.",
      "STEP CASCADINGLIST UDFs need THREE keys in the step's UDF (fieldName, fieldName_value, fieldName_selectedList), exactly as described on steps[].UDF. The API silently drops step cascade data if _value or _selectedList is missing. Get labels from 'Fetch Cascade Child Values' and udfmID from stepFields[].projectUserFieldID.",
      "DATES: send DATETIMEPICKER values (udfFields and step UDFs) as ISO 'YYYY-MM-DD' (user says '25 Dec 2024' → '2024-12-25'). The server converts them to the project's date format, so don't call 'Fetch QMetry Project Info' just for the date format.",
    ],
    outputDescription:
      "JSON object containing the new test case ID, summary, and creation metadata.",
    readOnly: false,
    idempotent: false,
  },
  {
    title: "Update Test Case",
    toolset: "Test Cases",
    summary:
      "Update an existing QMetry test case version in place, or create a NEW version of it (withVersion=true), by tcID and tcVersionID. " +
      "Edits metadata, custom fields and steps (update, add, remove). Use 'Create Test Case' for a brand-new test case.",
    handler: QMetryToolsHandlers.UPDATE_TEST_CASE,
    inputSchema: UpdateTestCaseArgsSchema,
    purpose:
      "Update a QMetry test case's metadata, custom fields or steps, or create a new version of it. " +
      "Only fields provided are changed.",
    useCases: [
      "Change summary, priority, owner, state, type, component, description or estimated time",
      "Edit, add or remove test steps",
      "Update only metadata without touching steps (updateOnlyMetadata=true)",
      "Create a new version of a test case (withVersion=true)",
      "Update custom field (UDF) values",
    ],
    examples: [
      {
        description: "Update the summary of the existing version",
        parameters: {
          projectKey: "MAC",
          tcID: 4519260,
          tcVersionID: 5448492,
          name: "MAC Test11",
        },
        expectedOutput:
          "Summary updated on the same version; no new version created.",
      },
      {
        description: "Update priority and owner of the existing version",
        parameters: {
          projectKey: "MAC",
          tcID: 4519260,
          tcVersionID: 5448492,
          priority: 505015,
          testcaseOwner: 6963,
        },
        expectedOutput: "Priority and owner updated on the same version.",
      },
      {
        description:
          "Create a NEW VERSION (v1 → v2) with updated summary and description",
        parameters: {
          projectKey: "MAC",
          tcID: 4572654,
          tcVersionID: 5514384,
          tcVersion: 1,
          name: "Add two numbers 2 v2",
          description: "Test Description version 2",
          withVersion: true,
          versionComment: "version 2 comment add",
          notruncurrent: true,
          notrunall: true,
        },
        expectedOutput:
          "Version 2 created with the new summary and description; version 1 unchanged. Response carries the new tcVersionID.",
      },
      {
        description:
          "Edit step 2 (keeps its tcStepID), add one new step, and remove step 1 (existing version)",
        parameters: {
          projectKey: "MAC",
          tcID: 4519260,
          tcVersionID: 5448492,
          steps: [
            {
              orderId: 1,
              description: "Step 22",
              inputData: "Input 22",
              expectedOutcome: "Outcome 22",
              tcStepID: 3014032,
            },
            {
              orderId: 2,
              description: "Step3",
              inputData: "Input 3",
              expectedOutcome: "Outcome 3",
            },
          ],
          removeSteps: [
            {
              tcID: 4519260,
              projectID: 2355,
              tcStepID: 3014031,
              tcVersionID: 5448492,
              tcVersion: 1,
              tcsAttCount: 0,
              orderId: 1,
              description: "Step 1",
              tcsIsShared: false,
              tcsIsParameterized: false,
            },
          ],
          isStepUpdated: true,
        },
        expectedOutput:
          "Step with tcStepID 3014032 edited in place, 'Step3' added, step 3014031 removed. 2 steps remain.",
      },
      {
        description: "Update only metadata, leaving steps untouched",
        parameters: {
          projectKey: "MAC",
          tcID: 4519260,
          tcVersionID: 5448492,
          updateOnlyMetadata: true,
          name: "New Name",
        },
        expectedOutput: "Name updated; steps unchanged.",
      },
      {
        description:
          "Create version 3 from version 2, keeping two steps and adding one (TC.VERSION_NOT_SYNCED retry shape)",
        parameters: {
          projectKey: "MAC",
          tcID: 4594145,
          tcVersionID: 5536706,
          tcVersion: 2,
          name: "Mock Test Case - E-commerce Checkout Flow - v3",
          steps: [
            {
              orderId: 1,
              description: "Open browser and navigate to e-commerce website",
              expectedOutcome: "Homepage loads successfully",
              inputData: "URL: https://example-shop.com",
              tcStepID: 38129471,
            },
            {
              orderId: 2,
              description: "Search for product",
              expectedOutcome: "Search results display relevant products",
              inputData: "Search term: 'wireless headphones'",
              tcStepID: 38129475,
            },
            {
              orderId: 3,
              description: "Verify order confirmation email received",
              expectedOutcome: "Email with order details received",
              inputData: "Check email account",
            },
          ],
          withVersion: true,
          versionComment: "Auto-created version due to test suite association",
          notrunall: false,
          notruncurrent: false,
          scope: "project",
        },
        expectedOutput:
          "Version 3 created with 3 steps (2 kept by tcStepID, 1 new). Response shows tcVersion 3 and a new tcVersionID.",
      },
    ],
    hints: [
      "IDs: tcID = test case ID (same for every version); tcVersionID = numeric ID of the version you edit or copy from; tcVersion = version NUMBER (1, 2, 3) and is sent only with withVersion=true. Never mix up tcVersionID and tcVersion.",
      "For an entityKey (e.g. MAC-TC-1684), first call 'Fetch Test Cases' with filter.entityKey to get tcID and tcVersionID.",
      "MODE — UPDATE EXISTING VERSION (default): user says 'update', 'change', 'modify version X' without asking for a new version. Send tcID + tcVersionID of that version; do NOT send withVersion, tcVersion or versionComment.",
      "MODE — CREATE NEW VERSION: user asks for a 'new version' / 'version 2'. Send tcID, tcVersionID of the source version, tcVersion = the LATEST existing version number (only v1 → 1 creates v2; v1+v2 → 2 creates v3), withVersion=true, and preferably versionComment. notruncurrent/notrunall default to true; use false only in the TC.VERSION_NOT_SYNCED retry. The new version inherits every field you do not send.",
      "If the mode is ambiguous, ask: 'Do you want to create a new version or update the existing version?'",
      "This tool cannot change a test case's releases/cycles — use 'Link Release Cycle with Test Case'.",
      ...updateMandatoryFieldHints("TC", "Fetch Test Case Details"),
      ...namedFieldHints(
        "TC",
        "priority→priority, component→component (array), owner→testcaseOwner via customListObjs.owner ('Fetch QMetry Project Info'), state→testCaseState, type→testCaseType, testingType→testingType",
      ),
      "STEPS — tcStepID decides everything: a step WITH tcStepID updates that existing step in place; a step WITHOUT tcStepID is ADDED as a new step. Omitting tcStepID on an existing step DUPLICATES it.",
      "STEPS WORKFLOW: (1) call 'Fetch Test Case Steps' to get every step's tcStepID; (2) put steps to keep or edit in steps[] WITH their tcStepID; (3) put new steps in steps[] WITHOUT tcStepID; (4) put each step to delete in removeSteps[] as the FULL step object from 'Fetch Test Case Steps' (tcID, projectID, tcStepID, tcVersionID, tcVersion, tcsAttCount, orderId, description, tcsIsShared, tcsIsParameterized); (5) set isStepUpdated: true; (6) keep orderId sequential.",
      "Touch ONLY the steps the user asked about — never invent extra or 'helpful' steps. 'Add 1 step' → exactly one new step; 'remove step 3' → that step in removeSteps and no replacement; 'update step 2' → same step count with step 2's tcStepID kept. Before sending, check the step count matches the request; if unsure, ask.",
      "When the user lists steps in prose ('step 1 - Go to login page, step 2 - …'), map each to { orderId, description, inputData?, expectedOutcome? } with orderId incrementing from 1.",
      "Metadata-only changes: set updateOnlyMetadata: true and send no steps/removeSteps.",
      "STEP UDFs: use the stepFields names from 'Fetch UDF Layout' in each step's 'UDF' object; for MULTILOOKUPLIST step UDFs use { ADD: [id1, id2], REMOVE: [id3] }.",
      "TC.VERSION_NOT_SYNCED ('This Test Case has been associated. Create a new version to save modifications.'): the test case is linked to test suites or has executions, so in-place step edits are blocked. Retry automatically without asking the user: call 'Fetch Test Case Details' to get the LATEST tcVersion, then resend the SAME tcID, tcVersionID and steps[] plus withVersion: true, tcVersion: <latest>, notrunall: false, notruncurrent: false, scope: 'project', versionComment: 'Auto-created version due to test suite association', and WITHOUT isStepUpdated. Report the new tcVersionID to the user. Any other error: report it and stop.",
      "estimatedTime is in seconds (preferred); executionMinutes is a legacy field in minutes. folderPath is a string path and is inherited from the source version on version creation.",
      ...DATE_FIELD_HINTS,
      ...udfUpdateHints("TC", "custom_text", 1001),
    ],
    outputDescription:
      "JSON object with the test case ID, version ID and summary. With withVersion=true it includes the new version number and new tcVersionID; " +
      "otherwise it confirms the updated fields. On a mandatory-field refusal: { success: false, code: 'PREFLIGHT.MANDATORY_FIELDS_EMPTY_ON_UPDATE', missingFields }.",
    readOnly: false,
    destructive: true,
    idempotent: false,
  },
  {
    title: "Fetch Test Cases",
    toolset: "Test Cases",
    summary:
      "List or search the test cases of a QMetry project, one page at a time, or look up test cases by key",
    handler: QMetryToolsHandlers.FETCH_TEST_CASES,
    inputSchema: TestCaseListArgsSchema,
    purpose:
      "Find test cases by key, summary, priority, state, owner, folder, date or custom field, and get the tcID and tcVersionID other tools need. " +
      "For the test cases of one test suite or requirement use 'Fetch Test Cases Linked to Test Suite' or 'Fetch Test Cases Linked to Requirement'.",
    useCases: [
      "Resolve test case keys to tcID and tcVersionID",
      "List a project's or folder's test cases",
      "Find test cases by priority, state, type, label, owner, creator, date or words in the summary",
      "Read or filter by custom field values across many test cases",
      "Find archived test cases",
    ],
    examples: [
      {
        description: "List the project's active test cases",
        parameters: { projectKey: "MAC" },
        expectedOutput:
          "First 10 active test cases, oldest first, with the default fields and pagination",
      },
      {
        description: "Resolve test case keys to IDs",
        parameters: {
          projectKey: "MAC",
          filter: { entityKey: ["MAC-TC-1684", "MAC-TC-1685"] },
        },
        expectedOutput: "Both test cases with tcID and tcVersionID",
      },
      {
        description:
          "Major or critical test cases with the word 'login', created in December 2026",
        parameters: {
          projectKey: "MAC",
          filter: {
            priority: ["Major", "Critical"],
            summary: "login",
            createdDate: { from: "2026-12-01", to: "2026-12-31" },
          },
        },
        expectedOutput: "Active test cases matching all three filters",
      },
      {
        description: "Get the following page",
        parameters: {
          projectKey: "MAC",
          next: "<pagination.next of the previous response>",
          limit: 10,
        },
        expectedOutput: "The next 10 test cases, with the first call's filter",
      },
      {
        description: "Test cases of a folder and its subfolders",
        parameters: {
          projectKey: "MAC",
          filter: { folderPath: "/Mobile App/Regression" },
          limit: 100,
        },
        expectedOutput: "First 100 active test cases in that folder tree",
      },
      {
        description: "Filter by custom fields and return them",
        parameters: {
          projectKey: "MAC",
          filter: {
            customFields: {
              Browser: ["Chrome"],
              plannedDate: { from: "2026-12-01", to: "2026-12-31" },
            },
          },
          fields: ["entityKey", "summary", "Browser", "plannedDate"],
        },
        expectedOutput:
          "Matching test cases with tcID, entityKey, summary, Browser and plannedDate",
      },
    ],
    hints: [
      "PAGING: while pagination.hasMore is true, call again with next=pagination.next, the same projectKey, limit and fields. There is no page number. To change the filter, start again without next.",
      "'Invalid or expired pagination cursor' means the cursor was changed, expired, or belongs to another project or tool: start again without next.",
      "There is no total count. To count test cases, page through all of them with limit 500 and fields ['entityKey'], and say so if you stop early.",
      "ORDER: always oldest first, and it cannot be changed. For recent test cases, filter by createdDate or updatedDate.",
      "NAMES, NOT IDS: priority, testCaseState, testCaseType, testingType, component, owner and createdBy take the names shown in the results. A name that does not exist returns no rows and no error, so check the spelling with 'Fetch Custom Lists' before telling the user there are none.",
      "SUMMARY SEARCH matches whole words. If nothing is found, retry with word* before telling the user there are none.",
      "ARCHIVED test cases are left out unless filter.isArchived is true, which returns archived ones only. If a key is not found, retry with isArchived: true.",
      "CUSTOM FIELDS: get their exact names and types from 'Fetch UDF Layout' (entityType 'TC'). They are returned only when listed in fields.",
      "VERSIONS: each row is the latest version (the latest approved one when the approval workflow is on). For an older one use filter.version with one key.",
      "Release, cycle, linked-item counts and 'updated by' cannot be used as filters. Do not fetch every test case to work around it; tell the user.",
      "This tool returns no steps: use 'Fetch Test Case Steps'.",
      "This tool needs QMetry 8.31.0 or later.",
    ],
    outputDescription:
      "JSON object with data (test cases) and pagination { hasMore, next }. " +
      "Default fields: tcID, entityKey, tcVersionID, tcVersion, summary, priority, testCaseState, testCaseType, testingType, owner, folderPath, createdBy, createdDate. " +
      "A field without a value is an empty string. Dates are in the API key user's own date format.",
    readOnly: true,
    idempotent: true,
    openWorld: false,
  },
  {
    title: "Fetch Test Case Details",
    toolset: "Test Cases",
    summary:
      "Get detailed information for a specific QMetry test case by numeric ID - USE THIS for single test case lookup",
    handler: QMetryToolsHandlers.FETCH_TEST_CASE_DETAILS,
    inputSchema: TestCaseDetailsArgsSchema,
    purpose:
      "PREFERRED TOOL for the full details of a SINGLE test case whose numeric tcID is known. " +
      "Retrieve comprehensive test case information including metadata, status, and basic properties.",
    useCases: [
      "Get test case details by numeric ID (PREFERRED for single test case)",
      "Fetch test case when user provides entityKey (e.g., 'VKMCP-TC-5')",
      "Retrieve test case metadata for a specific test case",
      "Get test case summary and properties for display or editing",
      "Fetch test case details before accessing steps or version details",
    ],
    examples: [
      {
        description: "Get test case details by numeric ID",
        parameters: { projectKey: "MAC", tcID: 4468020 },
        expectedOutput:
          "Detailed test case information including summary, description, status",
      },
    ],
    hints: [
      "USE THIS TOOL when user asks to 'fetch test case VKMCP-TC-5' or 'get test case by ID' or 'find test case X'",
      "This API requires a numeric tcID parameter",
      "If the user gives an entityKey (e.g. MAC-TC-1684), do not ask for the numeric ID: call 'Fetch Test Cases' with filter.entityKey and use data[].tcID.",
      "This tool provides metadata and properties; use FETCH_TEST_CASE_STEPS for step-level details",
    ],
    outputDescription:
      "JSON object with test case details including ID, key, summary, description, and metadata",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Fetch Test Case Version Details",
    toolset: "Test Cases",
    summary:
      "Get QMetry test case details for a specific version by numeric ID",
    handler: QMetryToolsHandlers.FETCH_TEST_CASE_VERSION_DETAILS,
    inputSchema: TestCaseVersionDetailsArgsSchema,
    purpose:
      "Retrieve version-specific information for a test case including history and changes",
    useCases: [
      "Get specific version details of a test case",
      "Compare different versions of a test case",
      "Retrieve version history information",
      "Audit changes made across test case versions",
    ],
    examples: [
      {
        description: "Get version 2 details for test case ID 123",
        parameters: { projectKey: "MAC", id: 123, version: 2 },
        expectedOutput: "Version 2 details for test case 123",
      },
    ],
    hints: [
      "Requires numeric ID, not entityKey",
      "If user provides entityKey (e.g., MAC-TC-1684), first resolve it to the numeric ID with 'Fetch Test Cases' (filter.entityKey) -> data[].tcID",
      "Version defaults to 1 if not specified",
      "Provides version-specific metadata and history",
    ],
    outputDescription: "JSON object with version-specific test case details",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Fetch Test Case Steps",
    toolset: "Test Cases",
    summary:
      "Get detailed test case steps for a specific test case by numeric ID",
    handler: QMetryToolsHandlers.FETCH_TEST_CASE_STEPS,
    inputSchema: TestCaseStepsArgsSchema,
    purpose:
      "Retrieve step-by-step instructions and expected results for manual execution of a test case",
    useCases: [
      "Get step-by-step instructions with expected results",
      "Retrieve test case execution procedure for manual runs",
      "Export or display detailed test steps for documentation",
      "Fetch steps before automation mapping",
    ],
    examples: [
      {
        description: "Get steps for test case ID 123",
        parameters: { projectKey: "MAC", id: 123 },
        expectedOutput:
          "Detailed steps with actions and expected results for test case 123",
      },
    ],
    hints: [
      "Requires numeric ID, not entityKey",
      "If user provides entityKey (e.g., MAC-TC-1684), first resolve it to the numeric ID with 'Fetch Test Cases' (filter.entityKey) -> data[].tcID",
      "Version defaults to 1 if not specified",
      "Use pagination for test cases with many steps",
    ],
    outputDescription:
      "JSON object with array of test steps including step description, expected result, and order",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Fetch Test Case Executions",
    toolset: "Test Cases",
    summary:
      "Get execution records for a specific test case by numeric ID, including Test Run UDF values. " +
      "ALWAYS present results as a unified table: Test Suite Key | Test Suite Name | Release | Cycle | Platform | Executed Version | Execution Status | <UDF Label columns…>. " +
      "NEVER show a separate type+value UDF breakdown — always combine identification fields and UDF values in one table per execution row.",
    handler: QMetryToolsHandlers.FETCH_TEST_CASE_EXECUTIONS,
    inputSchema: TestCaseExecutionsArgsSchema,
    purpose:
      "Retrieve execution history and results for a specific test case. " +
      "This tool provides detailed execution information including test suite names, platforms, " +
      "execution status, executed by, project, release, cycle, execution date, and test case versions. " +
      "IMPORTANT: Every execution record always contains key identification fields — " +
      "Test Suite Key (tsEntityKey), Test Suite Name (testsuiteName), Release (releaseName), Cycle (cycleName), " +
      "Platform (platform), Executed Version (executedVersion), and Test Run UDF values (testRunUdfs). " +
      "These MUST always be shown in the response so users can identify which test suite run each execution belongs to.",
    useCases: [
      "Get execution history for a specific test case",
      "Retrieve test case execution results for reporting",
      "Filter executions by test suite, platform, or execution status",
      "Get execution data for test case analysis",
      "Monitor test case execution trends over time",
      "Filter executions by release, cycle, or execution date",
      "Get execution details for specific test case versions",
      "Audit test execution history for compliance",
      "Analyze test case execution performance across different environments",
      "Track test execution by specific users or teams",
      "Fetch Test Run UDF values for a specific test case's execution records",
      "Inspect custom metadata captured during test execution via Test Run UDFs",
      "Check whether the project has Test Run UDFs configured (hasTcRunUdf flag)",
    ],
    examples: [
      {
        description: "Get all executions for test case ID 1223922",
        parameters: { projectKey: "MAC", tcid: 1223922 },
        expectedOutput:
          "Present as ONE unified table — never as a separate type+value UDF breakdown. Example:\n" +
          "| Test Suite Key | Test Suite Name  | Release | Cycle  | Platform | Executed Version | Execution Status | Tested By | Environments UDF     | Execution Type |\n" +
          "| MAC-TS-42      | Regression Suite | R1      | Sprint1| Chrome   | v1               | Passed           | varis     | chrome, edge, safari | Functional     |\n" +
          "| MAC-TS-42      | Regression Suite | R1      | Sprint1| Firefox  | v2               | Failed           | john      | firefox              | Regression     |\n" +
          "Columns in order: Test Suite Key (tsEntityKey) | Test Suite Name (testsuiteName) | Release (releaseName) | Cycle (cycleName) | Platform (platform) | Executed Version (executedVersion) | Execution Status | then one column per UDF label. " +
          "Use the UDF 'label' as column header. Show null UDF values as '-'.",
      },
      {
        description: "Get executions for specific test case version",
        parameters: { projectKey: "MAC", tcid: 1223922, tcversion: 2 },
        expectedOutput: "Execution records for version 2 of the test case",
      },
      {
        description: "Filter executions by test suite and platform",
        parameters: {
          projectKey: "MAC",
          tcid: 1223922,
          filter:
            '[{"value":"Sample Test Suite","type":"string","field":"testSuiteName"},{"value":[12345],"type":"list","field":"platformID"}]',
        },
        expectedOutput:
          "Filtered execution records matching test suite and platform criteria",
      },
      {
        description: "Filter executions by execution status",
        parameters: {
          projectKey: "MAC",
          tcid: 1223922,
          filter:
            '[{"value":["PASS"],"type":"list","field":"executionStatus"}]',
        },
        expectedOutput: "Execution records with PASS status only",
      },
      {
        description: "Filter executions by release and cycle",
        parameters: {
          projectKey: "MAC",
          tcid: 1223922,
          filter:
            '[{"value":[55178],"type":"list","field":"release"},{"value":[111577],"type":"list","field":"cycle"}]',
        },
        expectedOutput:
          "Execution records filtered by specific release and cycle",
      },
      {
        description: "Filter executions by date range",
        parameters: {
          projectKey: "MAC",
          tcid: 1223922,
          filter:
            '[{"value":"2024-01-01","type":"date","field":"executedDate","comparison":"gt"},{"value":"2024-12-31","type":"date","field":"executedDate","comparison":"lt"}]',
        },
        expectedOutput: "Execution records within the specified date range",
      },
      {
        description: "Filter executions by user",
        parameters: {
          projectKey: "MAC",
          tcid: 1223922,
          filter: '[{"value":["john.doe"],"type":"list","field":"executedBy"}]',
        },
        expectedOutput: "Execution records executed by specific user",
      },
      {
        description:
          "Fetch Test Run UDF values for all executions of test case ID 41571999",
        parameters: { projectKey: "MAC", tcid: 41571999 },
        expectedOutput:
          "Present as ONE unified table combining identification fields and UDF values — never a separate type+value breakdown. Example:\n" +
          "| Test Suite Key | Test Suite Name | Release | Cycle   | Platform | Executed Version | Execution Status | Tested By | Environments UDF     | Execution Type | Country    |\n" +
          "| MAC-TS-42      | Login Suite     | R1      | Sprint1 | Chrome   | v1               | Passed           | varis     | chrome, edge, safari | Functional     | India > i3 |\n" +
          "UDF column headers use the UDF 'label' (not raw field key). Null values shown as '-'.",
      },
      {
        description:
          "Check if project has Test Run UDFs — response includes hasTcRunUdf flag",
        parameters: { projectKey: "MAC", tcid: 1223922 },
        expectedOutput:
          "Response contains hasTcRunUdf: true (UDFs present, testRunUdfs populated) or hasTcRunUdf: false (no UDFs configured, testRunUdfNote explains this)",
      },
    ],
    hints: [
      "=== MANDATORY RESPONSE FORMAT — READ THIS BEFORE RENDERING ANY OUTPUT ===",
      "",
      "PIVOT RULE — CRITICAL:",
      "The 'testRunUdfs' field on each execution is an array of { name, label, fieldID, fieldType, value }.",
      "You MUST pivot this array into TABLE COLUMNS — do NOT render it as rows.",
      "  → Each testRunUdfs[i].label  = a column header in the unified table",
      "  → Each testRunUdfs[i].value  = the cell value for that execution's row",
      "  → testRunUdfs[i].fieldType   = INTERNAL METADATA — NEVER show this as a column",
      "  → testRunUdfs[i].fieldID     = INTERNAL METADATA — NEVER show this as a column",
      "",
      "FORBIDDEN PATTERNS — NEVER do any of these:",
      "  ❌ Do NOT render a separate sub-table (UDF Label | Type | Value) per execution",
      "  ❌ Do NOT show 'Type' or 'fieldType' as a visible column",
      "  ❌ Do NOT group output by tcRunID with individual breakdowns beneath each",
      "  ❌ Do NOT show raw UDF field keys (e.g. 'TRString', '8260LUP') as headers — use 'label'",
      "",
      "REQUIRED OUTPUT — ONE unified table, all executions as rows:",
      "| Test Suite Key | Test Suite Name | Release | Cycle | Platform | Executed Version | Execution Status | <UDF Label 1> | <UDF Label 2> | ... |",
      "|----------------|-----------------|---------|-------|----------|------------------|------------------|---------------|---------------|-----|",
      "| MAC-TS-42      | Login Suite     | R1      | S1    | Chrome   | v1               | Passed           | varis         | chrome, edge  | ... |",
      "",
      "MANDATORY COLUMNS (always first, in this order):",
      "  1. Test Suite Key    → tsEntityKey    (e.g. 'MAC-TS-42')",
      "  2. Test Suite Name   → testsuiteName  (test suite display name)",
      "  3. Release           → releaseName",
      "  4. Cycle             → cycleName",
      "  5. Platform          → platform",
      "  6. Executed Version  → executedVersion",
      "  7. Execution Status  → executionStatus",
      "  8. Tested By         → testedBy/executedBy when present",
      "  9+. One column per UDF field — use testRunUdfs[i].label as header, testRunUdfs[i].value as cell.",
      "",
      "Null UDF values → show as '-'. If hasTcRunUdf is false, show columns 1-8 only.",
      "UDF DATA SOURCE — THIS TOOL IS SELF-CONTAINED:",
      "This tool automatically calls Test Run UDF metadata once (project-wide) and parses the udfjson field from each execution row.",
      "The 'testRunUdfs' array in every execution record already contains ALL configured UDF fields — including fields with no value (null).",
      "DO NOT call 'Fetch Test Run UDF Values' after this tool for test case executions — that tool uses GET_TESTCASE_RUNS_BY_TESTSUITE_RUN which is for test suite runs, not test case executions.",
      "NEVER chain 'Fetch Test Run UDF Values' when the user asks for UDF values of test case executions — use testRunUdfs from THIS response directly.",
      "=== END MANDATORY RESPONSE FORMAT ===",
      "",
      "This API requires a numeric tcid parameter, not entity key",
      "If user provides entityKey (e.g., MAC-TC-1684), first call 'Fetch Test Cases' with filter.entityKey and use data[].tcID as tcid",
      "After resolving entityKey → tcid, call this tool with the resolved numeric tcid",
      "tcversion parameter is optional - omit to get executions for all versions",
      "",
      "CRITICAL WORKFLOW FOR LINKED ISSUES: When user asks 'fetch linked issues of test case [ID]' or 'linked issues of execution':",
      "YOU MUST FIRST get the execution data using this tool to extract tcRunID before fetching issues!",
      "",
      "COMPLETE WORKFLOW FOR TEST CASE → LINKED ISSUES:",
      "STEP 1: Resolve Test Case ID (if needed) - Use 'Fetch Test Cases' with filter.entityKey if user provides entity key",
      "STEP 2: Fetch Test Case Executions (THIS TOOL) - Input: tcid, Extract: data[].tcRunID values",
      "STEP 3: Fetch Linked Issues - Tool: FETCH_LINKED_ISSUES_BY_TESTCASE_RUN, Input: entityId = tcRunID",
      "",
      "ID MAPPING CRITICAL UNDERSTANDING:",
      "- tcid/tcID = Test Case ID (for getting execution data with this tool)",
      "- tcRunID = Test Case Run/Execution ID (THIS is entityId for linked issues API)",
      "- entityId = tcRunID (what the linked issues API actually needs)",
      "",
      "NEVER USE tcid DIRECTLY as entityId for linked issues!",
      "ALWAYS get tcRunID from executions and use THAT as entityId!",
      "",
      "EXAMPLE RESPONSE STRUCTURE FROM THIS TOOL:",
      '{ "data": [{ "tcRunID": 58312120, "testSuiteName": "Suite 1", "executionStatus": "PASS", "testRunUdfs": [...] }] }',
      "→ Use tcRunID (58312120) as entityId for linked issues API",
      "",
      "FILTER CAPABILITIES: Support extensive filtering by test suite, platform, status, user, release, cycle, dates, and archive status",
      "FILTER FIELDS: testSuiteName (string), platformID (list), executionStatus (list), executedBy (list), project (list), release (list), cycle (list), executedDate (date with comparison), isPlatformArchived (list), isTestSuiteArchived (list), executedVersion (numeric)",
      "DATE FILTERING: Use 'gt' (greater than) and 'lt' (less than) comparisons for executedDate field",
      "EXECUTION STATUS: Common values include 'PASS', 'FAIL', 'BLOCKED', 'NOT_EXECUTED', 'WIP' (verify with your QMetry instance)",
      "PLATFORM/SUITE ARCHIVE: Use [1,0] for both archived and non-archived, [1] for archived only, [0] for active only",
      "Multiple filter conditions are combined with AND logic",
      "Use pagination for large execution result sets (start, page, limit parameters)",
      "Get platform IDs (platformId) from 'Fetch Platforms', release IDs from 'Fetch Releases' and cycle IDs from 'Fetch Cycles'",
      "This tool is essential for test execution reporting, trend analysis, and compliance auditing",
      "Execution data includes timestamps, user information, environment details, and test results",
      "Use scope parameter to define retrieval context (project, folder, release, cycle)",
      "",
      "TEST RUN UDF SUPPORT:",
      "This tool automatically fetches UDF metadata (project-wide, one call for all executions) and enriches each execution record.",
      "ALL project-defined Test Run UDF fields are returned for every execution — including fields with no value (value: null).",
      "HTML is stripped from rich text (LARGETEXT) UDF field values for clean output.",
      "Each execution's 'testRunUdfs' is an array of objects:",
      "  testRunUdfs: [",
      '    { "name": "8260LUP", "label": "Lookup Field", "fieldID": 228563, "fieldType": "LOOKUPLIST", "value": "l1" },',
      '    { "name": "TRString", "label": "TR String", "fieldID": 229241, "fieldType": "STRING", "value": "dsf" },',
      '    { "name": "notes_run", "label": "Notes Run", "fieldID": 229242, "fieldType": "LARGETEXT", "value": null },',
      '    { "name": "cascade_vK", "label": "Cascade VK", "fieldID": 229426, "fieldType": "CASCADINGLIST", "value": { "child": "qq", "parent": "vkc" } }',
      "  ]",
      "Use 'fieldID' from testRunUdfs entries when calling 'Bulk Update Test Run UDFs'.",
      "",
      "hasTcRunUdf FLAG — IMPORTANT:",
      "The response contains a 'hasTcRunUdf' boolean flag at the top level.",
      "hasTcRunUdf: true  → Project has Test Run UDFs configured; each execution record includes 'testRunUdfs' array with all fields.",
      "hasTcRunUdf: false → Project has NO Test Run UDFs configured.",
      "  When hasTcRunUdf is false, the response includes a 'testRunUdfNote' field with a professional explanation.",
      "  Inform the user: 'No Test Run UDFs are configured for this project. Contact a project administrator to set up Test Run UDF fields.'",
      "NEVER attempt to read testRunUdfs from records when hasTcRunUdf is false — the field will not be present.",
    ],
    outputDescription:
      "JSON object with executions array. Each execution record ALWAYS contains these mandatory identification fields: " +
      "'tsEntityKey' (Test Suite Key, e.g. 'MAC-TS-42'), 'testsuiteName' (Test Suite Name), " +
      "'releaseName' (Release), 'cycleName' (Cycle), 'platform' (Platform/environment), " +
      "'executedVersion' (Executed Version of the test case), 'executionStatus' (Execution Status label), " +
      "'tcRunID' (numeric Test Run ID), " +
      "and 'testRunUdfs' (array of objects each with name, label, fieldID, fieldType, value — use 'label' for display headers, null if not set). " +
      "ALL project-defined UDF fields are always included, even those with no value. " +
      "Top-level 'hasTcRunUdf' flag indicates whether the project has Test Run UDFs configured. When false, a 'testRunUdfNote' field provides a professional explanation instead.",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Fetch Test Case Steps With UDF",
    toolset: "Test Cases",
    summary:
      "Fetch test case steps including UDF field values via viewColumns endpoint",
    handler: QMetryToolsHandlers.FETCH_TEST_CASE_STEPS_WITH_UDF,
    inputSchema: TestCaseStepsWithUdfArgsSchema,
    purpose:
      "Retrieve test case steps with full UDF data. Use this instead of 'Fetch Test Case Steps' when you need step-level UDF field values — the basic steps endpoint omits UDF data.",
    useCases: [
      "Get step UDF field values for a test case",
      "Retrieve steps with custom fields before updating step UDFs",
      "Inspect step-level UDF data for reporting",
    ],
    examples: [
      {
        description: "Fetch steps with UDF values for test case ID 112768054",
        parameters: { projectKey: "MAC", tcID: 112768054 },
        expectedOutput:
          "Steps with UDF object containing field values, ID_<field> arrays for lookup IDs, UDF_<field> prefixed values, filterTemplate with UDF field definitions",
      },
    ],
    hints: [
      "Response includes 'filterTemplate' array listing all UDF fields with their fieldType and udfmID",
      "UDF values in each step row: UDF_<fieldName> = display value, UDF_ID_<fieldName> = numeric IDs",
      "Step UDF object also has ID_<fieldName> for lookup IDs",
      "LOOKUPLIST: id = UDF_ID_<fieldName>, display = UDF_<fieldName>",
      "MULTILOOKUPLIST: ids = UDF_ID_<fieldName> (array), display = UDF_<fieldName>",
      "CASCADINGLIST: parent = UDF_ID_<fieldName>[0], child = UDF_ID_<fieldName>[1]",
    ],
    outputDescription:
      "JSON object with data array (steps with UDF values), filterTemplate (UDF field definitions), columns (visible/hidden column config), and total count",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Link Test Case to Issues",
    toolset: "Test Cases",
    summary:
      "Link one or more defects/issues to a test case by entityKey and issue IDs.",
    handler: QMetryToolsHandlers.LINK_TESTCASE_TO_ISSUES,
    inputSchema: LinkTestcaseToIssuesArgsSchema,
    purpose:
      "Link defects or issues to a test case using the test case entityKey and an array of numeric issue IDs. " +
      "This tool enables traceability and defect coverage mapping between issues and test cases.",
    useCases: [
      "Link defects/issues to a test case for traceability",
      "Bulk link multiple issues to a single test case",
      "Automate defect coverage mapping",
    ],
    examples: [
      {
        description: "Link issues to test case 8d7b-TC-63",
        parameters: {
          projectKey: "MAC",
          tcID: "8d7b-TC-63",
          dfIDs: [2039, 2038, 2037, 1528],
        },
        expectedOutput: "Issues linked to test case 8d7b-TC-63 successfully.",
      },
    ],
    hints: [
      "To get the tcID, call 'Fetch Test Cases' with filter.entityKey and use data[].tcID.",
      "dfIDs must be an array of numeric issue/defect IDs — resolve keys with 'Fetch Defects or Issues' (filter.entityKey) and use data[].id.",
      "If the user provides a test case entityKey (e.g., 8d7b-TC-63), use it directly as tcID.",
      "CRITICAL: the parameter name is 'tcID' — do NOT use 'testCaseId' or 'tcId'.",
      "CRITICAL: the parameter name is 'dfIDs' — do NOT use 'issueIds' or 'defectIds'.",
    ],
    outputDescription: "JSON object with success status and linkage details.",
    readOnly: false,
    idempotent: false,
  },
  {
    title: "Link Release Cycle with Test Case",
    toolset: "Test Cases",
    summary:
      "Link one or more releases and their cycles to one or more test cases that ALREADY EXISTED before this request. Never use it right after Create Test Case.",
    handler: QMetryToolsHandlers.LINK_RELEASE_CYCLE_WITH_TESTCASE,
    inputSchema: LinkReleaseCycleWithTestCaseArgsSchema,
    purpose:
      "ONLY for test cases that existed BEFORE the current request. Update Test Case cannot change a test case's releases/cycles, " +
      "so this tool is the only way to add releases and their cycles to existing test case versions, for release planning and traceability. " +
      "NOT for new test cases: to create a test case with a release/cycle, pass associateRelCyc: true and releaseCycleMapping to Create Test Case in ONE call. " +
      "One call links EVERY release/cycle in releaseCycleMapping to EVERY test case in testCases, so link several releases and test cases together in a single call.",
    useCases: [
      "Link a test case to a release and one of its cycles",
      "Link a test case to several cycles of the same release",
      "Link several releases, each with its own cycles, to several test cases in one call",
      "Link test cases identified by key (e.g. MAC-TC-1684) to releases/cycles given by name",
      "Link a specific (non-latest) version of a test case to a release/cycle",
    ],
    examples: [
      {
        description:
          "Link the latest version of test case 4611391 to release 92340, cycle 131142",
        parameters: {
          projectKey: "MAC",
          releaseCycleMapping: [{ releaseId: 92340, cycleIds: [131142] }],
          testCases: [{ tcID: 4611391, tcVersionID: 4705299 }],
        },
        expectedOutput:
          "code CO.REL_CYCLE_LINK_SUCCESS - Release(s) and Cycle(s) associated successfully.",
      },
      {
        description:
          "Link two releases (each with its own cycles) to two test cases in one call",
        parameters: {
          projectKey: "MAC",
          releaseCycleMapping: [
            { releaseId: 92340, cycleIds: [131142] },
            { releaseId: 92341, cycleIds: [131143, 133715] },
          ],
          testCases: [
            { tcID: 4611391, tcVersionID: 4705299 },
            { tcID: 4611393, tcVersionID: 4705304 },
          ],
        },
        expectedOutput:
          "code CO.REL_CYCLE_LINK_SUCCESS - Release(s) and Cycle(s) associated successfully.",
      },
    ],
    hints: [
      "CRITICAL: NEVER call this tool right after Create Test Case in the same request. " +
        "If the user asks to create a test case AND link/associate a release or cycle, put associateRelCyc: true and releaseCycleMapping " +
        "in the Create Test Case call itself - one call, no follow-up link.",
      "Use this tool only when the test cases already existed before this request (the user names existing test cases by key, ID or name).",
      "CRITICAL: ALL parameters are required (projectKey, releaseCycleMapping, testCases). Put ALL releases in releaseCycleMapping and ALL test cases in testCases and make ONE call - " +
        "every listed release/cycle is linked to every listed test case. Only split into several calls when different test cases need DIFFERENT releases/cycles.",
      "STEP 1 - releaseCycleMapping: one entry per release ({ releaseId, cycleIds }); never repeat a releaseId. Use the IDs the user gave, or call 'Fetch Cycles' once per release with releaseName, " +
        "match each cycle by name and take releaseId and cycleId from its row. " +
        "Release names are unique in a project and cycle names are unique within a release, so a name match is exact. A cycle must belong to the release it is listed under.",
      "STEP 2 - testCases[].tcID: use the numeric IDs the user gave, or resolve keys with ONE 'Fetch Test Cases' call: " +
        'filter {"entityKey":["MAC-TC-1684","MAC-TC-1685"]} -> data[].tcID (set limit to at least the number of keys).',
      "STEP 3 - testCases[].tcVersionID (a version ID like 4705299, NOT the visible version number tcVersion): " +
        "if the user named NO version, use the LATEST: 'Fetch Test Cases' (filter.entityKey, or filter.tcIds for numeric IDs) -> data[].tcVersionID. " +
        "If the user named a visible version N for a test case (e.g. 'version 2'), call 'Fetch Test Case Version Details' with id=tcID and version=N and use data[0].tcVersionID.",
      "ASK THE USER - do not guess - when a test case key, test case version, release name or cycle name cannot be resolved " +
        "(no match in Fetch Test Cases / Fetch Cycles, or Fetch Test Case Version Details returns no data for that version number).",
      "RESPONSE: code CO.REL_CYCLE_LINK_SUCCESS means the links were made. If 'duplicate_rel_cycle' is also present, the release/cycle pairs listed there were ALREADY linked and were skipped; the rest were linked - tell the user both.",
      "RESPONSE: success=true with code TC.REL_CYC_EXIST means EVERY selected release/cycle was already linked - nothing changed; tell the user, do not retry.",
      "ERRORS: each of these fails the WHOLE request and NOTHING is linked - fix the bad ID and retry with valid IDs only:",
      "  CO.INVALID_RELEASE_ID: a releaseId is wrong - re-check releases with 'Fetch Releases'.",
      "  CO.INVALID_BUILD_ID ('Invalid Build ID.'): at least one cycle ID is wrong (QMetry calls cycles 'builds') - re-check that every cycleId belongs to the release it is listed under.",
      "  RQ.ENTITY_NOT_FOUND_ERROR (QMetry returns this code for test cases too): at least one tcID/tcVersionID is wrong - re-resolve the test cases with 'Fetch Test Cases' / 'Fetch Test Case Version Details'.",
    ],
    outputDescription:
      "JSON object with success, code (CO.REL_CYCLE_LINK_SUCCESS or TC.REL_CYC_EXIST), message, and duplicate_rel_cycle listing release/cycle pairs that were already linked.",
    readOnly: false,
    destructive: false,
    idempotent: true,
  },
];
