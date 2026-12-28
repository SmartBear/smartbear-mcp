import { QMetryToolsHandlers } from "../../config/constants";
import {
  CreateIssueArgsSchema,
  FetchIssueDetailsArgsSchema,
  IssueExecutionsArgsSchema,
  IssuesLinkedToExecutionArgsSchema,
  IssuesLinkedToTestCaseArgsSchema,
  IssuesListArgsSchema,
  LinkedIssuesByTestCaseRunArgsSchema,
  LinkIssuesToTestcaseRunArgsSchema,
  UpdateIssueArgsSchema,
} from "../../types/common";
import {
  DATE_FIELD_HINTS,
  internalOnlyHints,
  linkedListFilterHints,
  namedFieldHints,
  udfUpdateHints,
  updateMandatoryFieldHints,
} from "./shared-hints";
import type { QMetryToolParams } from "./types";

export const ISSUE_TOOLS: QMetryToolParams[] = [
  {
    title: "Create Defect or Issue",
    toolset: "Issues",
    summary:
      "Create a new INTERNAL defect/issue in QMetry: summary, type, priority, plus optional owner, labels, environment, affected release/cycles, UDF values and a link to a test case run. To change an existing issue, use 'Update Issue'. Refused when the project's Issue module is integrated with Jira/Azure (isExtTrackerConfigured=true).",
    handler: QMetryToolsHandlers.CREATE_ISSUE,
    inputSchema: CreateIssueArgsSchema,
    purpose:
      "Create a defect/issue in QMetry with system fields and UDFs. " +
      "Before creating, the server fetches the issue UDF layout itself, fills every configured default value for fields left empty, " +
      "and stops without creating anything if a mandatory field still has no value.",
    useCases: [
      "Create a basic defect/issue with summary, type and priority",
      "Set issueOwner, component (labels), environment, affectedRelease and affectedCycles",
      "Create defects/issues with UDF values",
      "Link a new defect/issue to a test case run using tcRunID",
    ],
    examples: [
      {
        description: "Create an issue with summary 'Login Issue'",
        parameters: {
          projectKey: "MAC",
          summary: "Login Issue",
          issueType: 2231983,
          issuePriority: 2231988,
        },
        expectedOutput: "Issue created; response includes its id and dfid",
      },
      {
        description:
          "Create an issue owned by user 15112 with a description, linked to test case run 567890",
        parameters: {
          projectKey: "MAC",
          summary: "Login Issue",
          issueType: 2231983,
          issuePriority: 2231988,
          issueOwner: 15112,
          description: "User is unable to login",
          tcRunID: 567890,
        },
        expectedOutput:
          "Issue created with owner and description, linked to test case run 567890",
      },
      {
        description:
          "Create an issue affecting release 111840 and two of its cycles",
        parameters: {
          projectKey: "MAC",
          summary: "Login Issue",
          issueType: 2231983,
          issuePriority: 2231988,
          affectedRelease: [111840],
          affectedCycles: [112345, 112346],
        },
        expectedOutput: "Issue created with affected release and cycles",
      },
      {
        description:
          "Create an issue with a dropdown UDF and a text UDF (field names and option IDs from 'Fetch UDF Layout')",
        parameters: {
          projectKey: "MAC",
          summary: "Login Issue",
          issueType: 2231983,
          issuePriority: 2231988,
          udfFields: { lookup19: 5232630, str1: "Seen on Chrome only" },
        },
        expectedOutput: "Issue created with the given UDF values",
      },
    ],
    hints: [
      ...internalOnlyHints("IS"),
      "REQUIRED: summary, issueType, issuePriority. The title field is 'summary', not 'name'.",
      "DEFAULTS AND MANDATORY FIELDS ARE HANDLED BY THE SERVER: before creating, this tool fetches the issue layout (entityType='IS', pageName='ADD'), fills every configured default value (system fields and UDFs) for fields you left out, and checks all mandatory fields. Don't call 'Fetch UDF Layout' just to apply defaults.",
      "Call 'Fetch UDF Layout' (entityType='IS', pageName='ADD') only when the user gives UDF values (to get field names and list option IDs) or after a missing-mandatory-fields error.",
      "MANDATORY FIELDS WITHOUT A DEFAULT: if a mandatory field (UDF or system field) has no configured default and the user hasn't given a value, ask the user for it, then create. Never fill it with a placeholder or made-up value.",
      "MISSING MANDATORY FIELDS: if the tool returns '[createIssue] Missing mandatory fields: <labels>' (nothing was created) or QMetry returns 'CO.MANDATORY_FIELDS_MISSING' with a MISSING_FIELDS list, match each label to fields[].label or systemFields[].label from 'Fetch UDF Layout', ask the user for those values, then retry with them added.",
      "SYSTEM FIELD IDS come from 'Fetch Custom Lists': issueType → issueType[].id, issuePriority → issuePriority[].id, component (labels) → component[].id passed as an array. issueOwner → users[].id from 'Fetch QMetry Project Info' customListObjs (match by name).",
      "NAME NOT FOUND: if the user names an owner that isn't in the project, leave issueOwner out and tell the user the issue was created without it. issueType and issuePriority are required, so if the named type or priority isn't found, tell the user and ask which available value to use.",
      "environment is free text (e.g. 'Chrome', 'Production'); no ID lookup needed.",
      "tcRunID is the test case run ID from 'Fetch Test Case Runs by Test Suite Run'; it links the new issue to that execution.",
      "RELEASE/CYCLE: resolve IDs with 'Fetch Cycles' (releaseName and filter.name), not project info. Each row has both IDs: releaseId goes in affectedRelease: [<releaseId>] and cycleId in affectedCycles: [<cycleId>, ...]. If the user named only a release, get its releaseId from 'Fetch Releases'. Both are always arrays, even for one ID. If the release or cycle isn't found, omit both and say: 'Issue created without release/cycle association, as given release/cycle is not available in the current project.'",
      "UDF VALUES go in udfFields as { fieldName: value }: LOOKUPLIST → one ID from listOptions[field.listName][].id; MULTILOOKUPLIST → array of IDs; CASCADINGLIST → { parent, child } (child IDs from 'Fetch Cascade Child Values'); STRING/LARGETEXT → text; NUMBER → number.",
      "If listOptions[field.listName] is empty after 'Fetch UDF Layout', ask the user for the option ID from the QMetry UI. Never guess numeric IDs.",
      "DATES: send DATETIMEPICKER UDF values as ISO 'YYYY-MM-DD' (user says '25 Dec 2024' → '2024-12-25'). The server converts them to the project's date format, so don't call 'Fetch QMetry Project Info' just for the date format.",
      "All IDs must belong to the project given by 'projectKey'.",
    ],
    outputDescription:
      "JSON object for the created issue, including 'id' and 'dfid' (defect ID).",
    readOnly: false,
    idempotent: false,
  },
  {
    title: "Update Issue",
    toolset: "Issues",
    summary:
      "Update an existing INTERNAL QMetry issue (defect) by DefectId: summary, type, priority, owner, description, affected release/cycles or custom fields. " +
      "Refused when the project's Issue module is integrated with Jira/Azure. Use 'Create Defect or Issue' for a new issue.",
    handler: QMetryToolsHandlers.UPDATE_ISSUE,
    inputSchema: UpdateIssueArgsSchema,
    purpose:
      "Update an internal (QMetry-native) issue. Only fields provided are changed.",
    useCases: [
      "Change an issue's summary or description",
      "Change issue priority, type or owner",
      "Set the affected release and cycles",
      "Update custom field (UDF) values on an issue",
    ],
    examples: [
      {
        description: "Update issue summary",
        parameters: {
          projectKey: "MAC",
          DefectId: 118150,
          summary:
            "Money withdrawal is success even if insufficient amount_updated",
        },
        expectedOutput: "Issue summary updated successfully.",
      },
      {
        description: "Update issue priority and type",
        parameters: {
          projectKey: "MAC",
          DefectId: 118150,
          issuePriority: 189340,
          issueType: 189337,
        },
        expectedOutput: "Issue priority and type updated successfully.",
      },
      {
        description: "Update affected release and affected cycles",
        parameters: {
          projectKey: "MAC",
          DefectId: 118150,
          affectedRelease: 3730,
          affectedCycles: [1168],
        },
        expectedOutput:
          "Affected release and affected cycles updated successfully.",
      },
    ],
    hints: [
      ...internalOnlyHints("IS"),
      "DefectId is the numeric issue ID (data[].id from 'Fetch Defects or Issues'). For an issue key (e.g. MAC-IS-10), first fetch the issue by key to get its id; entityKey is optional and only used for validation.",
      "Send DefectId plus only the fields to change. IDs come from 'Fetch Custom Lists': issueType → issueType[].id, issuePriority → issuePriority[].id; issueOwner → customListObjs.users[].id from 'Fetch QMetry Project Info'.",
      "RELEASE/CYCLE: resolve IDs with 'Fetch Cycles' (releaseName and filter.name). Each row has both IDs: pass affectedRelease: <releaseId> (one number here, not an array as in 'Create Defect or Issue') and affectedCycles: [<cycleId>, ...]. " +
        "If the user named only a release, get its releaseId from 'Fetch Releases'. If the release or cycle isn't found, leave that field out and tell the user.",
      ...updateMandatoryFieldHints("IS", "Fetch Issue Details"),
      "If 'Fetch UDF Layout' returns systemFields: [] (it sometimes does), treat summary, issueType and issuePriority as mandatory.",
      ...namedFieldHints(
        "IS",
        "owner→issueOwner via customListObjs.users ('Fetch QMetry Project Info'), priority→issuePriority via issuePriority, type→issueType via issueType",
      ),
      ...DATE_FIELD_HINTS,
      ...udfUpdateHints("IS", "is_field", 3001),
    ],
    outputDescription:
      "JSON object with update status and details. Refusals: INTEGRATION.MODULE_SYNCED (Issue module integrated with Jira/Azure) or " +
      "{ success: false, code: 'PREFLIGHT.MANDATORY_FIELDS_EMPTY_ON_UPDATE', missingFields }.",
    readOnly: false,
    destructive: false,
    idempotent: false,
  },
  {
    title: "Fetch Defects or Issues",
    toolset: "Issues",
    summary: "Fetch QMetry defects or issues",
    handler: QMetryToolsHandlers.FETCH_ISSUES,
    inputSchema: IssuesListArgsSchema,
    purpose:
      "Get defects or issues from QMetry. A project's Issue module is either internal (issues created in QMetry) " +
      "or external (issues created in Jira or Azure and synced into QMetry), never both. " +
      "The tool checks the project's external tracker setting (isExtTrackerConfigured) itself and returns the right kind automatically — " +
      "no extra call to 'Fetch QMetry Project Info' is needed.",
    useCases: [
      "List all issues in a project",
      "List Jira/Azure issues synced into a Jira- or Azure-integrated project",
      "Search for specific internal issues using filters",
      "Get paginated issue results",
    ],
    examples: [
      {
        description: "Get all issues from project MAC",
        parameters: { projectKey: "MAC" },
        expectedOutput: "List of issues from project MAC",
      },
      {
        description: "Get all issues from UT project",
        parameters: { projectKey: "UT" },
        expectedOutput: "List of issues from UT project",
      },
      {
        description: "Get issues by release/cycle filter",
        parameters: {
          projectKey: "MAC",
          filter:
            '[{"value":[55178],"type":"list","field":"release"},{"value":[111577],"type":"list","field":"cycle"}]',
        },
        expectedOutput:
          "Issues associated with Release 8.12 (ID: 55178) and Cycle 8.12.1 (ID: 111577)",
      },
      {
        description: "Get issues by release only",
        parameters: {
          projectKey: "MAC",
          filter: '[{"value":[55178],"type":"list","field":"release"}]',
        },
        expectedOutput:
          "All defects or issues associated with Release 8.12 (ID: 55178)",
      },
      {
        description: "Get issues by cycle only",
        parameters: {
          projectKey: "MAC",
          filter: '[{"value":[111577],"type":"list","field":"cycle"}]',
        },
        expectedOutput:
          "All defects or issues associated with Cycle 8.12.1 (ID: 111577)",
      },
      {
        description: "Search for specific issue by entity key",
        parameters: {
          projectKey: "MAC",
          filter:
            '[{"type":"string","value":"MAC-IS-636","field":"entityKeyId"}]',
        },
        expectedOutput: "Issues matching the entity key criteria",
      },
      {
        description:
          "Search for multiple defects or issues by comma-separated entity keys",
        parameters: {
          projectKey: "MAC",
          filter:
            '[{"type":"string","value":"MAC-IS-636,MAC-IS-637,MAC-IS-638","field":"entityKeyId"}]',
        },
        expectedOutput: "Issues matching any of the specified entity keys",
      },
    ],
    hints: [
      "PROJECT: pass the same explicit projectKey on every call of the task (never omit it). See the projectKey field for how to find the key from a project name or ID.",
      "INTERNAL vs EXTERNAL: the tool reads the project's isExtTrackerConfigured itself. false → internal QMetry issues; true → issues synced from Jira/Azure. A project never has both.",
      "EXTERNAL (Jira/Azure-integrated) projects: only start, page and limit apply — filter and sort are IGNORED. To find a specific external issue, page through the results and match on ext_entityKey (QMetry key, e.g. TEP-IS-3) or ext_externalKey (Jira/Azure key, e.g. ZPS-1).",
      "The filter/sort guidance below applies to INTERNAL issues only.",
      'For search by issues key (like MAC-IS-1684), use filter: \'[{"type":"string","value":"MAC-IS-1684","field":"entityKeyId"}]\'',
      "RELEASE/CYCLE FILTERING: Use release and cycle IDs, not names, for filtering",
      'For release filter: \'[{"value":[releaseId],"type":"list","field":"release"}]\'',
      'For cycle filter: \'[{"value":[cycleId],"type":"list","field":"cycle"}]\'',
      'For combined release+cycle: \'[{"value":[releaseId],"type":"list","field":"release"},{"value":[cycleId],"type":"list","field":"cycle"}]\'',
      "Get release IDs from 'Fetch Releases' and cycle IDs from 'Fetch Cycles' before filtering",
      "FILTER FIELDS: name, stateAlias, typeAlias, entityKeyId, createdDate, createdByAlias, updatedDate, updatedByAlias, createdSystem, dfOwner, priorityAlias, linkedTcrCount, linkedRqCount, attachmentCount, componentAlias, environmentText",
      "SORT FIELDS: entityKey, name, typeAlias, stateAlias, createdDate, createdByAlias, updatedDate, updatedByAlias, priorityAlias, createdSystem, linkedTcrCount, linkedRqCount, dfOwner, attachmentCount, environmentText",
      "For multiple entity keys, use comma-separated values in filter",
      "Use pagination for large result sets (start, page, limit parameters)",
      "This tool is essential for defect management and issue tracking",
      "Critical for quality assurance and defect lifecycle analysis",
      "Use for compliance reporting and issue traceability",
      "Helps maintain visibility into project defects and issues",
    ],
    outputDescription:
      "JSON object with 'data' array and 'total'. Each issue has 'id' (numeric defect ID — use this as defectId for Fetch Issue Details); there is no 'DefectId' field — 'id' is the defect identifier. " +
      "Internal issues carry 'entityKey', 'name' and other QMetry fields. " +
      "External (Jira/Azure) issues carry ext_-prefixed fields: ext_entityKey (QMetry key), ext_externalKey (Jira/Azure key), ext_name (summary), ext_type, ext_status, ext_priority, ext_reporter, ext_projectName, ext_createdOn, ext_updatedOn, plus trackerURL, inJqlFilterScope, externalID and linked Tc/Tcr/Rq counts.",
    readOnly: true,
    idempotent: true,
    openWorld: false,
  },
  {
    title: "Fetch Linked Issues of Test Case Run",
    toolset: "Issues",
    summary:
      "List the issues linked (or, with getLinked=false, not linked) to ONE test case run, identified by entityId = its tcRunID. " +
      "Run level: for a whole execution (test suite run) use 'Fetch Issues Linked to Execution'; for a test case across all runs use 'Fetch Issues Linked to Test Case'.",
    handler: QMetryToolsHandlers.FETCH_LINKED_ISSUES_BY_TESTCASE_RUN,
    inputSchema: LinkedIssuesByTestCaseRunArgsSchema,
    purpose:
      "Defect traceability for one execution of one test case: which issues were logged against that run.",
    useCases: [
      "Show the defects logged against a failed test case run",
      "Find issues NOT yet linked to a test case run (before linking one)",
    ],
    examples: [
      {
        description: "Issues linked to test case run 1121218",
        parameters: { projectKey: "MAC", entityId: 1121218 },
        expectedOutput:
          "data[] of linked issues with dfId, entityKey, summary, issueState",
      },
      {
        description: "Issues NOT linked to the run",
        parameters: { projectKey: "MAC", entityId: 1121218, getLinked: false },
        expectedOutput: "data[] of issues that are not linked to the run",
      },
      {
        description: "Linked issues created after a date",
        parameters: {
          projectKey: "MAC",
          entityId: 1121218,
          filter:
            '[{"type":"date","value":"2024-01-01","field":"createdDate","comparison":"gt"}]',
        },
        expectedOutput: "Linked issues created after 2024-01-01",
      },
    ],
    hints: [
      "entityId must be a tcRunID taken from a response, never an ID the user typed for a suite, run or test case: suite → 'Fetch Executions by Test Suite' (tsRunID) → 'Fetch Test Case Runs by Test Suite Run' (tcRunID); test case → 'Fetch Test Case Executions' (tcRunID).",
      ...linkedListFilterHints(
        "entityKeyId, environmentText (string); typeAlias, stateAlias, priorityAlias, componentAlias, createdByAlias, updatedByAlias, dfOwner, createdSystem, affectedRelease, affectedCycles (list); createdDate, updatedDate (date, with comparison 'gt' or 'lt'); linkedTcrCount, linkedRqCount, attachmentCount (numeric)",
      ),
      "Exception: IDs for the affectedRelease and affectedCycles filters are not in 'Fetch Custom Lists'. Use the releaseId from 'Fetch Releases' and the cycleId from 'Fetch Cycles'.",
    ],
    outputDescription:
      "{ data: issue rows (dfId, entityKey, summary, issueType, issueState, issuePriority, linkageLevel, tcRunID, executedVersion, release, cycle, platform, …), total, filter }",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Link Issues to Testcase Run",
    toolset: "Issues",
    summary: "Link one or more issues to a QMetry Testcase Run (execution).",
    handler: QMetryToolsHandlers.LINK_ISSUES_TO_TESTCASE_RUN,
    inputSchema: LinkIssuesToTestcaseRunArgsSchema,
    purpose:
      "Link existing QMetry issues to a specific Testcase Run (execution) by providing their IDs. " +
      "This is used to associate defects with a test execution for traceability and reporting.",
    useCases: [
      "Link a single issue to a testcase run",
      "Link multiple issues to a testcase run",
      "Automate defect association during test execution",
      "Maintain traceability between defects and test runs",
    ],
    examples: [
      {
        description: "Link one issue to a testcase run",
        parameters: { projectKey: "MAC", issueIds: ["5054834"], tcrId: 567890 },
        expectedOutput:
          "Issue 5054834 linked to testcase run 567890 successfully.",
      },
      {
        description: "Link multiple issues to a testcase run",
        parameters: {
          projectKey: "MAC",
          issueIds: ["5054834", "5054835"],
          tcrId: 567890,
        },
        expectedOutput:
          "Issues 5054834, 5054835 linked to testcase run 567890 successfully.",
      },
    ],
    hints: [
      "if you have pass issue key (VT-IS-5, MAC-IS-10 etc.) then first fetch issue by issue key to get issue id.",
      "To get the issueIds, call the Fetch issues linked with testcases tool and use data[<index>].defectID from the response.",
      "To get the tcrId, call the Execution/Fetch Testcase Run ID tool and use data[<index>].tcRunID from the response.",
      "Both issueIds and tcrId are required.",
      "You can link multiple issues at once by providing an array of IDs.",
    ],
    outputDescription: "JSON object with linkage status and details.",
    readOnly: false,
    idempotent: false,
  },
  {
    title: "Fetch Issues Linked to Execution",
    toolset: "Issues",
    summary:
      "Get the issues/defects linked to a test execution (test suite run) in QMetry." +
      "ALWAYS show the execution header (Test Suite Key, Test Suite Summary, Release, Cycle, Platform) and the total count, then the issues as a table: Issue Key | Summary | Type | State | Priority.",
    handler: QMetryToolsHandlers.FETCH_ISSUES_LINKED_TO_EXECUTION,
    inputSchema: IssuesLinkedToExecutionArgsSchema,
    purpose:
      "Retrieve the issues linked to one execution (test suite run), identified by its tsRunID. " +
      "An execution is uniquely identified by the combination Test Suite + Release + Cycle + Platform. " +
      "If the user gives the tsRunID, use it directly. Otherwise ALL FOUR (Test Suite, Release, Cycle, Platform) are required to resolve the tsRunID " +
      "through the 'Fetch Executions by Test Suite' tool — if any of the four is missing, ask the user for it instead of guessing.",
    useCases: [
      "List the defects linked to a specific test execution",
      "Check which issues were raised against a test suite run for a given release, cycle and platform",
      "Review issue state and priority for an execution before sign-off",
      "Traceability between executions and defects",
    ],
    examples: [
      {
        description: "Get issues linked to execution with tsRunID 819218",
        parameters: { projectKey: "MAC", tsRunID: 819218 },
        expectedOutput:
          "Execution: PT-TS-1 — All Test Cases Suite | Release: Default Release | Cycle: Default Cycle | Platform: No Platform\n" +
          "Total linked issues: 1\n" +
          "| Issue Key | Summary | Type | State | Priority |\n" +
          "| PT-IS-1   | Login fails on submit | Bug | Open | Blocker |",
      },
      {
        description:
          "Get the second page of issues linked to execution 819218 (10 per page)",
        parameters: {
          projectKey: "MAC",
          tsRunID: 819218,
          page: 2,
          start: 10,
          limit: 10,
        },
        expectedOutput:
          "Header, total count and issues 11-20 linked to the execution",
      },
    ],
    hints: [
      "HOW TO GET tsRunID:",
      "A) If the user provides the execution / test suite run ID, pass it directly as tsRunID.",
      "B) Otherwise the user MUST provide all four: Test Suite, Release, Cycle and Platform. If any is missing, ASK the user for it — do not assume defaults.",
      "   1. Resolve the test suite numeric ID (tsID) with 'Fetch Test Suites' (data[<index>].id; e.g. filter by entityKeyId for a key like PT-TS-1).",
      "   2. Resolve the release and cycle IDs with one 'Fetch Cycles' call (releaseName and filter.name; each row has releaseId and cycleId), and the platform ID with 'Fetch Platforms'.",
      "   3. Call 'Fetch Executions by Test Suite' with tsID and filter " +
        '\'[{"type":"list","value":[releaseId],"field":"releaseID"},{"type":"list","value":[cycleId],"field":"cycleID"},{"type":"list","value":[platformId],"field":"platformID"}]\'.',
      "   4. Take data[<index>].tsRunID from the matching execution and pass it as tsRunID.",
      "   - If exactly one execution matches, use it.",
      "   - If MORE THAN ONE execution matches, show the matches (test suite, release, cycle, platform, tsRunID) and ASK the user to pick one. Do not pick for them.",
      "   - If NONE match, tell the user no execution exists for that combination and do not call this tool.",
      "CRITICAL: the parameter name is 'tsRunID' (capital R) — not 'tsrunID' as used by 'Fetch Test Case Runs by Test Suite Run'.",
      "Filtering and sorting are not supported by this tool yet.",
      "DISPLAY RULES:",
      "1. ALWAYS show the response 'header' first: Test Suite Key (testSuiteKey), Test Suite Summary (testSuiteSummary), Release (release), Cycle (cycle), Platform (platform).",
      "2. ALWAYS show the total count ('total').",
      "3. Show the 'data' array as a table with columns: Issue Key (entityKey) | Summary (summary) | Type (issueType) | State (issueState) | Priority (issuePriority).",
      "4. If the user asks for other fields (e.g. associatedCycle, attachmentCount, linkedExecutionCount, dfId), add those columns.",
      "5. If 'total' is 0, still show the header and say no issues are linked to this execution.",
      "6. If 'total' is greater than the rows returned, say more issues exist and offer the next page (increase page/start).",
      "dfId in each row is the numeric issue ID — use it as defectId for 'Fetch Issue Details'.",
    ],
    outputDescription:
      "JSON object with 'header' (testSuiteKey, testSuiteSummary, release, cycle, platform), 'total' (number of linked issues), " +
      "and 'data' array of issues (dfId, entityKey, summary, issuePriority, issueState, issueType, associatedCycle, attachmentCount, linkedExecutionCount).",
    readOnly: true,
    idempotent: true,
    openWorld: false,
  },
  {
    title: "Fetch Issue Executions",
    toolset: "Issues",
    summary:
      "Get test case executions linked to a QMetry-native (non-Jira) defect/issue. " +
      "ALWAYS present results as a unified table: Test Suite Key | Test Suite Name | Release | Cycle | Platform | Executed Version | Execution Status | <UDF Label columns…>. " +
      "NEVER show a separate type+value UDF breakdown — always combine identification fields and UDF values in one table per execution row.",
    handler: QMetryToolsHandlers.FETCH_ISSUE_EXECUTIONS,
    inputSchema: IssueExecutionsArgsSchema,
    purpose:
      "Retrieve all test case execution runs that are linked to a specific QMetry-native defect or issue. " +
      "This tool is for local QMetry issues only (not Jira-integrated projects). " +
      "Returns execution details including test case name, run status, platform, release/cycle, and UDF fields. " +
      "The issue execution API (/rest/execution/getExecutionsForIssue) already returns Test Run UDF saved values in each row's udfjson field. " +
      "This tool parses that udfjson and enriches it with Test Run UDF metadata so all configured UDF fields are included, even when a value is empty. " +
      "Do NOT call 'Fetch Test Run UDF Values' after this tool for issue execution UDFs; that generic UDF tool uses the test-suite-run execution API, which is not the correct issue execution source. " +
      "To get linkedAssetId, call Fetch Defects or Issues tool and use data[<index>].id from the response. " +
      "IMPORTANT: Every execution record always contains key identification fields — " +
      "Test Suite Key (tsEntityKey), Test Suite Name (tsName), Release (releaseName), Cycle (cycleName), " +
      "Platform (platformName), Executed Version (executedVersion), and Test Run UDF values (testRunUdfs). " +
      "These MUST always be shown in the response so users can identify which test suite run each execution belongs to.",
    useCases: [
      "Get all test executions linked to a specific defect",
      "Audit which test cases were run against a given issue",
      "Filter executions by run status (failed, passed, etc.) for an issue",
      "Filter executions by platform/environment for an issue",
      "Filter executions by tester/executor for an issue",
      "Show archived and active test suite executions for an issue",
      "View UDF (custom field) values on executions linked to an issue",
      "Track test coverage and execution progress for a defect",
    ],
    examples: [
      {
        description: "Get all executions linked to issue ID 9598240",
        parameters: {
          projectKey: "MAC",
          linkedAssetId: 9598240,
        },
        expectedOutput:
          "Present as ONE unified table — never as a separate type+value UDF breakdown. Example:\n" +
          "| Test Suite Key | Test Suite Name  | Release | Cycle   | Platform | Executed Version | Execution Status | Tested By | Environments UDF     | Execution Type |\n" +
          "| MAC-TS-42      | Regression Suite | R1      | Sprint1 | Chrome   | 1               | Failed           | varis     | chrome, edge, safari | Functional     |\n" +
          "| MAC-TS-43      | Login Suite      | R1      | Sprint1 | Firefox  | 2               | Blocked          | john      | firefox              | Regression     |\n" +
          "Columns in order: Test Suite Key (tsEntityKey) | Test Suite Name (tsName) | Release (releaseName) | Cycle (cycleName) | Platform (platformName) | Executed Version (executedVersion) | Execution Status (runStatusName) | then one column per UDF label. " +
          "Use the UDF 'label' as column header. Show null UDF values as '-'.",
      },
      {
        description: "Get executions with pagination (page 1, 20 records)",
        parameters: {
          projectKey: "MAC",
          linkedAssetId: 9598240,
          page: 1,
          start: 0,
          limit: 20,
        },
        expectedOutput: "First 20 executions linked to the issue",
      },
      {
        description: "Filter executions by run status (failed or passed)",
        parameters: {
          projectKey: "MAC",
          linkedAssetId: 9509016,
          filter:
            '[{"type":"list","field":"runStatusName","value":["failed","passed"]}]',
          page: 1,
          start: 0,
          limit: 20,
        },
        expectedOutput: "Executions with failed or passed status for the issue",
      },
      {
        description: "Filter executions by test case name",
        parameters: {
          projectKey: "MAC",
          linkedAssetId: 9509016,
          filter: '[{"type":"string","value":"login","field":"tcName"}]',
          page: 1,
          start: 0,
          limit: 20,
        },
        expectedOutput: "Executions where test case name contains 'login'",
      },
      {
        description: "Filter by platform, status, and tester",
        parameters: {
          projectKey: "MAC",
          linkedAssetId: 9509016,
          filter:
            '[{"type":"list","field":"runStatusName","value":["failed"]},{"type":"list","field":"platformID","value":[100145]},{"type":"list","field":"executionCreatedByLoginAlias","value":["Varis Khan"]}]',
          page: 1,
          start: 0,
          limit: 20,
        },
        expectedOutput:
          "Failed executions on platform 100145 created by Varis Khan",
      },
      {
        description:
          "Filter by status and include archived test suite executions",
        parameters: {
          projectKey: "MAC",
          linkedAssetId: 9509016,
          filter:
            '[{"type":"list","field":"runStatusName","value":["failed","passed"]},{"value":[1,0],"type":"list","field":"isTestSuiteArchived"}]',
          page: 1,
          start: 0,
          limit: 20,
        },
        expectedOutput:
          "Executions with failed/passed status including archived test suites",
      },
      {
        description: "Filter by execution version and linkage level",
        parameters: {
          projectKey: "MAC",
          linkedAssetId: 9509016,
          filter:
            '[{"type":"string","value":"1","field":"executedVersion"},{"type":"string","value":"Test Case","field":"linkageLevel"}]',
          page: 1,
          start: 0,
          limit: 20,
        },
        expectedOutput: "Executions at Test Case linkage level for version 1",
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
      "| MAC-TS-42      | Login Suite     | R1      | S1    | Chrome   | v1               | Failed           | varis         | chrome, edge  | ... |",
      "",
      "MANDATORY COLUMNS (always first, in this order):",
      "  1. Test Suite Key    → tsEntityKey    (e.g. 'MAC-TS-42')",
      "  2. Test Suite Name   → tsName         (test suite display name)",
      "  3. Release           → releaseName",
      "  4. Cycle             → cycleName",
      "  5. Platform          → platformName",
      "  6. Executed Version  → executedVersion",
      "  7. Execution Status  → runStatusName",
      "  8. Tested By         → executionCreatedByLoginAlias/testedBy when present",
      "  9+. One column per UDF field — use testRunUdfs[i].label as header, testRunUdfs[i].value as cell.",
      "",
      "Null UDF values → show as '-'. If hasTcRunUdf is false, show columns 1-8 only.",
      "ISSUE EXECUTION UDF SOURCE — CRITICAL:",
      "Do NOT call 'Fetch Test Run UDF Values' for issue execution UDFs.",
      "Do NOT create or use another issue-specific UDF fetch tool.",
      "Use this tool's response directly: it calls /rest/execution/getExecutionsForIssue for execution rows, parses each row's udfjson for saved UDF values, and uses Test Run UDF metadata to include all configured UDF labels with null/empty values.",
      "=== END MANDATORY RESPONSE FORMAT ===",
      "",
      "CRITICAL: linkedAssetId is REQUIRED - this is the numeric defect ID from QMetry (not entity key like VKT-IS-5)",
      "HOW TO GET linkedAssetId: Call Fetch Defects or Issues tool → use data[<index>].id from the response",
      "AUTO-RESOLVE: If user provides an issue entity key (e.g. VKT-IS-5, MAC-IS-10), first call Fetch Defects or Issues with that entity key as filter, extract data[<index>].id, then use it as linkedAssetId",
      'AUTO-RESOLVE FILTER EXAMPLE: to resolve VKT-IS-5 → use filter \'[{"type":"string","value":"VKT-IS-5","field":"entityKeyId"}]\' in Fetch Defects or Issues tool',
      "This tool supports QMetry-native issues only — do NOT use for Jira-integrated projects",
      "API SOURCE: Execution rows and saved UDF values come from /rest/execution/getExecutionsForIssue. The udfjson field contains saved Test Run UDF values, e.g. Tested_By, execution_type, Country_mcp_udf, environments_udf.",
      "METADATA SOURCE: This tool also calls Test Run UDF metadata once to get all available labels, fieldIDs, field types, list options (qmUDFList), and empty fields. Merge metadata fields with udfjson values by UDF name.",
      "RESPONSE FIELDS: hasTcRunUdf=true means executions have UDF data; each execution includes a 'testRunUdfs' array with ALL project-defined UDF fields",
      "ALL UDF FIELDS: ALL project-defined Test Run UDF fields are returned for every execution — including fields not yet set (value: null)",
      "Each element in testRunUdfs: { name, label, fieldID, fieldType, value } — use fieldID when calling 'Bulk Update Test Run UDFs'",
      "VALUE RESOLUTION: For LOOKUPLIST and MULTILOOKUPLIST fields, values are resolved from their internal uniqueLabel key to the human-readable display name using qmUDFList lookup options. Always display the resolved name, not the raw uniqueLabel.",
      'EXAMPLE testRunUdfs: [{ "name": "TRString", "label": "TR String", "fieldID": 229241, "fieldType": "STRING", "value": "test" }, { "name": "lookup_browser", "label": "Lookup Browser MCP", "fieldID": 229433, "fieldType": "LOOKUPLIST", "value": "Chrome" }, { "name": "dateField", "label": "Date", "fieldID": 229255, "fieldType": "DATETIMEPICKER", "value": null }]',
      "FILTER FIELDS:",
      "  - tcName (string): filter by test case name substring",
      "  - linkageLevel (string): 'Test Case' or 'Test Step'",
      "  - executedVersion (string): version number as string e.g. '1'",
      '  - runStatusName (list): e.g. ["failed","passed","in progress"]',
      "  - platformID (list): numeric platform IDs e.g. [100145]. Use platformId from 'Fetch Platforms'",
      '  - executionCreatedByLoginAlias (list): usernames/login aliases e.g. ["john.doe"]',
      "  - isTestSuiteArchived (list): [1] active only, [0] archived only, [1,0] both",
      'FILTER FORMAT: JSON string array — \'[{"type":"list","field":"runStatusName","value":["failed"]}]\'',
      "Multiple filter conditions are combined with AND logic",
      "Use pagination (page, start, limit) for large result sets",
      "Get platform IDs (platformId) from 'Fetch Platforms' before filtering by platformID",
      "Execution status names are case-sensitive — use lowercase: 'failed', 'passed', 'in progress', 'blocked', 'not run'",
      "hasTcRunUdf: false → No Test Run UDFs configured; testRunUdfs will not appear; a 'testRunUdfNote' field explains this.",
    ],
    outputDescription:
      "JSON object with 'data' array of execution records, 'hasTcRunUdf' boolean flag, and 'total' count. " +
      "Each execution record ALWAYS contains these mandatory identification fields: " +
      "'tsEntityKey' (Test Suite Key, e.g. 'MAC-TS-42'), 'tsName' (Test Suite Name), " +
      "'releaseName' (Release), 'cycleName' (Cycle), 'platformName' (Platform/environment), " +
      "'executedVersion' (Executed Version of the test case), 'runStatusName' (Execution Status label), " +
      "'tcRunID' (numeric Test Run ID), 'tcName' (Test Case Name), 'tcEntityKey' (Test Case Key), " +
      "and 'testRunUdfs' (array of objects each with name, label, fieldID, fieldType, value — use 'label' for display headers, null if not set). " +
      "For LOOKUPLIST and MULTILOOKUPLIST fields, 'value' contains the resolved human-readable display name (from qmUDFList), not the raw internal uniqueLabel key. " +
      "ALL project-defined UDF fields are always included, even those with no value. " +
      "When hasTcRunUdf is false, a 'testRunUdfNote' field provides a professional explanation instead.",
    readOnly: true,
    idempotent: true,
    openWorld: false,
  },
  {
    title: "Fetch Issues Linked to Test Case",
    toolset: "Issues",
    summary:
      "List the issues linked (or, with getLinked=false, not linked) to ONE test case, identified by its numeric tcID, across all its runs. " +
      "For the issues of a single run use 'Fetch Linked Issues of Test Case Run'.",
    handler: QMetryToolsHandlers.FETCH_ISSUES_LINKED_TO_TESTCASE,
    inputSchema: IssuesLinkedToTestCaseArgsSchema,
    purpose:
      "Defect traceability for a test case: every issue linked to it, directly or through its runs and steps.",
    useCases: [
      "Show all defects linked to test case MAC-TC-1684",
      "Find issues NOT linked to a test case",
    ],
    examples: [
      {
        description: "Issues linked to test case 4495658",
        parameters: { projectKey: "MAC", tcID: 4495658 },
        expectedOutput:
          "data[] of linked issues with DefectId, entityKey, summary, issueState",
      },
      {
        description: "Issues NOT linked to the test case",
        parameters: { projectKey: "MAC", tcID: 4495658, getLinked: false },
        expectedOutput: "data[] of issues that are not linked",
      },
      {
        description: "Linked issues whose summary contains 'login'",
        parameters: {
          projectKey: "MAC",
          tcID: 4495658,
          filter: '[{"type":"string","value":"login","field":"summary"}]',
        },
        expectedOutput: "Linked issues with 'login' in the summary",
      },
    ],
    hints: [
      "tcID is the numeric test case ID, not the key: for a key like MAC-TC-1684, call 'Fetch Test Cases' with an entityKeyId filter and use data[].tcID.",
      ...linkedListFilterHints(
        "summary (string); issueType, issuePriority, issueState (list)",
      ),
    ],
    outputDescription:
      "{ data: issue rows (DefectId, entityKey, summary, issueType, issueState, issuePriority, isDirectLinked, dfUsageCount, affectedRelease, …), total, filter }",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Fetch Issue Details",
    toolset: "Issues",
    summary:
      "Fetch full detail data for a QMetry issue including UDF field values",
    handler: QMetryToolsHandlers.FETCH_ISSUE_DETAILS,
    inputSchema: FetchIssueDetailsArgsSchema,
    purpose:
      "Get complete issue details including UDF values. Use this when you need UDF field data for a specific issue — the list API (Fetch Issues) omits UDF values.",
    useCases: [
      "Get UDF field values for a specific issue",
      "Retrieve full issue metadata including custom fields",
      "Inspect issue details before updating UDF values",
    ],
    examples: [
      {
        description: "Fetch details for issue with DefectId 1430676",
        parameters: { projectKey: "MAC", defectId: 1430676 },
        expectedOutput:
          "Full issue detail object with UDFTypeData map and all UDF field values including MUL1, TCR_STR, etc.",
      },
    ],
    hints: [
      "CRITICAL: Use 'data[<index>].id' from Fetch Issues/Defects response as 'defectId'. The list API response field is named 'id' — there is no 'DefectId' field in the list response. Do NOT guess or derive defectId from the entity key suffix.",
      'AUTO-RESOLVE: If user provides an issue entity key (e.g. VKMCP2-IS-1, MAC-IS-10), first call Fetch Defects or Issues with filter \'[{"type":"string","value":"VKMCP2-IS-1","field":"entityKeyId"}]\', then use \'data[<index>].id\' as defectId.',
      "UDF VALUES: Response includes a 'UDFTypeData' map with all UDF field values for the issue.",
      "WORKFLOW: To fetch issue UDF values — (1) Fetch Issues with entityKey filter → get data[0].id, (2) in parallel Fetch UDF Layout entityType='IS' pageName='DETAIL' → get field labels/types, (3) call this tool with defectId=data[0].id → read UDFTypeData.",
    ],
    outputDescription:
      "JSON object with data property containing full issue details including UDFTypeData map and all UDF field values",
    readOnly: true,
    idempotent: true,
  },
];
