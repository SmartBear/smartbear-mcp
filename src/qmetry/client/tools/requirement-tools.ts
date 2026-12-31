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
  REQUIREMENT_VERSION_ID_HINT,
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
      "rqId: for a key like MAC-RQ-730, call 'Fetch Requirements' with filter.entityKey and use data[].rqID.",
      REQUIREMENT_VERSION_ID_HINT,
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
    summary:
      "List or search the requirements of a QMetry project, one page at a time, or look up requirements by key",
    handler: QMetryToolsHandlers.FETCH_REQUIREMENTS,
    inputSchema: RequirementListArgsSchema,
    purpose:
      "Find requirements by key, name, priority, state, owner, folder, date or custom field, and get the numeric rqID other tools need. " +
      "Works the same for requirements created in QMetry and for requirements synced into QMetry from Jira or Azure. " +
      "For the requirements of one test case use 'Fetch Requirements Linked to Test Case'.",
    useCases: [
      "Resolve requirement keys to the numeric requirement ID (rqID)",
      "List a project's requirements, including requirements synced from Jira or Azure",
      "Find requirements by priority, state, owner, creator, date or words in the name",
      "Find requirements without test cases (coverage gaps)",
      "Browse the requirements of a folder",
      "Read or filter by custom field values across many requirements",
    ],
    examples: [
      {
        description: "List the project's active requirements",
        parameters: { projectKey: "MAC" },
        expectedOutput:
          "First 10 active requirements, oldest first, with the default fields and pagination",
      },
      {
        description: "Resolve requirement keys to IDs",
        parameters: {
          projectKey: "MAC",
          filter: { entityKey: ["MAC-RQ-730", "MAC-RQ-731"] },
        },
        expectedOutput:
          "Both requirements with their rqID and associatedVersion (latest version number)",
      },
      {
        description: "Find the QMetry requirement of a Jira key",
        parameters: { projectKey: "TEP", filter: { externalKey: "ZPS-1" } },
        expectedOutput:
          "The requirement synced from ZPS-1, with its rqID and entityKey",
      },
      {
        description:
          "New major or critical requirements with the word 'login', created in December 2026",
        parameters: {
          projectKey: "MAC",
          filter: {
            requirementState: ["New"],
            priority: ["Major", "Critical"],
            name: "login",
            createdDate: { from: "2026-12-01", to: "2026-12-31" },
          },
        },
        expectedOutput: "Requirements matching all four filters",
      },
      {
        description: "Requirements of a folder that have no test cases",
        parameters: {
          projectKey: "MAC",
          filter: { folderPath: "/Mobile App/Regression", linkedTcCount: 0 },
          limit: 100,
        },
        expectedOutput:
          "First 100 requirements without test cases in the folder and its subfolders",
      },
      {
        description: "Get the following page",
        parameters: {
          projectKey: "MAC",
          next: "<pagination.next of the previous response>",
          limit: 10,
        },
        expectedOutput:
          "The next 10 requirements, with the first call's filter",
      },
      {
        description: "Filter by a custom field and return it",
        parameters: {
          projectKey: "MAC",
          filter: { customFields: { Browser: ["Chrome"] } },
          fields: ["entityKey", "name", "Browser"],
        },
        expectedOutput:
          "Matching requirements with rqID, entityKey, name and Browser",
      },
    ],
    hints: [
      "PAGING: while pagination.hasMore is true, call again with next=pagination.next, the same projectKey, limit and fields. There is no page number. To change the filter, start again without next.",
      "'Invalid or expired pagination cursor' means the cursor was changed, expired, or belongs to another project or tool: start again without next.",
      "There is no total count. To count requirements, page through all of them with limit 500 and fields ['entityKey'], and say so if you stop early.",
      "ORDER: always oldest first, and it cannot be changed. For recent requirements, filter by createdDate or updatedDate.",
      REQUIREMENT_VERSION_ID_HINT,
      "NAMES, NOT IDS: every filter except rqIds and folderId takes the names shown in the results. One name that does not exist in a priority, requirementState or component list makes the whole result empty, without an error: check the names with 'Fetch Custom Lists' before telling the user there are none.",
      "RELEASE/CYCLE: requirements cannot be filtered by release or cycle here. Do not fetch every requirement to work around it; tell the user it is not available.",
      "NAME SEARCH matches whole words. If nothing is found, retry with word* before telling the user there are none.",
      "externalKey finds nothing when every part of the key is shorter than 3 characters (e.g. QA-12): page through the requirements with fields ['externalKey'] instead.",
      "ARCHIVED: only active requirements are returned unless filter.isArchived is true. If a key is not found, retry with isArchived: true.",
      "OLDER VERSIONS: filter.version returns the values of that version, but associatedVersion still shows the latest version number.",
      "CUSTOM FIELDS: get their exact names and types from 'Fetch UDF Layout' (entityType 'RQ'). They are returned only when listed in fields.",
      "The description is not available here: use 'Fetch Requirement Details'.",
      "This tool needs QMetry 8.31.0 or later.",
    ],
    outputDescription:
      "JSON object with data (requirements) and pagination { hasMore, next }. " +
      "rqID is the numeric requirement ID other tools take as rqID, rqId or id; associatedVersion is the latest visible version number, not a version ID; " +
      "entityKey is the QMetry key and externalKey the Jira/Azure key. " +
      "Default fields: rqID, entityKey, externalKey, name, associatedVersion, priority, requirementState, requirementOwner, linkedTcCount, linkedDfCount, folderPath, createdBy, createdDate. " +
      "A field without a value is an empty string. Dates are in the API key user's own date format.",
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
      "id is the numeric requirement ID, not the key: for a key like MAC-RQ-730, call 'Fetch Requirements' with filter.entityKey and use data[].rqID.",
      "version is required. Unless the user names a version, pass the latest one: associatedVersion of the same 'Fetch Requirements' row. Version 1 is the first version, not the latest.",
      "rqVersionID in the response is the version ID that 'Update Requirement', 'Link Requirements to Testcase' and 'Link Release Cycle with Requirement' need.",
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
      "Test case: call 'Fetch Test Cases' with filter.entityKey. This tool's tcID is the key (entityKey, e.g. VT-TC-26) and tcVersionId is tcVersionID.",
      "rqVersionIds for the latest versions: make ONE 'Fetch Requirements Linked to Test Case' call with the test case's numeric tcID (from 'Fetch Test Cases'), getLinked: false, " +
        `filter '[{"type":"string","value":"VT-RQ-18,VT-RQ-19","field":"entityKeyId"}]' and limit at least the number of keys, and use data[].rqVersionID. ` +
        "A requirement missing from the result is already linked to the test case or does not exist: tell the user which ones.",
      "If the user named a visible version N of a requirement, call 'Fetch Requirement Details' with id=rqID and version=N and use rqVersionID.",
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
      "rqID is the numeric requirement ID, not the key: for a key like MAC-RQ-1011, call 'Fetch Requirements' with filter.entityKey and use data[].rqID.",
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
      "tcID is the numeric test case ID, not the key: for a key like MAC-TC-1684, call 'Fetch Test Cases' with filter.entityKey and use data[].tcID.",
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
      "CRITICAL: ALL parameters are required (projectKey, releaseCycleMapping, requirements). Put ALL releases in releaseCycleMapping and ALL requirements in requirements and make ONE call - " +
        "every listed release/cycle is linked to every listed requirement. Only split into several calls when different requirements need DIFFERENT releases/cycles.",
      "STEP 1 - releaseCycleMapping: one entry per release ({ releaseId, cycleIds }); never repeat a releaseId. Use the IDs the user gave, or call 'Fetch Cycles' once per release with releaseName, " +
        "match each cycle by name and take releaseId and cycleId from its row. " +
        "Release names are unique in a project and cycle names are unique within a release, so a name match is exact. A cycle must belong to the release it is listed under.",
      "STEP 2 - requirements[].rqId: use the numeric IDs the user gave, or resolve all keys with ONE 'Fetch Requirements' call: " +
        "filter.entityKey ['MAC-RQ-730','MAC-RQ-731'] -> data[].rqID (set limit to at least the number of keys).",
      "STEP 3 - requirements[].rqVersionId (a version ID like 3987149, NOT a visible version number): " +
        "one 'Fetch Requirement Details' call per requirement, as described under VERSION ID. " +
        "If you only have a numeric rqId, get its associatedVersion from 'Fetch Requirements' with filter.rqIds.",
      REQUIREMENT_VERSION_ID_HINT,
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
