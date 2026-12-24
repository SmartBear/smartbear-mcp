import { QMetryToolsHandlers } from "../../config/constants";
import {
  CreateRequirementArgsSchema,
  LinkReleaseCycleWithRequirementArgsSchema,
  LinkRequirementToTestCaseArgsSchema,
  RequirementDetailsArgsSchema,
  RequirementListArgsSchema,
  RequirementsLinkedToTestCaseArgsSchema,
  TestCasesLinkedToRequirementArgsSchema,
  UpdateRequirementArgsSchema,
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

export const REQUIREMENT_TOOLS: QMetryToolParams[] = [
  {
    title: "Create Requirement",
    toolset: "Requirements",
    summary:
      "Create a new INTERNAL requirement in QMetry with name, metadata (priority, owner, state, labels), release/cycle mapping and UDF values. To change an existing requirement, use 'Update Requirement'. Refused when the Requirement module is synced with Jira/Azure.",
    handler: QMetryToolsHandlers.CREATE_REQUIREMENT,
    inputSchema: CreateRequirementArgsSchema,
    purpose:
      "Create a requirement in QMetry, including custom fields (UDFs) and release/cycle mapping. " +
      "Before creating, the server fetches the requirement UDF layout itself, fills configured UDF default values for UDFs left empty, " +
      "converts date UDFs to the project's format, and stops without creating anything if a mandatory UDF still has no value. " +
      "rqFolderId defaults to the root requirement folder. " +
      "HARD GATE: if the project is Jira-integrated or Azure-integrated and the Requirement module syncs with that external system, " +
      "this tool refuses to create the requirement in QMetry.",
    useCases: [
      "Create a basic requirement with just a name",
      "Set priority, labels, owner, state and description",
      "Link the new requirement to releases and cycles in the same call",
      "Create a requirement in a specific folder using rqFolderId",
      "Set UDF values on the new requirement",
    ],
    examples: [
      {
        description: "Create a requirement in the root folder (auto-resolved)",
        parameters: {
          projectKey: "MAC",
          name: "New login requirement",
        },
        expectedOutput:
          "Requirement created in the root requirement folder with ID and summary details",
      },
      {
        description: "Create a requirement with metadata",
        parameters: {
          projectKey: "MAC",
          name: "New login requirement",
          priority: 688864,
          component: [689030],
          requirementOwner: 8,
          requirementState: 688912,
          description: "Users must be able to log in with SSO.",
          associateRelCyc: true,
          releaseCycleMapping: [
            { release: 1628, cycle: [1839, 1840], version: 1 },
          ],
        },
        expectedOutput:
          "Requirement created with metadata. Example uses: priority=688864, component=[689030], " +
          "requirementOwner=8, requirementState=688912 — resolve priority, component and state IDs with " +
          "'Fetch Custom Lists' (owner from 'Fetch QMetry Project Info' customListObjs.owner) before use.",
      },
    ],
    hints: [
      "'name' is the only required field. Every other field is optional.",
      "UDF DEFAULTS AND MANDATORY UDFS ARE HANDLED BY THE SERVER: before creating, this tool fetches the requirement layout (entityType='RQ', pageName='ADD'), fills configured UDF defaults for UDFs you left out, and checks mandatory UDFs. Don't call 'Fetch UDF Layout' just to apply UDF defaults. System-field defaults (priority, owner, state, labels) are not filled by this tool.",
      "Call 'Fetch UDF Layout' (entityType='RQ', pageName='ADD') only when the user gives UDF values (to get field names and list option IDs) or after a missing-mandatory-fields error.",
      "MANDATORY FIELDS WITHOUT A DEFAULT: if a mandatory field (UDF or system field) has no configured default and the user hasn't given a value, ask the user for it, then create. Never fill it with a placeholder or made-up value.",
      "MISSING MANDATORY FIELDS: if the tool returns '[createRequirement] Missing mandatory fields: <labels>' (nothing was created) or QMetry returns 'CO.MANDATORY_FIELDS_MISSING' with a MISSING_FIELDS list, match each label to fields[].label or systemFields[].label from 'Fetch UDF Layout', ask the user for those values, then retry with them added.",
      "NAMES TO IDS: priority, labels (component) and state (requirementState) IDs come from 'Fetch Custom Lists' (priority, component, requirementState); owner (requirementOwner) IDs come from 'Fetch QMetry Project Info' customListObjs.owner. If a name the user gave isn't found, leave that field out and tell the user it was omitted because the value isn't available in the current project.",
      "RELEASE/CYCLE: when the user wants the new requirement linked to a release or cycle, do it in THIS call: associateRelCyc: true and releaseCycleMapping: [{ release: <releaseID>, cycle: [<cycleID>, ...], version: 1 }], one object per release. Use the IDs the user gave, or call 'Fetch Cycles' with releaseName, match each cycle by name and take releaseId and cycleId from its row. If a name can't be matched, ask the user; don't guess. Don't create first and then call 'Link Release Cycle with Requirement'; that tool is only for requirements that existed before this request.",
      ...internalOnlyHints("RQ"),
      "UDF VALUES go in udfFields as { fieldName: value }: LOOKUPLIST → one ID from listOptions[field.listName][].id; MULTILOOKUPLIST → array of IDs; CASCADINGLIST → { parent, child } (child IDs from 'Fetch Cascade Child Values'); STRING/LARGETEXT → text; NUMBER → number.",
      "If listOptions[field.listName] is empty after 'Fetch UDF Layout', ask the user for the option ID from the QMetry UI. Never guess numeric IDs.",
      "DATES: send DATETIMEPICKER UDF values as ISO 'YYYY-MM-DD' (user says '25 Dec 2024' → '2024-12-25'). The server converts them to the project's date format.",
    ],
    outputDescription:
      "JSON object containing the new requirement ID, summary, and creation metadata.",
    readOnly: false,
    idempotent: false,
  },
  {
    title: "Update Requirement",
    toolset: "Requirements",
    summary:
      "Update an existing INTERNAL QMetry requirement by rqId and rqVersionId: name, description, priority, owner, state, component, attachments or custom fields; can also save it as a new version. " +
      "Refused when the Requirement module is synced with Jira/Azure. Use 'Create Requirement' for a new one.",
    handler: QMetryToolsHandlers.UPDATE_REQUIREMENT,
    inputSchema: UpdateRequirementArgsSchema,
    purpose:
      "Update an internal (QMetry-native) requirement. Only fields provided are changed.",
    useCases: [
      "Update the name, description, priority, owner, state, or component of a requirement",
      "Add or remove attachments on a requirement",
      "Update custom field (UDF) values on a requirement",
      "Create a new version of a requirement while updating it (updateWithVersion)",
    ],
    examples: [
      {
        description: "Update the priority of a requirement",
        parameters: {
          projectKey: "MAC",
          rqId: 2073,
          rqVersionId: 2087,
          updateWithVersion: false,
          priority: 688865,
        },
        expectedOutput: "Requirement priority updated successfully.",
      },
      {
        description: "Update name, description, owner, and state",
        parameters: {
          projectKey: "MAC",
          rqId: 2073,
          rqVersionId: 2087,
          name: "Updated login requirement",
          description: "Users must be able to log in with SSO.",
          requirementOwner: 8,
          requirementState: 688912,
          component: [689030],
        },
        expectedOutput:
          "Requirement updated with new name, description, owner, state, and component.",
      },
    ],
    hints: [
      ...internalOnlyHints("RQ"),
      "For an entityKey (e.g. MAC-RQ-730), first call 'Fetch Requirements' with a filter on entityKeyId to get rqId and rqVersionId.",
      "updateWithVersion: true saves the change as a new version instead of editing the current one in place.",
      "releaseCycleMapping/associateRelCyc are create-only; to add a release/cycle to an existing requirement use 'Link Release Cycle with Requirement'.",
      "attachments needs both ADD and REMOVE arrays — pass an empty array for the side with nothing to do.",
      ...updateMandatoryFieldHints("RQ", "Fetch Requirement Details"),
      ...namedFieldHints(
        "RQ",
        "priority→priority, owner→requirementOwner, state→requirementState, component→component (array)",
      ),
      ...DATE_FIELD_HINTS,
      ...udfUpdateHints("RQ", "rq_field", 2001),
    ],
    outputDescription:
      "JSON object with the updated requirement ID, summary and update metadata. Refusals: INTEGRATION.MODULE_SYNCED (Requirement module synced with Jira/Azure) or " +
      "{ success: false, code: 'PREFLIGHT.MANDATORY_FIELDS_EMPTY_ON_UPDATE', missingFields }.",
    readOnly: false,
    destructive: false,
    idempotent: false,
  },
  {
    title: "Fetch Requirements",
    toolset: "Requirements",
    summary: "Fetch QMetry requirements",
    handler: QMetryToolsHandlers.FETCH_REQUIREMENTS,
    inputSchema: RequirementListArgsSchema,
    purpose: "Get requirements from QMetry.",
    useCases: [
      "List all requirements in a project",
      "Search for specific requirements using filters",
      "Browse requirements in specific folders",
      "Get paginated requirement results",
      "Filter requirements by name or properties",
      "Get requirement metadata for test planning",
    ],
    examples: [
      {
        description: "Get all requirements from project MAC",
        parameters: { projectKey: "MAC" },
        expectedOutput: "List of requirements from project MAC",
      },
      {
        description: "Get all requirements from UT project",
        parameters: { projectKey: "UT" },
        expectedOutput: "List of requirements from UT project",
      },
      {
        description: "Search for specific requirements by entity key",
        parameters: {
          projectKey: "MAC",
          filter:
            '[{"type":"string","value":"MAC-RQ-123","field":"entityKeyId"}]',
        },
        expectedOutput:
          "Filtered requirements matching the entity key criteria",
      },
      {
        description:
          "Search for multiple requirements by comma-separated entity keys",
        parameters: {
          projectKey: "MAC",
          filter:
            '[{"type":"string","value":"MAC-RQ-123,MAC-RQ-456,MAC-RQ-789","field":"entityKeyId"}]',
        },
        expectedOutput:
          "Requirements matching any of the specified entity keys",
      },
      {
        description: "Filter requirements by state (e.g., Open, Approved)",
        parameters: {
          projectKey: "MAC",
          filter:
            '[{"type":"string","value":"Open","field":"requirementStateAlias"}]',
        },
        expectedOutput: "Requirements with 'Open' state",
      },
      {
        description: "Filter requirements by priority",
        parameters: {
          projectKey: "MAC",
          filter: '[{"type":"string","value":"High","field":"priorityAlias"}]',
        },
        expectedOutput: "Requirements with 'High' priority",
      },
      {
        description: "Filter requirements by archive status",
        parameters: {
          projectKey: "MAC",
          filter: '[{"value":[1,0],"type":"list","field":"isArchived"}]',
        },
        expectedOutput:
          "List of requirements filtered by archive status (archived and non-archived)",
      },
      {
        description: "Get only archived requirements",
        parameters: {
          projectKey: "MAC",
          filter: '[{"value":[1],"type":"list","field":"isArchived"}]',
        },
        expectedOutput: "List of only archived requirements",
      },
      {
        description: "Sort requirements by name in ascending order",
        parameters: {
          projectKey: "MAC",
          sort: '[{"property":"name","direction":"ASC"}]',
        },
        expectedOutput: "Requirements sorted alphabetically by name",
      },
      {
        description: "Sort requirements by creation date (newest first)",
        parameters: {
          projectKey: "MAC",
          sort: '[{"property":"createdDate","direction":"DESC"}]',
        },
        expectedOutput: "Requirements sorted by creation date, newest first",
      },
      {
        description: "Sort requirements by entity key",
        parameters: {
          projectKey: "MAC",
          sort: '[{"property":"entityKey","direction":"ASC"}]',
        },
        expectedOutput:
          "Requirements sorted by entity key (MAC-RQ-1, MAC-RQ-2, etc.)",
      },
      {
        description: "Sort requirements by linked test case count",
        parameters: {
          projectKey: "MAC",
          sort: '[{"property":"linkedTcCount","direction":"DESC"}]',
        },
        expectedOutput:
          "Requirements sorted by number of linked test cases, highest first",
      },
      {
        description:
          "Complex filter: Requirements by owner with specific state",
        parameters: {
          projectKey: "MAC",
          filter:
            '[{"type":"string","value":"john.doe","field":"owner"},{"type":"string","value":"Approved","field":"requirementStateAlias"}]',
        },
        expectedOutput: "Requirements owned by john.doe with 'Approved' state",
      },
      {
        description: "Multi-field sort: Priority first, then creation date",
        parameters: {
          projectKey: "MAC",
          sort: '[{"property":"priorityAlias","direction":"DESC"},{"property":"createdDate","direction":"ASC"}]',
        },
        expectedOutput:
          "Requirements sorted by priority (High to Low), then by creation date (oldest first)",
      },
      {
        description: "Filter requirements by specific release and cycle",
        parameters: {
          projectKey: "MAC",
          filter:
            '[{"value":[55178],"type":"list","field":"release"},{"value":[111577],"type":"list","field":"cycle"}]',
        },
        expectedOutput:
          "Requirements associated with Release 8.12 (ID: 55178) and Cycle 8.12.1 (ID: 111577)",
      },
      {
        description: "Filter requirements by release only",
        parameters: {
          projectKey: "MAC",
          filter: '[{"value":[55178],"type":"list","field":"release"}]',
        },
        expectedOutput:
          "All requirements associated with Release 8.12 (ID: 55178)",
      },
    ],
    hints: [
      "PROJECT: pass the same explicit projectKey on every call of the task (never omit it). See the projectKey field for how to find the key from a project name or ID.",
      'For search by requirement key (like MAC-RQ-123), use filter: \'[{"type":"string","value":"MAC-RQ-123","field":"entityKeyId"}]\'',
      'For multiple entity keys, use comma-separated values: \'[{"type":"string","value":"MAC-RQ-123,MAC-RQ-456","field":"entityKeyId"}]\'',
      "Use empty string '' as folderPath for root directory",
      "Filter supports QMETRY and JIRA types - default is QMETRY",
      "FILTER FIELDS: entityKeyId, name, requirementStateAlias, priorityAlias, owner, createdByAlias, updatedByAlias, createdSystem",
      "SORT FIELDS: name, entityKey, associatedVersion, priorityAlias, createdDate, createdByAlias, updatedDate, updatedByAlias, requirementStateAlias, linkedTcCount, linkedDfCount, attachmentCount, createdSystem, owner",
      "SORT DIRECTIONS: ASC (ascending), DESC (descending)",
      "Multiple filters: Use array with multiple objects for AND conditions",
      "Multiple sort criteria: Use array with multiple objects, first takes priority",
      "Filter format: [{'type':'string','value':'filterValue','field':'fieldName'}]",
      "Sort format: [{'property':'fieldName','direction':'ASC|DESC'}]",
      "RELEASE/CYCLE FILTERING: Use release IDs from 'Fetch Releases' and cycle IDs from 'Fetch Cycles'",
      'For specific release: \'[{"value":[releaseId],"type":"list","field":"release"}]\'',
      'For specific cycle: \'[{"value":[cycleId],"type":"list","field":"cycle"}]\'',
      'For release AND cycle: \'[{"value":[releaseId],"type":"list","field":"release"},{"value":[cycleId],"type":"list","field":"cycle"}]\'',
      "Example: Release 8.12 (ID: 55178) + Cycle 8.12.1 (ID: 111577) = filter with both IDs",
    ],
    outputDescription:
      "JSON object with 'data' array containing requirements and pagination info",
    readOnly: true,
    idempotent: true,
    openWorld: false,
  },
  {
    title: "Fetch Requirement Details",
    toolset: "Requirements",
    summary:
      "Get detailed information for a specific QMetry requirement by numeric ID",
    handler: QMetryToolsHandlers.FETCH_REQUIREMENT_DETAILS,
    inputSchema: RequirementDetailsArgsSchema,
    purpose:
      "Retrieve comprehensive requirement information including metadata, status, and all fields for a specific requirement",
    useCases: [
      "Get requirement details by numeric ID",
      "Retrieve requirement metadata for reporting",
      "Get requirement summary and properties",
      "Fetch requirement details before linking or updating",
      "Access requirement field values and custom fields",
      "Get requirement version-specific information",
    ],
    examples: [
      {
        description: "Get requirement details by numeric ID",
        parameters: { projectKey: "MAC", id: 4791316, version: 1 },
        expectedOutput:
          "Detailed requirement information including summary, description, status, and all fields",
      },
    ],
    hints: [
      "This API requires a numeric ID parameter, not entity key",
      "If user provides entityKey (e.g., MAC-RQ-730), first call FETCH_REQUIREMENTS with a filter on entityKeyId to resolve the numeric ID",
      "After resolving entityKey → numeric ID, call this tool with the resolved numeric ID",
      "Version parameter is required - use 1 for the latest version unless user specifies otherwise",
      "This tool provides complete requirement information including all custom fields",
      "Use this tool to get detailed requirement information that's not available in the list view",
    ],
    outputDescription:
      "JSON object with requirement details including ID, key, summary, description, status, and all metadata",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Link Requirements to Testcase",
    toolset: "Requirements",
    summary:
      "Link one or more requirements to a test case by entityKey and version IDs.",
    handler: QMetryToolsHandlers.LINK_REQUIREMENT_TO_TESTCASE,
    inputSchema: LinkRequirementToTestCaseArgsSchema,
    purpose:
      "Link requirements to a test case using the test case entityKey, version ID, and requirement version IDs. " +
      "This tool enables traceability and coverage mapping between requirements and test cases.",
    useCases: [
      "Link requirements to a test case for traceability",
      "Bulk link multiple requirements to a single test case",
      "Automate requirement coverage mapping",
    ],
    examples: [
      {
        description: "Link requirements to test case VT-TC-26",
        parameters: {
          projectKey: "MAC",
          tcID: "VT-TC-26",
          tcVersionId: 5448515,
          rqVersionIds: "5009939,5009937,4970699",
        },
        expectedOutput:
          "Requirements linked to test case VT-TC-26 successfully.",
      },
    ],
    hints: [
      "To get the tcID, call the Testcase/Fetch List for Bulk Operation API and use data[<index>].entityKey.",
      "To get the tcVersionId, call the Testcase/Fetch Versions API and use data[<index>].tcVersionID.",
      "To get the rqVersionIds, call the requirement/List Versions API and use data[<index>].rqVersionID.",
      "If user provides requirement entityKey (e.g., VT-RQ-18), first call requirements list with a filter on entityKeyId to resolve the rqVersionIds",
      "If user provides testcase entityKey (e.g., VT-TC-26), first call testcase list with a filter on entityKeyId to resolve the tcVersionId and tcID.",
      "rqVersionIds must be a comma-separated string of requirement version IDs.",
    ],
    outputDescription: "JSON object with success status and linkage details.",
    readOnly: false,
    idempotent: false,
  },
  {
    title: "Fetch Test Cases Linked to Requirement",
    toolset: "Requirements",
    summary:
      "List the test cases linked (or, with getLinked=false, not linked) to ONE requirement, identified by its numeric rqID. " +
      "Direction: requirement → test cases. For the opposite direction (test case → requirements) use 'Fetch Requirements Linked to Test Case'.",
    handler: QMetryToolsHandlers.FETCH_TESTCASES_LINKED_TO_REQUIREMENT,
    inputSchema: TestCasesLinkedToRequirementArgsSchema,
    purpose:
      "Requirement coverage and traceability: which test cases cover a requirement, which do not (gap analysis), " +
      "optionally narrowed to a release/cycle, a test case folder, or a filter.",
    useCases: [
      "Show the test cases that cover requirement MAC-RQ-1011",
      "Find test cases NOT yet linked to a requirement (gap analysis)",
      "List a requirement's linked test cases in a given release and cycle",
    ],
    examples: [
      {
        description: "Test cases linked to requirement 4791316",
        parameters: { projectKey: "MAC", rqID: 4791316 },
        expectedOutput:
          "data[] of linked test cases with tcID, entityKey, summary",
      },
      {
        description: "Test cases NOT linked to the requirement (gap analysis)",
        parameters: { projectKey: "MAC", rqID: 4791316, getLinked: false },
        expectedOutput: "data[] of test cases that are not linked",
      },
      {
        description: "Linked test cases that belong to a release and cycle",
        parameters: {
          projectKey: "MAC",
          rqID: 4791316,
          releaseID: "55178",
          cycleID: "111577",
          showEntityWithReleaseCycle: true,
        },
        expectedOutput:
          "Linked test cases mapped to release 55178 / cycle 111577",
      },
      {
        description:
          "Linked test cases with a given priority (ID from 'Fetch Custom Lists' priority)",
        parameters: {
          projectKey: "MAC",
          rqID: 4791316,
          filter: '[{"type":"list","value":[5232497],"field":"priorityAlias"}]',
        },
        expectedOutput: "Linked test cases with that priority",
      },
    ],
    hints: [
      "rqID is the numeric requirement ID, not the key: for a key like MAC-RQ-1011, call 'Fetch Requirements' with an entityKeyId filter and use data[].rqID.",
      "Release/cycle: pass releaseID (from 'Fetch Releases') and/or cycleID (from 'Fetch Cycles'); set showEntityWithReleaseCycle=true to keep only test cases mapped to them.",
      "tcFolderPath limits results to a test case folder, e.g. '/Sample Template'; leave it empty for the root folder.",
      ...linkedListFilterHints(
        "entityKeyId (string); priorityAlias, testCaseStateAlias, testingTypeAlias, testCaseTypeAlias, componentAlias, owner, createdByAlias, updatedByAlias, approvedByAlias, latestExecutionStatus, flakyScore, successRate, reflectCreated (list); createdDate, updatedDate (date); executionMinutes, attachmentCount, linkedRqCount, predecessorCount, successorCount (numeric)",
      ),
    ],
    outputDescription:
      "{ data: test case rows (tcID, tcVersionID, tcVersion, entityKey, summary, priorityAlias, testCaseStateAlias, latestExecutionStatus, tcFolderPath, …), total, filter }",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Fetch Requirements Linked to Test Case",
    toolset: "Requirements",
    summary:
      "List the requirements linked (or, with getLinked=false, not linked) to ONE test case, identified by its numeric tcID. " +
      "Direction: test case → requirements. For the opposite direction (requirement → test cases) use 'Fetch Test Cases Linked to Requirement'.",
    handler: QMetryToolsHandlers.FETCH_REQUIREMENTS_LINKED_TO_TESTCASE,
    inputSchema: RequirementsLinkedToTestCaseArgsSchema,
    purpose:
      "Traceability from a test case: which requirements it covers, or which requirements it does not cover yet.",
    useCases: [
      "Show the requirements test case MAC-TC-1684 covers",
      "Find requirements NOT linked to a test case",
    ],
    examples: [
      {
        description: "Requirements linked to test case 594294",
        parameters: { projectKey: "MAC", tcID: 594294 },
        expectedOutput:
          "data[] of linked requirements with rqID, entityKey, name",
      },
      {
        description: "Requirements NOT linked to the test case",
        parameters: { projectKey: "MAC", tcID: 594294, getLinked: false },
        expectedOutput: "data[] of requirements that are not linked",
      },
      {
        description: "Linked requirements matching specific keys",
        parameters: {
          projectKey: "MAC",
          tcID: 594294,
          filter:
            '[{"type":"string","value":"MAC-RQ-730,MAC-RQ-731","field":"entityKeyId"}]',
        },
        expectedOutput: "Linked requirements MAC-RQ-730 and MAC-RQ-731",
      },
    ],
    hints: [
      "tcID is the numeric test case ID, not the key: for a key like MAC-TC-1684, call 'Fetch Test Cases' with an entityKeyId filter and use data[].tcID.",
      ...linkedListFilterHints(
        "entityKeyId, name (string); priorityAlias, requirementStateAlias, createdByAlias, isArchived (list); tcVersion (string)",
      ),
    ],
    outputDescription:
      "{ data: requirement rows (rqID, rqVersionID, rqVersion, entityKey, name, priorityAlias, requirementStateAlias, isArchived, tcVersion, …), total, filter }",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Link Release Cycle with Requirement",
    toolset: "Requirements",
    summary:
      "Link one or more releases and their cycles to one or more requirements that ALREADY EXISTED before this request. Never use it right after Create Requirement.",
    handler: QMetryToolsHandlers.LINK_RELEASE_CYCLE_WITH_REQUIREMENT,
    inputSchema: LinkReleaseCycleWithRequirementArgsSchema,
    purpose:
      "ONLY for requirements that existed BEFORE the current request. Update Requirement cannot change a requirement's releases/cycles, " +
      "so this tool is the only way to add releases and their cycles to existing requirement versions, for release planning and traceability. " +
      "NOT for new requirements: to create a requirement with a release/cycle, pass associateRelCyc: true and releaseCycleMapping to Create Requirement in ONE call. " +
      "One call links EVERY release/cycle in releaseCycleMapping to EVERY requirement in requirements, so link several releases and requirements together in a single call.",
    useCases: [
      "Link a requirement to a release and one of its cycles",
      "Link a requirement to several cycles of the same release",
      "Link several releases, each with its own cycles, to several requirements in one call",
      "Link requirements identified by key (e.g. MAC-RQ-730) to releases/cycles given by name",
      "Link a specific (non-latest) version of a requirement to a release/cycle",
    ],
    examples: [
      {
        description:
          "Link the latest version of requirement 3976920 to release 92342, cycle 131144",
        parameters: {
          projectKey: "MAC",
          destinationProjectId: 46893,
          releaseCycleMapping: [{ releaseId: 92342, cycleIds: [131144] }],
          requirements: [{ rqId: 3976920, rqVersionId: 3987149 }],
        },
        expectedOutput:
          "code CO.REL_CYCLE_LINK_SUCCESS - Release(s) and Cycle(s) associated successfully.",
      },
      {
        description:
          "Link two releases (each with its own cycles) to three requirements in one call",
        parameters: {
          projectKey: "MAC",
          destinationProjectId: 46893,
          releaseCycleMapping: [
            { releaseId: 92342, cycleIds: [131144] },
            { releaseId: 92341, cycleIds: [131143, 133715] },
          ],
          requirements: [
            { rqId: 3976920, rqVersionId: 3987149 },
            { rqId: 3976932, rqVersionId: 3987161 },
            { rqId: 3976933, rqVersionId: 3987162 },
          ],
        },
        expectedOutput:
          "code CO.REL_CYCLE_LINK_SUCCESS - Release(s) and Cycle(s) associated successfully.",
      },
    ],
    hints: [
      "CRITICAL: NEVER call this tool right after Create Requirement in the same request. " +
        "If the user asks to create a requirement AND link/associate a release or cycle, put associateRelCyc: true and releaseCycleMapping " +
        "in the Create Requirement call itself - one call, no follow-up link.",
      "Use this tool only when the requirements already existed before this request (the user names existing requirements by key, ID or name).",
      "CRITICAL: ALL parameters are required (projectKey, destinationProjectId, releaseCycleMapping, requirements). Put ALL releases in releaseCycleMapping and ALL requirements in requirements and make ONE call - " +
        "every listed release/cycle is linked to every listed requirement. Only split into several calls when different requirements need DIFFERENT releases/cycles.",
      "STEP 1 - destinationProjectId: the numeric ID of the project you are working in (the projectKey's project). If you don't already have it, call 'Fetch QMetry list Projects' with " +
        `filter '[{"value":"<projectKey>","type":"string","field":"projectKey"}]' and use projectID of the row whose projectKey EXACTLY matches (the filter can also return similar keys). ` +
        "If no active project matches, retry with params.showArchive: true. NOT the string projectKey.",
      "STEP 2 - releaseCycleMapping: one entry per release ({ releaseId, cycleIds }); never repeat a releaseId. Use the IDs the user gave, or call 'Fetch Cycles' once per release with releaseName, " +
        "match each cycle by name and take releaseId and cycleId from its row. " +
        "Release names are unique in a project and cycle names are unique within a release, so a name match is exact. A cycle must belong to the release it is listed under.",
      "STEP 3 - requirements[].rqId: use the numeric IDs the user gave, or resolve keys with ONE 'Fetch Requirements' call using a comma-separated filter " +
        `'[{"type":"string","value":"MAC-RQ-730,MAC-RQ-731","field":"entityKeyId"}]' -> data[].id (set limit to at least the number of keys).`,
      "STEP 4 - requirements[].rqVersionId (a version ID like 3987149, NOT a visible version number): " +
        "if the user named NO version, use the LATEST: 'Fetch Requirements' (filter on entityKeyId) -> data[].versionId (data[].associatedVersion is the latest visible number). " +
        "If you only have a numeric rqId, first call 'Fetch Requirement Details' with id=rqId and version=1 to read entityKey, then use 'Fetch Requirements' as above. " +
        "If the user named a visible version N for a requirement (e.g. 'version 2'), call 'Fetch Requirement Details' with id=rqId and version=N and use rqVersionID.",
      "ASK THE USER - do not guess - when a requirement key, requirement version, release name or cycle name cannot be resolved " +
        "(no match in Fetch Requirements / Fetch Cycles, or Fetch Requirement Details fails for that version number).",
      "RESPONSE: code CO.REL_CYCLE_LINK_SUCCESS means the links were made. If 'duplicate_rel_cycle' is also present, the release/cycle pairs listed there were ALREADY linked and were skipped; the rest were linked - tell the user both.",
      "RESPONSE: success=true with code RQ.REL_CYC_EXIST means EVERY selected release/cycle was already linked - nothing changed; tell the user, do not retry.",
      "ERRORS: each of these fails the WHOLE request and NOTHING is linked - fix the bad ID and retry with valid IDs only:",
      "  CO.INVALID_RELEASE_ID: a releaseId is wrong - re-check releases with 'Fetch Releases'.",
      "  CO.INVALID_BUILD_ID ('Invalid Build ID.'): at least one cycle ID is wrong (QMetry calls cycles 'builds') - re-check that every cycleId belongs to the release it is listed under.",
      "  RQ.ENTITY_NOT_FOUND_ERROR: at least one requirement rqId/rqVersionId is wrong - re-resolve the requirements with 'Fetch Requirements' / 'Fetch Requirement Details'.",
    ],
    outputDescription:
      "JSON object with success, code (CO.REL_CYCLE_LINK_SUCCESS or RQ.REL_CYC_EXIST), message, and duplicate_rel_cycle listing release/cycle pairs that were already linked.",
    readOnly: false,
    destructive: false,
    idempotent: true,
  },
];
