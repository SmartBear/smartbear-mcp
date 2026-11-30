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
import type { QMetryToolParams } from "./types";

export const ISSUE_TOOLS: QMetryToolParams[] = [
  {
    title: "Create Defect or Issue",
    toolset: "Issues",
    summary:
      "Create a new defect/issue in QMetry: summary, type, priority, plus optional owner, labels, environment, affected release/cycles, UDF values and a link to a test case run. To change an existing issue, use 'Update Issue'.",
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
      "REQUIRED: summary, issueType, issuePriority. The title field is 'summary', not 'name'.",
      "DEFAULTS AND MANDATORY FIELDS ARE HANDLED BY THE SERVER: before creating, this tool fetches the issue layout (entityType='IS', pageName='ADD'), fills every configured default value (system fields and UDFs) for fields you left out, and checks all mandatory fields. Don't call 'Fetch UDF Layout' just to apply defaults.",
      "Call 'Fetch UDF Layout' (entityType='IS', pageName='ADD') only when the user gives UDF values (to get field names and list option IDs) or after a missing-mandatory-fields error.",
      "MANDATORY FIELDS WITHOUT A DEFAULT: if a mandatory field (UDF or system field) has no configured default and the user hasn't given a value, ask the user for it, then create. Never fill it with a placeholder or made-up value.",
      "MISSING MANDATORY FIELDS: if the tool returns '[createIssue] Missing mandatory fields: <labels>' (nothing was created) or QMetry returns 'CO.MANDATORY_FIELDS_MISSING' with a MISSING_FIELDS list, match each label to fields[].label or systemFields[].label from 'Fetch UDF Layout', ask the user for those values, then retry with them added.",
      "SYSTEM FIELD IDS come from 'Fetch QMetry Project Info' customListObjs: issueType → issueType[].id, issuePriority → issuePriority[].id, issueOwner → users[].id (match by name), component (labels) → component[].id passed as an array.",
      "NAME NOT FOUND: if the user names an owner that isn't in the project, leave issueOwner out and tell the user the issue was created without it. issueType and issuePriority are required, so if the named type or priority isn't found, tell the user and ask which available value to use.",
      "environment is free text (e.g. 'Chrome', 'Production'); no ID lookup needed.",
      "tcRunID is the test case run ID from 'Fetch Test Case Runs by Test Suite Run'; it links the new issue to that execution.",
      "RELEASE/CYCLE: resolve IDs with 'Fetch Releases and Cycles' (not project info). A release node's relID goes in affectedRelease: [relID]; a cycle under that release has cyclID for affectedCycles: [cyclID, ...]. Both are always arrays, even for one ID. If the release or cycle isn't found, omit both and say: 'Issue created without release/cycle association, as given release/cycle is not available in the current project.'",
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
    summary: "Update an existing QMetry issue by DefectId and/or entityKey.",
    handler: QMetryToolsHandlers.UPDATE_ISSUE,
    inputSchema: UpdateIssueArgsSchema,
    purpose:
      "REQUIRED WORKFLOW: Before calling this tool, call 'Fetch UDF Layout' (entityType='IS', pageName='DETAIL') to discover mandatory fields, default values, and valid list option IDs. " +
      "Skipping this causes missing or incorrect UDF values in updated records. " +
      "Update an existing QMetry issue by DefectId and/or entityKey. " +
      "Only fields provided will be updated. " +
      "Refer to the Create Issue tool for field mapping and valid values.",
    useCases: [
      "Update issue summary (title)",
      "Change issue priority, type, or owner",
      "Update affected release or cycles",
      "Update description or environment",
      "Bulk update using DefectId and/or entityKey",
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
        description: "Update issue priority",
        parameters: {
          projectKey: "MAC",
          DefectId: 118150,
          issuePriority: 189340,
        },
        expectedOutput: "Issue priority updated successfully.",
      },
      {
        description: "Update issue type",
        parameters: { projectKey: "MAC", DefectId: 118150, issueType: 189337 },
        expectedOutput: "Issue type updated successfully.",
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
      "=== DEFAULT VALUES — APPLY FOR ANY UNSET FIELD ===",
      "ALWAYS call 'Fetch UDF Layout' with entityType='IS', pageName='DETAIL' before updating.",
      "defaultValues (from Fetch UDF Layout, i.e. qmDefaultValue.IS): { fieldName: defaultValueId } — sweep ALL entries.",
      "  defaultValues can contain BOTH system field defaults AND UDF field defaults — handle each differently:",
      "  → SYSTEM field defaults (fields in qmSDF.IS, e.g. component/Labels, issueType, issuePriority): route to TOP-LEVEL params, NOT to udfFields.",
      "     - MULTILOOKUPLIST system fields (e.g. component): default is a single ID — wrap in array: component: [5232632].",
      "     - LOOKUPLIST system fields (e.g. issueType, issuePriority): default is a single ID — use directly.",
      "  → UDF field defaults (fields in qmUDF.IS, e.g. str1, lookup19, age19): route to udfFields param.",
      "  For EACH key in defaultValues: if user did not explicitly provide that field → include it in payload using default, routed correctly.",
      "  This applies to non-mandatory fields too (e.g. component/Labels). Omitting them = data loss.",
      "  IMPORTANT: QMetry's API sometimes returns 'defaultValues: {}' (empty) — if so, skip auto-apply and ask user for mandatory fields without defaults.",
      "systemFields (from qmSDF.IS): isMandatory=true fields must retain a valid value after update.",
      "  IMPORTANT: QMetry's API sometimes returns 'systemFields: []' (empty). If so, treat summary, issueType, issuePriority as always mandatory.",
      "fields/UDF (from qmUDF.IS): isMandatory=true UDF fields must be included if being changed.",
      "=== END DEFAULT VALUES ===",
      "",
      "=== DATE FIELDS ===",
      "The server converts every DATETIMEPICKER UDF value (udfFields and step UDFs) to the project's date format before sending. Do NOT call 'Fetch QMetry Project Info' just to read the date format.",
      "Send dates as ISO 'YYYY-MM-DD' (e.g. the user says '25 Dec 2024' -> send '2024-12-25'). ISO is never ambiguous; other forms such as '03/04/2024' are read using the project's day/month order.",
      "=== END DATE FIELDS ===",
      "",
      "To get the DefectId, call the Issue/Fetch issue tool and use data[<index>].id from the response.",
      "if you have pass issue key (VT-IS-5, MAC-IS-10 etc.) then first fetch issue by issue key to get issue id.",
      "Along with DefectId, pass only those fields which are to be updated.",
      "Refer to the Create Issue tool for valid field mappings and values.",
      "You can update summary, priority, type, affectedRelease, affectedCycles, description, sync_with, issueOwner, component, environment, tcRunID, etc.",
      "If you provide entityKey, it will be used for additional validation but DefectId is required.",
      "",
      "UDF (User Defined Fields) WORKFLOW FOR UPDATE:",
      "1. Call 'Fetch UDF Layout' with entityType='IS', pageName='DETAIL' to get field names, fieldIDs (projectUserFieldID), and list option IDs.",
      "   IF listOptions[field.listName] is empty after Fetch UDF Layout, the tool already tried a metadata fallback. " +
        "   If STILL empty, ask the user to provide the option ID from the QMetry UI — do NOT guess numeric IDs.",
      "2. For LOOKUPLIST fields: pick one ID from listOptions[field.listName][].id.",
      "3. For MULTILOOKUPLIST fields: pick array of IDs; also pass alias flat key (e.g., fieldNameAlias: 'Option Label').",
      "4. For CASCADINGLIST fields: pick parent ID + fetch child with 'Fetch Cascade Child Values'. Pass { parent: parentId, child: childId }.",
      "5. Pass BOTH 'udfFields' (flat root values) AND 'UDF' wrapper (with fieldID) — both required for update.",
      "   Example: udfFields: { is_field: 'value' }, UDF: { is_field: { fieldID: 3001, value: 'value' } }",
      "6. Mandatory UDF fields (isMandatory=true) MUST be included.",
    ],
    outputDescription: "JSON object with update status and details.",
    readOnly: false,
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
      "The tool checks project info (isExtTrackerConfigured) itself and returns the right kind automatically — " +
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
      "INTERNAL vs EXTERNAL: the tool reads isExtTrackerConfigured from project info. false → internal QMetry issues; true → issues synced from Jira/Azure. A project never has both.",
      "EXTERNAL (Jira/Azure-integrated) projects: only start, page and limit apply — filter and sort are IGNORED. To find a specific external issue, page through the results and match on ext_entityKey (QMetry key, e.g. TEP-IS-3) or ext_externalKey (Jira/Azure key, e.g. ZPS-1).",
      "The filter/sort guidance below applies to INTERNAL issues only.",
      'For search by issues key (like MAC-IS-1684), use filter: \'[{"type":"string","value":"MAC-IS-1684","field":"entityKeyId"}]\'',
      "RELEASE/CYCLE FILTERING: Use release and cycle IDs, not names, for filtering",
      'For release filter: \'[{"value":[releaseId],"type":"list","field":"release"}]\'',
      'For cycle filter: \'[{"value":[cycleId],"type":"list","field":"cycle"}]\'',
      'For combined release+cycle: \'[{"value":[releaseId],"type":"list","field":"release"},{"value":[cycleId],"type":"list","field":"cycle"}]\'',
      "Get release/cycle IDs from 'Fetch Releases and Cycles' tool before filtering",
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
      "Get issues that are linked (or not linked) to a specific test case run in QMetry",
    handler: QMetryToolsHandlers.FETCH_LINKED_ISSUES_BY_TESTCASE_RUN,
    inputSchema: LinkedIssuesByTestCaseRunArgsSchema,
    purpose:
      "CRITICAL: This tool requires entityId which is the Test Case Run ID (tcRunID), NOT any other ID! " +
      "When user asks for 'linked issues of test execution' or 'linked issues of test suite' or 'linked issues of test run', " +
      "you MUST first fetch the test run data to get the proper tcRunID values, then use those as entityId. " +
      "NEVER use user-provided IDs directly as entityId without validation! " +
      "This tool retrieves issues linked to specific test case runs for defect tracking and traceability analysis.",
    useCases: [
      "Get all issues linked to a specific test case run for defect tracking",
      "Find issues that are NOT linked to a test case run (gap analysis)",
      "Generate defect reports and traceability matrix for test case runs",
      "Monitor issue resolution progress for specific test case executions",
      "Analyze test execution quality by examining linked defects",
      "Filter issues by type, priority, status, or owner for test case runs",
      "Audit issue-test case run relationships for compliance",
      "Track defect lifecycle in relation to test execution results",
      "Quality assurance - ensure proper issue tracking for failed test runs",
      "Impact analysis - see which issues affect specific test executions",
    ],
    examples: [
      {
        description: "Get all issues linked to test case run ID 1121218",
        parameters: {
          projectKey: "MAC",
          entityId: 1121218,
          getColumns: true,
          getLinked: true,
        },
        expectedOutput:
          "List of issues linked to the test case run with issue details, status, and metadata",
      },
      {
        description: "Get issues NOT linked to test case run (gap analysis)",
        parameters: {
          projectKey: "MAC",
          entityId: 1121218,
          getColumns: true,
          getLinked: false,
        },
        expectedOutput:
          "List of issues that are NOT linked to test case run for gap analysis",
      },
      {
        description: "Filter linked issues by issue type and status",
        parameters: {
          projectKey: "MAC",
          entityId: 1121218,
          getColumns: true,
          getLinked: true,
          filter:
            '[{"type":"list","value":[1],"field":"typeAlias"},{"type":"list","value":[1,2],"field":"stateAlias"}]',
        },
        expectedOutput: "Bug type issues in Open or In Progress status",
      },
      {
        description: "Search linked issues by name and priority",
        parameters: {
          projectKey: "MAC",
          entityId: 1121218,
          getColumns: true,
          getLinked: true,
          filter:
            '[{"type":"string","value":"login","field":"name"},{"type":"list","value":[1],"field":"priorityAlias"}]',
        },
        expectedOutput: "High priority issues containing 'login' in their name",
      },
      {
        description: "Filter issues by date range and entity key",
        parameters: {
          projectKey: "MAC",
          entityId: 1121218,
          getColumns: true,
          getLinked: true,
          filter:
            '[{"value":"2024-01-01","type":"date","field":"createdDate","comparison":"gt"},{"value":"2024-12-31","type":"date","field":"createdDate","comparison":"lt"},{"type":"string","value":"BUG-001,BUG-002","field":"entityKeyId"}]',
        },
        expectedOutput: "Specific issues created within date range",
      },
      {
        description: "Filter issues by owner and created system",
        parameters: {
          projectKey: "MAC",
          entityId: 1121218,
          getColumns: true,
          getLinked: true,
          filter:
            '[{"type":"list","value":[123],"field":"dfOwner"},{"type":"list","value":["QMetry"],"field":"createdSystem"}]',
        },
        expectedOutput: "Issues owned by specific user and created in QMetry",
      },
    ],
    hints: [
      "WORKFLOW CRITICAL: NEVER use user-provided IDs directly as entityId!",
      "ALWAYS fetch execution data first to get proper tcRunID values!",
      "",
      "WHEN USER ASKS: 'fetch linked issues of test suite [ID]' OR 'linked issues of test run [ID]':",
      "STEP 1: Identify what type of ID the user provided",
      "STEP 2A: If Test Suite ID → fetch executions by test suite → get tsRunID → fetch test runs → get tcRunID",
      "STEP 2B: If Test Run ID → fetch test case runs by test suite run → get tcRunID",
      "STEP 2C: If Test Case ID → fetch test case executions → get tcRunID",
      "STEP 3: Use tcRunID as entityId for this tool",
      "",
      "ID HIERARCHY: Test Suite → Test Suite Runs → Test Case Runs (tcRunID = entityId)",
      "ID HIERARCHY: Test Case → Test Case Executions (tcRunID = entityId)",
      "",
      "CRITICAL: entityId parameter is REQUIRED - this is the Test Case Run numeric ID (tcRunID)",
      "HOW TO GET entityId:",
      "1. Call appropriate execution APIs to get test case runs",
      "2. From the response, extract data[<index>].tcRunID",
      "3. Use tcRunID as entityId for this tool",
      "4. Example: tcRunID 1121218 becomes entityId: 1121218",
      "",
      "getLinked=true (default): Returns issues that ARE linked to the test case run",
      "getLinked=false: Returns issues that are NOT linked to the test case run (useful for gap analysis)",
      "istcrFlag=true (default): Set to true for test case run operations",
      "getColumns=true (default): Include column metadata in response",
      "",
      "FILTER CAPABILITIES: Support extensive filtering by issue properties",
      "FILTER FIELDS: name (string), typeAlias (list), stateAlias (list), entityKeyId (string), createdDate (date with comparison), createdByAlias (list), updatedDate (date with comparison), createdSystem (list), updatedByAlias (list), dfOwner (list), priorityAlias (list), linkedTcrCount (numeric), linkedRqCount (numeric), attachmentCount (numeric), componentAlias (list), environmentText (string), affectedRelease (list)",
      "ISSUE TYPE IDs: Typically 1=Bug, 2=Enhancement, 3=Task (verify with your QMetry instance)",
      "ISSUE STATE IDs: Typically 1=Open, 2=In Progress, 3=Resolved, 4=Closed (verify with your QMetry instance)",
      "ISSUE PRIORITY IDs: Typically 1=High, 2=Medium, 3=Low (verify with your QMetry instance)",
      "DATE FILTERING: Use 'gt' (greater than) and 'lt' (less than) comparisons for date fields",
      "ENTITY KEY SEARCH: Use comma-separated values for multiple issue keys",
      "CREATED SYSTEM: Use 'QMetry' or 'JIRA' to filter by creation system",
      "OWNER IDs: Use numeric user IDs from QMetry user management",
      "COMPONENT/LABEL IDs: Use numeric IDs for component/label filtering",
      "ENVIRONMENT TEXT: Filter by environment description text",
      "AFFECTED RELEASE: Use release IDs for filtering by affected releases",
      "LINKED COUNT FILTERS: Use numeric values for linkedTcrCount, linkedRqCount, attachmentCount",
      "Multiple filter conditions are combined with AND logic",
      "Use pagination for large result sets (start, page, limit parameters)",
      "This tool is essential for defect tracking and traceability audits",
      "Critical for understanding test execution quality and issue relationships",
      "Use for compliance reporting and issue lifecycle management",
      "Helps establish relationships between test failures and reported issues",
      "Essential for impact analysis when test case runs change or fail",
    ],
    outputDescription:
      "JSON object with issues array containing issue details, priorities, status, owner information, and linkage metadata",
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
      "   2. Resolve release and cycle IDs with 'Fetch Releases and Cycles', and the platform ID with 'Fetch Platforms'.",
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
      "  - platformID (list): numeric platform IDs e.g. [100145]. Get from FETCH_PLATFORMS tool",
      '  - executionCreatedByLoginAlias (list): usernames/login aliases e.g. ["john.doe"]',
      "  - isTestSuiteArchived (list): [1] active only, [0] archived only, [1,0] both",
      'FILTER FORMAT: JSON string array — \'[{"type":"list","field":"runStatusName","value":["failed"]}]\'',
      "Multiple filter conditions are combined with AND logic",
      "Use pagination (page, start, limit) for large result sets",
      "Get platform IDs using the FETCH_PLATFORMS tool before filtering by platformID",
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
      "Get issues that are linked (or not linked) to a specific test case in QMetry",
    handler: QMetryToolsHandlers.FETCH_ISSUES_LINKED_TO_TESTCASE,
    inputSchema: IssuesLinkedToTestCaseArgsSchema,
    purpose:
      "Retrieve issues/defects that are linked to a specific test case. " +
      "This tool provides traceability between test cases and issues, helping with " +
      "defect tracking, impact analysis, and test case validation. " +
      "The getLinked parameter is optional and defaults to true for fetching linked issues.",
    useCases: [
      "Get all issues linked to a specific test case for defect tracking",
      "Find issues that are NOT linked to a test case (gap analysis)",
      "Generate traceability reports between test cases and issues",
      "Filter issues by type, priority, status, or owner",
      "Monitor issue resolution progress for specific test cases",
      "Audit issue-test case relationships for compliance",
      "Filter issues by summary content or execution version",
      "Get issue details for test execution planning",
      "Track linkage level (Test Case vs Test Step level)",
      "Quality assurance - ensure proper issue tracking",
    ],
    examples: [
      {
        description:
          "Get all issues linked to test case ID 4495658 (default behavior)",
        parameters: { projectKey: "MAC", tcID: 4495658 },
        expectedOutput:
          "List of issues linked to the test case with issue details, status, and metadata",
      },
      {
        description: "Get all issues linked to test case ID 4495658 (explicit)",
        parameters: { projectKey: "MAC", tcID: 4495658, getLinked: true },
        expectedOutput:
          "List of issues linked to the test case with issue details, status, and metadata",
      },
      {
        description: "Get issues NOT linked to test case (gap analysis)",
        parameters: { projectKey: "MAC", tcID: 4495658, getLinked: false },
        expectedOutput: "List of issues that are NOT linked to the test case",
      },
      {
        description: "Get linked issues with pagination",
        parameters: {
          projectKey: "MAC",
          tcID: 4495658,
          getLinked: true,
          limit: 25,
          page: 1,
        },
        expectedOutput: "Paginated list of issues linked to the test case",
      },
      {
        description:
          "Filter linked issues by summary content (using default getLinked=true)",
        parameters: {
          projectKey: "MAC",
          tcID: 4495658,
          filter: '[{"value":"login","type":"string","field":"summary"}]',
        },
        expectedOutput:
          "Issues linked to test case that contain 'login' in their summary",
      },
      {
        description: "Filter linked issues by status and priority",
        parameters: {
          projectKey: "MAC",
          tcID: 4495658,
          getLinked: true,
          filter:
            '[{"value":[1,2],"type":"list","field":"issueState"},{"value":[1],"type":"list","field":"issuePriority"}]',
        },
        expectedOutput: "High priority issues in Open or In Progress status",
      },
      {
        description: "Filter issues by execution version",
        parameters: {
          projectKey: "MAC",
          tcID: 4495658,
          getLinked: true,
          filter: '[{"value":"2","type":"string","field":"executedVersion"}]',
        },
        expectedOutput: "Issues linked to version 2 of the test case execution",
      },
    ],
    hints: [
      "CRITICAL: tcID parameter is REQUIRED - this is the Test Case numeric ID",
      "getLinked parameter is OPTIONAL - defaults to true if not provided",
      "HOW TO GET tcID:",
      "1. Call FETCH_TEST_CASES with filter on entityKeyId to resolve test case key to numeric ID",
      "2. From response, use data[index].tcID field",
      "3. Example: MAC-TC-1684 → tcID: 4495658",
      "getLinked=true (default): Returns issues that ARE linked to the test case",
      "getLinked=false: Returns issues that are NOT linked to the test case (useful for gap analysis)",
      "If getLinked is not specified, it defaults to true (linked issues)",
      "FILTER CAPABILITIES: Extensive filtering by issue properties",
      "FILTER FIELDS: summary (string), executedVersion (string), linkageLevel (string), issueType (list), issuePriority (list), issueState (list), owner (list)",
      "LINKAGE LEVEL: 'Test Case' for test case level links, 'Test Step' for step level links",
      "ISSUE TYPE IDs: Typically 1=Bug, 2=Enhancement, 3=Task (verify with your QMetry instance)",
      "ISSUE PRIORITY IDs: Typically 1=High, 2=Medium, 3=Low (verify with your QMetry instance)",
      "ISSUE STATUS IDs: Typically 1=Open, 2=In Progress, 3=Resolved, 4=Closed (verify with your QMetry instance)",
      "OWNER IDs: Use numeric user IDs from QMetry user management",
      "Multiple filter conditions are combined with AND logic",
      "Use pagination for large issue result sets (start, page, limit parameters)",
      "This tool is essential for defect tracking and traceability audits",
      "Helps establish relationships between test failures and reported issues",
      "Critical for impact analysis when test cases change",
      "Use for compliance reporting and quality metrics",
    ],
    outputDescription:
      "JSON object with issues array containing issue details, priorities, status, and linkage information",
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
