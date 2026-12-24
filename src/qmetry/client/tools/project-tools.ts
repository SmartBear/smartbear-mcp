import { QMetryToolsHandlers } from "../../config/constants";
import {
  ApiQuotaStatusArgsSchema,
  BuildArgsSchema,
  CreateCycleArgsSchema,
  CreateReleaseArgsSchema,
  CustomListsArgsSchema,
  CycleArgsSchema,
  ExecutionStatusesArgsSchema,
  PlatformArgsSchema,
  ProjectArgsSchema,
  ProjectListArgsSchema,
  ReleaseArgsSchema,
  UpdateCycleArgsSchema,
  UpdateReleaseArgsSchema,
} from "../../types/common";
import type { QMetryToolParams } from "./types";

export const PROJECT_TOOLS: QMetryToolParams[] = [
  {
    title: "Fetch QMetry list Projects",
    toolset: "Projects",
    summary:
      "Fetch QMetry projects list including projectID, name, projectKey, isArchived and folderPath needed for other operations",
    handler: QMetryToolsHandlers.FETCH_PROJECTS,
    inputSchema: ProjectListArgsSchema,
    purpose:
      "Prerequisite tool that lists the QMetry projects the API key's user can access. " +
      "Use it to find the projectKey of a project the user named (by name or key) before passing that key to other QMetry tools.",
    useCases: [
      "Get project list to check user how many project access to particular apikey",
      "Retrieve available fields of each project list including projectID, name, projectKey, isArchived and folderPath needed for other operations",
      "Validate project access and permissions",
    ],
    examples: [
      {
        description: "Get list of project available to user",
        parameters: {
          params: {
            showArchive: false,
          },
        },
        expectedOutput:
          "Project active/non archived list including some important fields like projectID, name, projectKey, isArchived and folderPath needed for other operations",
      },
      {
        description: "Get projects with custom pagination",
        parameters: {
          params: {
            showArchive: false,
          },
          page: 1,
          limit: 10,
          start: 0,
        },
        expectedOutput: "List of projects with custom pagination settings",
      },
      {
        description: "Get not active/archived projects",
        parameters: {
          params: {
            showArchive: true,
          },
        },
        expectedOutput:
          "List of all projects including archived ones (showArchive: true sent in payload)",
      },
      {
        description: "Filter projects by name",
        parameters: {
          filter: '[{"value":"MAC","type":"string","field":"name"}]',
        },
        expectedOutput: "Filtered list of projects matching the name criteria",
      },
      {
        description: "Filter projects by project key",
        parameters: {
          filter: '[{"value":"MAC","type":"string","field":"projectKey"}]',
        },
        expectedOutput:
          "List of projects filtered by project key (e.g. 'MAC', 'UT', etc.)",
      },
    ],
    hints: [
      "Fetch list of projects available to user",
      "Use it to turn what the user said into the projectKey every project-scoped QMetry tool requires",
      'Project NAME: filter by name, e.g. filter: \'[{"value":"Mobile App","type":"string","field":"name"}]\', and use the matching row\'s projectKey. If several rows or none match, show the candidates and ask the user',
      "Project ID (numeric): there is no ID filter. Call without a filter, page through the results (start, page, limit) and use the projectKey of the row whose projectID matches. If no row matches, tell the user the ID is not a project they can access",
      "If nothing matches among active projects, retry with params.showArchive: true and tell the user when the project is archived",
      "If the user named no project, use this list to ask which project to work in",
      "projectKey is not needed for this tool; leave it out",
      "Use params.showArchive: true/false to get archived/non-archived projects, default is false when not provided",
      "Pagination supported for large result sets (start, page, limit parameters)",
      "Filter parameter should be a JSON string with filter criteria",
      "Common filter fields: 'name' (string), 'projectKey' (string)",
    ],
    outputDescription:
      "JSON object containing list of projects details, including Version, Build Number(if greater than or equal to 1), Project ID, name, Project Key and Date Format",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Fetch QMetry Project Info",
    toolset: "Projects",
    summary:
      "Fetch QMetry project information including folder details needed for other operations",
    handler: QMetryToolsHandlers.FETCH_PROJECT_INFO,
    inputSchema: ProjectArgsSchema,
    purpose:
      "Returns configuration of one QMetry project (root folders, project ID and name, external tracker flags, date format) for the given projectKey. " +
      "With projectKey omitted it returns the project currently selected in the QMetry UI for the API key's user " +
      "(projectInfo.currentProjectId, projectInfo.currentProjectName); do that ONLY when the user asks for the project selected in QMetry. " +
      "To find a project key from a name or ID, use 'Fetch QMetry list Projects' instead. " +
      "For custom list values (priority, states, issue types, components, ...) use 'Fetch Custom Lists'; for execution status IDs use 'Fetch Execution Statuses'. " +
      "This tool does not change which project other tools use.",
    useCases: [
      "Get project configuration before fetching test cases",
      "Get root folder IDs for project navigation",
      "Validate project access and permissions",
      "Check whether the project's modules are integrated with Jira/Azure",
      "Find out which project is selected in the QMetry UI, only when the user asks for it",
    ],
    examples: [
      {
        description:
          "Get the configuration (root folders, project ID, tracker flags, date format) of the project the task works in",
        parameters: { projectKey: "MAC" },
        expectedOutput:
          "MAC project configuration with root folders, project ID, tracker flags and date format",
      },
      {
        description:
          "Only when the user asks which project is selected in the QMetry UI",
        parameters: {},
        expectedOutput:
          "The selected project (projectInfo.currentProjectId, projectInfo.currentProjectName) and its configuration",
      },
    ],
    hints: [
      "Do NOT call this just to pick a project: when the user named no project, ask them and offer the list from 'Fetch QMetry list Projects'",
      "Omit projectKey only when the user asks for the project selected in QMetry; then tell the user which project it is (projectInfo.currentProjectName) and pass its key explicitly on the following calls",
      "Calling this tool does not switch projects: every QMetry tool uses its own 'projectKey' argument",
      "RESPONSE SECTIONS: projectInfo (projectKey, currentProjectId, currentProjectName, rootFolders.TC/RQ/TS.id, isRQConfigured, current release/cycle, ...), clientConfigInfo (instance settings), userInfo (the API key's user), modules, tcRunTimer, plus top-level isExtTrackerConfigured, extTrackerType, dateTimeFormatID and dateTimeFormatNew",
      "Root folder IDs: projectInfo.rootFolders.TC.id (test cases), projectInfo.rootFolders.RQ.id (requirements), projectInfo.rootFolders.TS.id (test suites)",
      "Use empty string '' as folderPath for root directory",
      "DATE FORMAT — IMPORTANT: response contains 'dateTimeFormatID' (number) and 'dateTimeFormatNew' (array).",
      "  dateTimeFormatID = active format ID of the API key's user.",
      "  dateTimeFormatNew = [{ id, name, unique_value }] — find entry where id === dateTimeFormatID.",
      "  unique_value is the authoritative date format pattern using Java/QMetry conventions:",
      "    yyyy = 4-digit year  |  MM = 2-digit month (01-12)  |  dd = 2-digit day  |  MMM = 3-letter month (Jan/Feb/...)",
      "  Example mappings:",
      "    unique_value 'MM-dd-yyyy' → format: 12-25-2024",
      "    unique_value 'dd-MM-yyyy' → format: 25-12-2024",
      "    unique_value 'yyyy-MM-dd' → format: 2024-12-25",
      "    unique_value 'dd-MMM-yyyy' → format: 25-Dec-2024",
      "  You do NOT need this to write dates: create/update tools (including releases and cycles) take ISO 'YYYY-MM-DD' and the server converts them to this format.",
    ],
    outputDescription:
      "JSON object with sections 'projectInfo' (project details: projectKey, 'currentProjectId' and 'currentProjectName' — the project this response is for — " +
      "rootFolders, isRQConfigured and other project settings), 'clientConfigInfo', 'userInfo', 'modules' and 'tcRunTimer', " +
      "plus top-level 'isExtTrackerConfigured' and 'extTrackerType' (external tracker: 1 = Jira, 3 = Azure), " +
      "'dateTimeFormatID' (active date format ID), and 'dateTimeFormatNew' array " +
      "(each entry: { id, name, unique_value }; the entry matching dateTimeFormatID is the user's date format. Tools that write dates take ISO 'YYYY-MM-DD' and the server converts it).",
    readOnly: true,
    idempotent: true,
  },
  {
    title: "Fetch Execution Statuses",
    toolset: "Projects",
    summary:
      "Fetch the execution (run) statuses of a QMetry project — Passed, Failed, Blocked, Not Run and custom ones — with their IDs",
    handler: QMetryToolsHandlers.FETCH_EXECUTION_STATUSES,
    inputSchema: ExecutionStatusesArgsSchema,
    purpose:
      "Lists the execution statuses available to the API key's user in the project given by projectKey. " +
      "Use it to turn a status name the user gave (e.g. 'Failed') into the numeric status ID that execution tools take (runStatusID).",
    useCases: [
      "Get the status ID for 'Passed', 'Failed', 'Blocked' or 'Not Run' before updating test case run statuses",
      "List the custom execution statuses configured for a project",
      "Find which status is the project's default",
    ],
    examples: [
      {
        description: "Get the execution statuses of project MAC",
        parameters: { projectKey: "MAC" },
        expectedOutput:
          "Array of statuses, each { id, name, displayName, priority, defaultPriority, defaultRunName, isArchived, isMasterStatus } (isDefault on the default status)",
      },
    ],
    hints: [
      "projectKey is required: pass the key of the project to read",
      "Match the status the user named against 'displayName' (case-insensitive), e.g. 'Failed', 'Not Run', 'Work In Progress'; 'name' is QMetry's internal name (e.g. 'failed', 'notrun')",
      "Use the matching status's 'id' as runStatusID (or any other execution status ID field)",
      "isArchived and isMasterStatus are the strings 'true'/'false'; prefer statuses whose isArchived is 'false'",
      "Status IDs differ between projects: always fetch them for the same projectKey as the execution call",
    ],
    outputDescription:
      "JSON array of execution statuses: id (status ID to use as runStatusID), name (internal), displayName (shown in QMetry), priority, defaultPriority, defaultRunName, isArchived, isMasterStatus, and isDefault on the default status",
    readOnly: true,
    idempotent: true,
    openWorld: false,
  },
  {
    title: "Fetch Custom Lists",
    toolset: "Projects",
    summary:
      "Fetch every custom list of a QMetry project with its values and IDs (priority, states, issue types, users, UDF lists, ...)",
    handler: QMetryToolsHandlers.FETCH_CUSTOM_LISTS,
    inputSchema: CustomListsArgsSchema,
    purpose:
      "Returns all custom lists of the project given by projectKey, keyed by list name, each with its values { id, name, uniqueLabel, isArchived }. " +
      "Use it to turn a value name the user gave (a priority, state, issue type, component/label, user, UDF list value, ...) into the numeric ID create/update/filter tools take.",
    useCases: [
      "Resolve priority, testCaseState, testSuiteState, requirementState, testCaseType or testingType names to IDs before creating or updating entities",
      "Resolve issueType, issuePriority, issueState or resolution names to IDs for issues",
      "Resolve component (label) names to IDs",
      "Find user IDs (user list) for owner/assignee fields",
      "Get the values of a user-defined list (its key is the list's name in that project)",
    ],
    examples: [
      {
        description: "Get the custom lists of project MAC",
        parameters: { projectKey: "MAC" },
        expectedOutput:
          "Object keyed by list name (priority, testCaseState, issueType, component, user, ...), each an array of { id, name, uniqueLabel, isArchived }",
      },
    ],
    hints: [
      "projectKey is required: pass the key of the project to read",
      "Look up the list by name (e.g. 'priority', 'testCaseState', 'issueType'), then the value whose 'name' matches what the user said (case-insensitive), and use its 'id'",
      "Skip values whose isArchived is true, and users whose isActive is false",
      "User-defined list names differ between projects and instances: read the response's keys rather than assuming a name",
      "List value IDs differ between projects: always fetch them for the same projectKey as the create/update call",
      "Call this once per task and reuse the result; it returns every list of the project",
      "If a value the user named isn't in the list, call again (it may have just been added in QMetry); if it's still missing, leave that field out and tell the user",
    ],
    outputDescription:
      "JSON object keyed by list name; each value is an array of list values { id, name, uniqueLabel, isArchived } (some lists add description, igConfigurationID or trackerListId; the 'user' list has { id, name, igConfigurationID, isActive })",
    readOnly: true,
    idempotent: true,
    openWorld: false,
  },
  {
    title: "Fetch Releases",
    toolset: "Projects",
    summary:
      "List or search the releases (versions or milestones that contain cycles) of a QMetry project, one page at a time",
    handler: QMetryToolsHandlers.FETCH_RELEASES,
    inputSchema: ReleaseArgsSchema,
    purpose:
      "Find a project's releases and their IDs, for example to create a cycle in a release or to update a release. " +
      "When a cycle ID is needed too, call 'Fetch Cycles' instead: it returns each cycle with its release.",
    useCases: [
      "Resolve a release name to the releaseId other tools need",
      "List the active releases of a project, or how many cycles each one has",
      "Find archived releases, the default release, or releases by date",
      "Check a release after creating or updating it",
    ],
    examples: [
      {
        description: "List the project's active releases",
        parameters: { projectKey: "MAC" },
        expectedOutput:
          "First 10 active releases, newest first, each with releaseId and name, plus total and pagination",
      },
      {
        description: "Find the ID of a release by name",
        parameters: { projectKey: "MAC", filter: { name: "Release 1.0" } },
        expectedOutput: "Active releases whose name contains 'Release 1.0'",
      },
      {
        description: "Get the following page",
        parameters: {
          projectKey: "MAC",
          next: "<pagination.next of the previous response>",
          limit: 10,
        },
        expectedOutput:
          "The next 10 releases, with the filter, sort and fields of the first call",
      },
      {
        description: "Read the details of a release whose ID is known",
        parameters: {
          projectKey: "MAC",
          filter: { releaseId: [512] },
          fields: [
            "releaseId",
            "name",
            "description",
            "cycleCount",
            "startDateUtc",
            "completionDateUtc",
          ],
        },
        expectedOutput: "Release 512 with the six requested fields",
      },
      {
        description: "List archived releases by name",
        parameters: {
          projectKey: "MAC",
          filter: { isArchived: true },
          sort: { name: "ASC" },
        },
        expectedOutput: "Archived releases only, A to Z",
      },
    ],
    hints: [
      "PAGING: while pagination.hasMore is true, call again with next=pagination.next, the same projectKey and the same limit. There is no page number or offset. To change the filter, sort or fields, start again without next.",
      "'Invalid or expired pagination cursor' means the cursor was changed, expired, or belongs to another project or tool: start again without next.",
      "NAME MATCH: the name filter is a 'contains' match, so check for the exact name in the results (release names are unique in a project). If several releases fit what the user asked for, ask which one.",
      "ARCHIVED: archived releases are left out unless the filter has isArchived: true, which returns archived ones only. To get both, make two calls: one with isArchived: true and one without it.",
      "The ID is returned as releaseId. Use its value wherever a tool takes a release ID, whatever that tool calls it (releaseID, releaseId, release).",
      "DATES: filter dates are yyyy-MM-dd. completionDate is the date the create and update tools call targetDate.",
      "ONE PROJECT PER CALL: for several projects, make one call for each projectKey.",
      "A 403 can also mean the user has no access to the project or no right to view releases, or that the QMetry plan does not include this API, not only a bad API key.",
    ],
    outputDescription:
      "JSON object with data (releases with the requested fields, by default releaseId and name), total (all matches) and pagination { hasMore, next }. " +
      "createdDate, startDate, completionDate and archivedDate are in the API key user's own date format; startDateUtc and completionDateUtc are in UTC, as yyyy-MM-dd HH:mm:ss.",
    readOnly: true,
    idempotent: true,
    openWorld: false,
  },
  {
    title: "Fetch Cycles",
    toolset: "Projects",
    summary:
      "List or search the cycles (sprints or test phases inside a release) of one release, several releases or a whole QMetry project, one page at a time",
    handler: QMetryToolsHandlers.FETCH_CYCLES,
    inputSchema: CycleArgsSchema,
    purpose:
      "Find cycles and their IDs, for example to link a test suite, test case or requirement to a release and cycle. " +
      "Each cycle comes with the ID and name of its release, so one call gives both IDs.",
    useCases: [
      "Resolve a cycle name, with or without its release name, to the cycleId and releaseId other tools need",
      "List the cycles of a release, or of the whole project",
      "Find archived cycles, default cycles, or cycles by date",
      "Check a cycle after creating or updating it",
    ],
    examples: [
      {
        description: "Find a cycle by name in a release known by name",
        parameters: {
          projectKey: "MAC",
          releaseName: "Release 1.0",
          filter: { name: "Sprint 1" },
        },
        expectedOutput:
          "Active cycles of 'Release 1.0' whose name contains 'Sprint 1', each with cycleId, name, releaseId and associatedRelease",
      },
      {
        description: "Find a cycle by name when its release is not known",
        parameters: { projectKey: "MAC", filter: { name: "Sprint 1" } },
        expectedOutput:
          "Active cycles of every release whose name contains 'Sprint 1', each with its release",
      },
      {
        description: "List the cycles of a release whose ID is known",
        parameters: { projectKey: "MAC", releaseId: 512, limit: 100 },
        expectedOutput: "First 100 active cycles of release 512, newest first",
      },
      {
        description: "Get the following page",
        parameters: {
          projectKey: "MAC",
          next: "<pagination.next of the previous response>",
          limit: 100,
        },
        expectedOutput:
          "The next 100 cycles, with the releases, filter, sort and fields of the first call",
      },
      {
        description: "List the cycles of an archived release",
        parameters: {
          projectKey: "MAC",
          releaseName: "Release 0.9",
          filter: { isArchived: true },
        },
        expectedOutput: "Archived cycles of 'Release 0.9'",
      },
    ],
    hints: [
      "RELEASE: pass releaseId when you have it, or releaseName when the user gave a name. Do not call 'Fetch Releases' first just to get the ID. Omit both to search the whole project.",
      "Cycle names can repeat across releases: when the user named no release and several cycles match, show each with its associatedRelease and ask which one.",
      "NAME MATCH: the name filter is a 'contains' match, so check for the exact name in the results.",
      "ARCHIVED: archived cycles are left out unless the filter has isArchived: true, which returns archived ones only. Every cycle of an archived release is archived, so that filter is needed to see them. To get both, make two calls. When a result is empty, read its _note before telling the user there are no cycles.",
      "PAGING: while pagination.hasMore is true, call again with next=pagination.next, the same projectKey and the same limit. There is no page number or offset. To change the release, filter, sort or fields, start again without next.",
      "'Invalid or expired pagination cursor' means the cursor was changed, expired, or belongs to another project or tool: start again without next.",
      "The IDs are returned as cycleId and releaseId. Use cycleId wherever a tool takes a cycle ID, whatever that tool calls it (cycleID, cycleIds, cycle). In 'Update Cycle' and 'Create Test Suite' it is called buildID; that is not a buildId from 'Fetch Builds'.",
      "RELEASES WITHOUT CYCLES do not appear here. For a full list of releases, also call 'Fetch Releases'.",
      "DATES: filter dates are yyyy-MM-dd. completionDate is the date the create and update tools call targetDate.",
      "A 403 can also mean that a releaseId is not in this project (QMetry then refuses the whole request), that the user has no access to the project or no right to view releases or cycles, or that the QMetry plan does not include this API, not only a bad API key.",
    ],
    outputDescription:
      "JSON object with data (cycles with the requested fields, by default cycleId, name, releaseId and associatedRelease), total (all matches), pagination { hasMore, next } " +
      "and, on some empty results, a _note saying what was not searched. " +
      "createdDate, startDate, completionDate and archivedDate are in the API key user's own date format; startDateUtc and completionDateUtc are in UTC.",
    readOnly: true,
    idempotent: true,
    openWorld: false,
  },
  {
    title: "Fetch Builds",
    toolset: "Projects",
    summary:
      "List or search the builds (software versions under test, also called drops) of a QMetry project, one page at a time",
    handler: QMetryToolsHandlers.FETCH_BUILDS,
    inputSchema: BuildArgsSchema,
    purpose:
      "Find a project's builds and their IDs, for example to record which build a test execution ran on.",
    useCases: [
      "Resolve a build name to the buildId other tools need",
      "List the active builds available for test execution",
      "Find archived builds, or builds by the releases and cycles they are mapped to",
    ],
    examples: [
      {
        description: "List the project's active builds",
        parameters: { projectKey: "MAC" },
        expectedOutput:
          "First 10 active builds, newest first, each with buildId and name, plus total and pagination",
      },
      {
        description: "Find the ID of a build by name",
        parameters: { projectKey: "MAC", filter: { name: "Build 1.0" } },
        expectedOutput: "Active builds whose name contains 'Build 1.0'",
      },
      {
        description: "Get the following page",
        parameters: {
          projectKey: "MAC",
          next: "<pagination.next of the previous response>",
          limit: 10,
        },
        expectedOutput:
          "The next 10 builds, with the filter, sort and fields of the first call",
      },
      {
        description: "List archived builds by name, with their creation date",
        parameters: {
          projectKey: "MAC",
          filter: { isArchived: true },
          sort: { name: "ASC" },
          fields: ["buildId", "name", "createdDate"],
        },
        expectedOutput:
          "Archived builds only, A to Z, each with the three requested fields",
      },
      {
        description: "List the builds mapped to cycles of a release",
        parameters: {
          projectKey: "MAC",
          filter: { associatedReleaseNames: "Release 1.0" },
          fields: ["buildId", "name", "cycleCount", "associatedReleaseNames"],
        },
        expectedOutput:
          "Active builds with a cycle in a release whose name contains 'Release 1.0'",
      },
    ],
    hints: [
      "PAGING: while pagination.hasMore is true, call again with next=pagination.next, the same projectKey and the same limit. There is no page number or offset. To change the filter, sort or fields, start again without next.",
      "'Invalid or expired pagination cursor' means the cursor was changed, expired, or belongs to another project: start again without next.",
      "NAME MATCH: the name filter is a 'contains' match, so check for the exact name in the results. If several builds fit what the user asked for, ask which one.",
      "ARCHIVED: archived builds are left out unless the filter has isArchived: true, which returns archived ones only. To get both, make two calls: one with isArchived: true and one without it.",
      "The ID is returned as buildId. Use its value for dropID in 'Bulk Update Test Case Execution Status' and for buildID in 'Import Automation Test Results'.",
      "NOT A CYCLE ID: buildID in 'Update Cycle' and in the releaseCycleMapping of 'Create Test Suite' is a CYCLE ID (cycleId) from 'Fetch Cycles'. Never pass a buildId from this tool there.",
      "There is no filter by buildId. To find a build's name from its ID, page through the builds with limit 500 and match buildId; it may also be archived.",
      "A 403 can also mean the user has no access to the project, or that the QMetry plan does not include this API, not only a bad API key.",
    ],
    outputDescription:
      "JSON object with data (builds with the requested fields, by default buildId and name), total (all matches) and pagination { hasMore, next }. " +
      "createdDate is in UTC, as yyyy-MM-dd HH:mm:ss.",
    readOnly: true,
    idempotent: true,
    openWorld: false,
  },
  {
    title: "Fetch Platforms",
    toolset: "Projects",
    summary:
      "List or search the platforms (browsers, operating systems, devices, environments) of a QMetry project, one page at a time",
    handler: QMetryToolsHandlers.FETCH_PLATFORMS,
    inputSchema: PlatformArgsSchema,
    purpose:
      "Find a project's platforms and their IDs, for example to link a platform to a test suite or to filter executions by platform.",
    useCases: [
      "Resolve a platform name to the platformId other tools need",
      "List the active platforms available for a test suite",
      "Find archived platforms, or platforms by creator, creation date or attribute",
    ],
    examples: [
      {
        description: "List the project's active platforms",
        parameters: { projectKey: "MAC" },
        expectedOutput:
          "First 10 active platforms, newest first, each with platformId and name, plus total and pagination",
      },
      {
        description: "Find the ID of a platform by name",
        parameters: { projectKey: "MAC", filter: { name: "chrome" } },
        expectedOutput: "Active platforms whose name contains 'chrome'",
      },
      {
        description: "Get the following page",
        parameters: {
          projectKey: "MAC",
          next: "<pagination.next of the previous response>",
          limit: 10,
        },
        expectedOutput:
          "The next 10 platforms, with the filter, sort and fields of the first call",
      },
      {
        description: "List archived platforms by name, with who created them",
        parameters: {
          projectKey: "MAC",
          filter: { isArchived: true },
          sort: { name: "ASC" },
          fields: ["platformId", "name", "createdBy", "createdDate"],
        },
        expectedOutput:
          "Archived platforms only, A to Z, each with the four requested fields",
      },
      {
        description: "List platforms created in a date range",
        parameters: {
          projectKey: "MAC",
          filter: { createdDate: { from: "2026-03-01", to: "2026-03-31" } },
        },
        expectedOutput: "Active platforms created in March 2026",
      },
    ],
    hints: [
      "PAGING: while pagination.hasMore is true, call again with next=pagination.next, the same projectKey and the same limit. There is no page number or offset. To change the filter, sort or fields, start again without next.",
      "'Invalid or expired pagination cursor' means the cursor was changed, expired, or belongs to another project: start again without next.",
      "NAME MATCH: the name filter is a 'contains' match, so check for the exact name in the results. If several platforms fit what the user asked for, ask which one.",
      "ARCHIVED: archived platforms are left out unless the filter has isArchived: true, which returns archived ones only. To get both, make two calls: one with isArchived: true and one without it.",
      "The ID is returned as platformId. Use its value for qmPlatformId in 'Link Platforms to Test Suite' and for the 'platformID' filter field of the execution tools.",
      "A 403 can also mean the user has no access to the project, or that the QMetry plan does not include this API, not only a bad API key.",
    ],
    outputDescription:
      "JSON object with data (platforms with the requested fields, by default platformId and name), total (all matches) and pagination { hasMore, next }. " +
      "createdDate is in UTC, as yyyy-MM-dd HH:mm:ss.",
    readOnly: true,
    idempotent: true,
    openWorld: false,
  },
  {
    title: "Fetch API Call Quota",
    toolset: "Projects",
    summary:
      "Fetch the hourly and daily QMetry Open API call limits, calls consumed, calls remaining, and reset times",
    handler: QMetryToolsHandlers.FETCH_API_QUOTA_STATUS,
    inputSchema: ApiQuotaStatusArgsSchema,
    purpose:
      "Check the Open API call quota for the QMetry account behind the configured API key. " +
      "Returns whether limits are enforced, plus the hourly and daily limit, consumed and remaining counts, " +
      "and when each window resets. Calls to this tool do not count toward the quota.",
    useCases: [
      "Check how many API calls remain before running a large batch of operations",
      "Diagnose rate-limit or quota-exceeded errors returned by other QMetry tools",
      "Find out when the hourly or daily quota will reset",
      "Confirm whether API call limits are enabled for the instance",
    ],
    examples: [
      {
        description: "Check the current API call quota",
        parameters: {},
        expectedOutput:
          "limitEnabled flag, hourly and daily { limit, consumed, remaining, resetsAt }, and serverTime",
      },
    ],
    hints: [
      "No parameters are needed — the quota belongs to the account/API key, not to a project",
      "Calling this tool is free: it does not consume hourly or daily quota",
      "If limitEnabled is false, no API call limits are enforced and the counts are informational only",
      "resetsAt and serverTime are UTC ISO-8601 timestamps — compare resetsAt with serverTime, not with local time, to compute time until reset",
      "Before a large batch of create/update/link calls, check hourly.remaining and daily.remaining and warn the user if the batch would exceed them",
      "If another QMetry tool fails with a rate-limit or quota error, call this tool to report remaining calls and the reset time",
    ],
    outputDescription:
      "JSON object: limitEnabled (boolean), hourly and daily objects each with limit, consumed, remaining (numbers) and resetsAt (UTC timestamp), and serverTime (UTC timestamp)",
    readOnly: true,
    idempotent: true,
    openWorld: false,
  },
  {
    title: "Create Release",
    toolset: "Projects",
    summary:
      "Create a new release in QMetry with optional cycle for test planning and execution tracking",
    handler: QMetryToolsHandlers.CREATE_RELEASE,
    inputSchema: CreateReleaseArgsSchema,
    purpose:
      "Create a new release in QMetry to organize test execution phases. " +
      "Releases represent major versions or milestones in your project. " +
      "Optionally create a cycle within the release for more granular test execution planning. " +
      "This tool helps establish the test planning hierarchy and enables better test execution tracking.",
    useCases: [
      "Create a new release for a major product version (e.g., v2.0, Q1 Release)",
      "Create a release with an initial cycle for immediate test planning",
      "Set up release dates for sprint planning and milestone tracking",
      "Organize test execution by product versions and cycles",
      "Create release hierarchy for better test planning and reporting",
      "Establish test execution phases with releases and cycles",
    ],
    examples: [
      {
        description: "Create a basic release with just a name",
        parameters: {
          projectKey: "MAC",
          release: {
            name: "Release 2.0",
          },
        },
        expectedOutput:
          "Release 'Release 2.0' created successfully with generated release ID",
      },
      {
        description: "Create a release with description and dates",
        parameters: {
          projectKey: "MAC",
          release: {
            name: "Q1 2024 Release",
            description: "First quarter release for 2024",
            startDate: "2024-01-01",
            targetDate: "2024-03-31",
          },
        },
        expectedOutput:
          "Release 'Q1 2024 Release' created with start date 2024-01-01 and target date 2024-03-31",
      },
      {
        description: "Create a release with an initial cycle",
        parameters: {
          projectKey: "MAC",
          release: {
            name: "Release 3.0",
            description: "Major product update",
          },
          cycle: {
            name: "Sprint 1",
            isLocked: false,
            isArchived: false,
          },
        },
        expectedOutput:
          "Release 'Release 3.0' created with cycle 'Sprint 1' for test execution planning",
      },
      {
        description: "Create a release with all details",
        parameters: {
          projectKey: "MAC",
          release: {
            name: "Summer 2024 Release",
            description: "Summer product release with new features",
            startDate: "2024-06-01",
            targetDate: "2024-08-31",
          },
          cycle: {
            name: "Beta Testing Cycle",
            isLocked: false,
          },
        },
        expectedOutput:
          "Release 'Summer 2024 Release' created with dates and 'Beta Testing Cycle' for test execution",
      },
    ],
    hints: [
      "CRITICAL: release.name is REQUIRED - must provide a name for the release",
      "DATES: send startDate and targetDate as ISO 'YYYY-MM-DD' (user says '31 Mar 2024' → '2024-03-31'). The server converts them to the API key user's date format, so don't call 'Fetch QMetry Project Info' for it. A value that is not a real date is refused before anything is sent.",
      "release.projectID is the numeric project ID, not the projectKey. If omitted, the server fills it from the project given by projectKey. Pass projectKey for the target project; do not put the key in projectID",
      "To set projectID explicitly, use projectInfo.currentProjectId from Fetch QMetry Project Info for the same projectKey",
      "cycle parameter is completely optional - omit it if you only want to create a release",
      "If providing cycle, cycle.name is REQUIRED",
      "cycle.isLocked defaults to false if not provided - set to true to prevent modifications",
      "cycle.isArchived defaults to false if not provided - set to true to archive immediately (rare)",
      "Releases can have multiple cycles added later using other tools",
      "Use descriptive release names like 'Release 2.0', 'Q1 2024', 'Sprint 15' for better organization",
      "startDate and targetDate help with sprint planning and milestone tracking",
      "Creating a release with a cycle is useful for immediate test planning after release creation",
      "Release hierarchy: Project → Release → Cycle → Test Execution",
      "After creating a release, you can associate test suites and test cases with it",
      "Verify the new release with 'Fetch Releases', and its cycle with 'Fetch Cycles'",
    ],
    outputDescription:
      "JSON object containing the created release ID, release details, and cycle information if provided",
    readOnly: false,
    idempotent: false,
  },
  {
    title: "Create Cycle",
    toolset: "Projects",
    summary:
      "Create a new cycle within an existing release in QMetry for test execution planning",
    handler: QMetryToolsHandlers.CREATE_CYCLE,
    inputSchema: CreateCycleArgsSchema,
    purpose:
      "Create a new cycle within an existing release to organize test execution phases. " +
      "Cycles represent specific testing iterations, sprints, or phases within a release. " +
      "This tool requires an existing release and creates a cycle associated with it. " +
      "Essential for granular test planning and sprint-based test execution tracking.",
    useCases: [
      "Create a new test cycle for a sprint within an existing release",
      "Add additional testing phases to an existing release",
      "Set up regression testing cycles for a specific release",
      "Organize test execution by sprints, phases, or iterations",
      "Create cycles with specific date ranges for milestone tracking",
      "Establish test execution phases within release planning",
    ],
    examples: [
      {
        description: "Create a basic cycle with just a name in a release",
        parameters: {
          projectKey: "MAC",
          cycle: {
            name: "Sprint 2",
            releaseID: 12345,
          },
        },
        expectedOutput:
          "Cycle 'Sprint 2' created successfully in release ID 12345",
      },
      {
        description: "Create a cycle with description and dates",
        parameters: {
          projectKey: "MAC",
          cycle: {
            name: "Regression Testing Cycle",
            description: "Full regression testing for release 2.0",
            startDate: "2024-01-15",
            targetDate: "2024-01-31",
            releaseID: 12345,
          },
        },
        expectedOutput:
          "Cycle 'Regression Testing Cycle' created with start date 2024-01-15 and target date 2024-01-31 in release 12345",
      },
      {
        description: "Create a locked cycle to prevent modifications",
        parameters: {
          projectKey: "MAC",
          cycle: {
            name: "Final QA Cycle",
            description: "Locked cycle for final QA testing",
            isLocked: true,
            isArchived: false,
            releaseID: 12345,
          },
        },
        expectedOutput:
          "Locked cycle 'Final QA Cycle' created in release 12345 to prevent modifications",
      },
      {
        description:
          "Create a cycle with all details including project ID and dates",
        parameters: {
          projectKey: "MAC",
          cycle: {
            name: "Sprint 3 - Feature Testing",
            description: "Testing new features for Sprint 3",
            startDate: "2024-02-01",
            targetDate: "2024-02-15",
            isLocked: false,
            isArchived: false,
            projectID: 67890,
            releaseID: 12345,
          },
        },
        expectedOutput:
          "Cycle 'Sprint 3 - Feature Testing' created with dates and project context in release 12345",
      },
    ],
    hints: [
      "CRITICAL: cycle.releaseID is REQUIRED - must provide the release ID to associate this cycle with",
      "CRITICAL: cycle.name is REQUIRED - must provide a name for the cycle",
      "HOW TO GET releaseID: call 'Fetch Releases' (same projectKey) with filter.name, match the release by name (case-insensitively) and use its releaseId; never guess IDs. " +
        "Example: for 'Create cycle Sprint 2 in Release 2.0', find the release named 'Release 2.0' and pass its releaseId as cycle.releaseID",
      "If the release is not found, tell the user and list the available releases. Do not create the cycle in another release",
      "If several releases match the name, ask the user which one to use",
      "DATES: send startDate and targetDate as ISO 'YYYY-MM-DD' (user says '31 Mar 2024' → '2024-03-31'). The server converts them to the API key user's date format, so don't call 'Fetch QMetry Project Info' for it. A value that is not a real date is refused before anything is sent.",
      "cycle.projectID is the numeric project ID, not the projectKey. If omitted, the server fills it from the project given by projectKey. Pass projectKey for the target project; do not put the key in projectID",
      "To set projectID explicitly, use projectInfo.currentProjectId from Fetch QMetry Project Info for the same projectKey",
      "cycle.isLocked defaults to false if not provided - set to true to prevent modifications",
      "cycle.isArchived defaults to false if not provided - set to true to archive immediately (rare)",
      "Use descriptive cycle names like 'Sprint 2', 'Regression Cycle', 'Alpha Testing' for better organization",
      "startDate and targetDate help with sprint planning and milestone tracking",
      "Cycle hierarchy: Project → Release → Cycle → Test Execution",
      "After creating a cycle, you can associate test suites and test cases with it",
      "Verify the new cycle with 'Fetch Cycles' (releaseId and filter.name)",
      "DIFFERENCE FROM CREATE_RELEASE: This tool creates a cycle in an EXISTING release, while CREATE_RELEASE can create a release with an optional cycle",
      "If you need to create both a release and a cycle together, use CREATE_RELEASE tool instead",
      "If release doesn't exist yet, create it first with CREATE_RELEASE, then add more cycles with this tool",
    ],
    outputDescription:
      "JSON object containing the created cycle ID, cycle details, and association with the release",
    readOnly: false,
    idempotent: false,
  },
  {
    title: "Update Cycle",
    toolset: "Projects",
    summary:
      "Update an existing cycle within a release in QMetry (name, start date or target date)",
    handler: QMetryToolsHandlers.UPDATE_CYCLE,
    inputSchema: UpdateCycleArgsSchema,
    purpose:
      "Update an existing cycle (a testing iteration, sprint or phase within a release). " +
      "Requires cycle.buildID and cycle.releaseID to identify the cycle, plus at least one of " +
      "cycle.name, cycle.startDate or cycle.targetDate to change.",
    useCases: [
      "Rename a cycle",
      "Move a cycle's start or target date after a schedule change",
      "Update a cycle's name and dates in one call",
    ],
    examples: [
      {
        description: "Update cycle name",
        parameters: {
          projectKey: "MAC",
          cycle: {
            name: "Alpha_v1_Updated",
            buildID: 1494,
            releaseID: 3729,
          },
        },
        expectedOutput:
          "Cycle updated successfully with new name 'Alpha_v1_Updated'",
      },
      {
        description: "Update cycle dates",
        parameters: {
          projectKey: "MAC",
          cycle: {
            startDate: "2018-10-10",
            targetDate: "2018-11-11",
            buildID: 1494,
            releaseID: 3729,
          },
        },
        expectedOutput:
          "Cycle dates updated successfully with new start date 2018-10-10 and target date 2018-11-11",
      },
      {
        description: "Update cycle name and dates together",
        parameters: {
          projectKey: "MAC",
          cycle: {
            name: "Sprint 2 - Updated",
            startDate: "2024-01-15",
            targetDate: "2024-01-31",
            buildID: 1494,
            releaseID: 3729,
          },
        },
        expectedOutput: "Cycle updated with new name and dates successfully",
      },
    ],
    hints: [
      "CRITICAL: cycle.buildID and cycle.releaseID are REQUIRED",
      "CRITICAL: provide AT LEAST ONE of cycle.name, cycle.startDate, cycle.targetDate",
      "cycle.buildID is the cycle's numeric ID - QMetry calls cycles 'builds'. cycle.releaseID is the ID of the release that contains it",
      "HOW TO GET THE IDs: call 'Fetch Cycles' with releaseName and filter.name, match the cycle by name (case-insensitively), and pass its cycleId as cycle.buildID and its releaseId as cycle.releaseID; never guess IDs",
      "Cycle names can repeat across releases - if the user did not name the release and several cycles match, ask which one to update",
      "If the cycle is not found, tell the user and list the cycles available in that release",
      "Before renaming, call 'Fetch Cycles' with releaseId and filter.name set to the new name; if that release already has a cycle with exactly that name, tell the user instead of calling this tool",
      "Omit cycle.name when not renaming",
      "Only include the fields you want to change - omitted fields stay unchanged",
      "DATES: send startDate and targetDate as ISO 'YYYY-MM-DD' (user says '31 Mar 2024' → '2024-03-31'). The server converts them to the API key user's date format, so don't call 'Fetch QMetry Project Info' for it. A value that is not a real date is refused before anything is sent.",
      "To update the release itself use Update Release; to create a cycle use Create Cycle",
      "Verify the change afterwards with 'Fetch Cycles' (releaseId and filter.cycleId)",
    ],
    outputDescription:
      "JSON object containing the updated cycle details and confirmation of update",
    readOnly: false,
    idempotent: true,
  },
  {
    title: "Update Release",
    toolset: "Projects",
    summary:
      "Update an existing release in QMetry (name, description, start date or target date)",
    handler: QMetryToolsHandlers.UPDATE_RELEASE,
    inputSchema: UpdateReleaseArgsSchema,
    purpose:
      "Update an existing release to keep release planning accurate. " +
      "Requires release.releaseID to identify the release, plus at least one of " +
      "release.name, release.description, release.startDate or release.targetDate to change.",
    useCases: [
      "Rename a release",
      "Update a release description",
      "Move a release's start or target date after a schedule change",
      "Update several release fields in one call",
    ],
    examples: [
      {
        description: "Rename a release (projectID filled from the project)",
        parameters: {
          projectKey: "MAC",
          release: {
            releaseID: 1631,
            name: "Q3-25 Performance Benchmarking",
          },
        },
        expectedOutput: "Release 1631 renamed successfully",
      },
      {
        description: "Update release dates",
        parameters: {
          projectKey: "MAC",
          release: {
            projectID: 347,
            releaseID: 1631,
            startDate: "2025-06-25",
            targetDate: "2025-06-26",
          },
        },
        expectedOutput: "Release 1631 dates updated successfully",
      },
      {
        description: "Update name, description and dates together",
        parameters: {
          projectKey: "MAC",
          release: {
            projectID: 347,
            releaseID: 1631,
            name: "Release 2.1",
            description: "<p><strong>Sprint 53</strong></p>",
            startDate: "2025-06-25",
            targetDate: "2025-06-26",
          },
        },
        expectedOutput:
          "Release 1631 updated with new name, description and dates",
      },
    ],
    hints: [
      "CRITICAL: release.releaseID is REQUIRED",
      "CRITICAL: provide AT LEAST ONE of release.name, release.description, release.startDate, release.targetDate",
      "release.projectID is the NUMERIC project ID, not the projectKey string. Usually omit it: the server fills it from the project given by projectKey. Pass projectKey for the target project; never put the key in projectID",
      "HOW TO GET releaseID: call 'Fetch Releases' with filter.name, match the release by name (case-insensitively) and use its releaseId; never guess IDs",
      "If several releases match the name, ask the user which one to update",
      "Release names must be UNIQUE within a project. Before renaming, call 'Fetch Releases' with filter.name set to the new name; " +
        "if a release with exactly that name exists, tell the user instead of calling this tool. QMetry otherwise rejects the update with code AD.RELEASE_DUPLICATE ('Duplicate Release name is not allowed.')",
      "Omit release.name when not renaming - leaving it out never triggers the duplicate-name check",
      "Only include the fields you want to change - omitted fields stay unchanged",
      "DATES: send startDate and targetDate as ISO 'YYYY-MM-DD' (user says '31 Mar 2024' → '2024-03-31'). The server converts them to the API key user's date format, so don't call 'Fetch QMetry Project Info' for it. A value that is not a real date is refused before anything is sent.",
      "release.description accepts HTML (e.g. '<p>text</p>')",
      "To update a cycle inside a release use Update Cycle; to create a release use Create Release",
      "Verify the change afterwards with 'Fetch Releases' (filter.releaseId)",
    ],
    outputDescription:
      "JSON object containing the updated release details and confirmation of update",
    readOnly: false,
    idempotent: true,
  },
];
