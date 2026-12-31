![qmetry.png](./images/embedded/qmetry.png)

The QMetry client provides the following test management capabilities as listed below. Tools for QMetry require a `QMETRY_API_KEY`. These QMetry MCP tools are available from QMetry version 8.23.0 onwards, for both cloud and on-prem deployment.

## Available Tools

### Choosing the project

Every QMetry tool that works inside a project **requires** `projectKey`. A call that leaves it out, or passes a blank value or `default`, is rejected before any request is sent; the server never falls back to the project selected in the QMetry UI for these tools. The MCP server keeps no project between calls, so each call names its own project.

To find the key: a project name is looked up with `Fetch QMetry list Projects` and a `name` filter; a numeric project ID is matched against the `projectID` of the rows that tool returns. When the user names no project, the AI asks which one and offers that list.

Three tools do not need a project: `Fetch QMetry list Projects`, `Fetch QMetry Project Info` and `Fetch API Call Quota`. Calling `Fetch QMetry Project Info` without `projectKey` returns the project selected in the QMetry UI by the API key's user; use it only when that is what the user asks for.

Every project-scoped response reports the project it ran against (`{"project": {"key", "source"}}`, plus `id` when the call used the project's numeric ID, and `id` and `name` when it looked up project info). An invalid project key returns an error with "Did you mean" suggestions.

No tool needs the numeric project ID as well as `projectKey`. Where the QMetry API needs the ID (creating or updating releases, creating cycles, linking releases and cycles, quality gates), the server looks it up from the call's `projectKey`, so the key and the ID always name the same project, also right after switching projects. Each project is looked up once and its ID is then reused, separately for each QMetry URL and API key or token, until the server stops or the cache lifetime ends (`CACHE_TTL`, 24 hours by default; `CACHE_ENABLED=false` looks it up on every call).

### `get_qmetry_project`

-   Purpose: Fetch a QMetry project's configuration for the given `projectKey`. Without `projectKey`, returns the project currently selected in QMetry (`currentProjectId`, `currentProjectName`); use that only when the user asks for it.
-   Returns: The project's application context, built from two QMetry calls (`/rest/api/1/client/data` and `/rest/api/1/project/externaltracker`): the `userInfo`, `clientConfigInfo`, `projectInfo`, `modules` and `tcRunTimer` sections (root folders, `isRQConfigured`, `currentProjectId`, `currentProjectName` and `projectKey` are under `projectInfo`), the external tracker flags `isExtTrackerConfigured` and `extTrackerType`, the user's `dateTimeFormatID`, and the `dateTimeFormatNew` list of supported date formats.
-   Use case: Find out which project will be used, or retrieve a project's configuration. It does not change the selected project. Execution statuses and custom list values are no longer part of this response; use `Fetch Execution Statuses` and `Fetch Custom Lists`.

### `fetch_execution_statuses`

-   Purpose: Fetch the execution statuses (Pass, Fail, Not Run, Blocked, ...) available to the API key's user in a project.
-   Parameters: Project key (`projectKey`, required).
-   Returns: A list of statuses, each with `id`, `name`, `displayName`, `priority`, `defaultPriority`, `defaultRunName`, `isArchived`, `isMasterStatus` and `isDefault` (icons, colors and timer flags are dropped). The server first reads the user's role (`/rest/admin/getrolerights`) and then lists that role's statuses (`/rest/admin/execution/list`).
-   Use case: Find the `runStatusID` for `Bulk Update Test Case Execution Status` by matching the status's `displayName`.

### `fetch_custom_lists`

-   Purpose: Fetch every custom list of a project with its values (`/rest/api/1/project/listfieldvalues`).
-   Parameters: Project key (`projectKey`, required).
-   Returns: The full response, one entry per list (for example `priority`, `testCaseState`, `component`, `issueType`, `issuePriority`, and the project's user-defined lists), each value as `{ id, name, uniqueLabel, isArchived }`, plus the project's users under `user` as `{ id, name, igConfigurationID, isActive }`.
-   Use case: Resolve a named value (priority, status, type, component, ...) to the ID a create or update tool needs.

### `list_qmetry_project_list`

-   Purpose: Fetch QMetry projects list including projectID, name, projectKey, isArchived and folderPath needed for other operations.
-   Returns: Complete list of project details, folderPaths, and project configuration.
-   Use case: Retrieve all projects available in your account.

### `create_release`

-   Purpose: "Create a new release in QMetry with optional cycle for test planning and execution tracking.
-   Parameters: Release name (`name`), optional `startDate` and `targetDate` (ISO `YYYY-MM-DD`; the server converts them to the API key user's date format), Cycle name (`name`) Optional, If not provided, a "Default Cycle" is created automatically.
-   Returns: JSON object containing the new release ID, releaseName, and build JSON Object.
-   Use case: Create release for better test planning.

### `create_cycle`

-   Purpose: Create a new cycle within an existing release in QMetry for test execution planning.
-   Parameters: Cycle name (`name`), Release name (`name`) or Release ID, optional `startDate` and `targetDate` (ISO `YYYY-MM-DD`; the server converts them to the API key user's date format).
-   Returns: JSON object containing the new build ID, and metadata.
-   Use case: Create a new test cycle for a sprint within an existing release for planning.

### `update_release`

-   Purpose: Update an existing release in QMetry (name, description, start date or target date).
-   Parameters: Project key (`projectKey`, required) and Release ID (`releaseID`), plus at least one of `name`, `description`, `startDate`, `targetDate`. Dates are sent as ISO `YYYY-MM-DD` and converted by the server to the API key user's date format.
-   Returns: JSON object confirming the update.
-   Use case: Rename a release or move its dates after a schedule change. Release names must be unique within the project (`AD.RELEASE_DUPLICATE` otherwise).

### `fetch_releases`

-   Purpose: List or search the releases of a QMetry project, one page at a time.
-   Parameters: `projectKey` (required), `limit` (1 to 500, default 10), `next` (cursor from the previous page), `filter` (`releaseId`, `name`, `description`, `cycleCount`, `isArchived`, `isDefault`, `createdDate`, `startDate`, `completionDate`), `sort` (one of `releaseId` or `name`, default newest first) and `fields` (default `releaseId` and `name`).
-   Returns: Matching releases (`data`), the `total` number of matches, and `pagination` (`hasMore`, `next`). Archived releases are left out unless `filter.isArchived` is `true`, which returns archived ones only. Dates are in the API key user's date format; `startDateUtc` and `completionDateUtc` are in UTC.
-   Use case: Find a release's ID by name before creating a cycle in it or updating it.

### `fetch_cycles`

-   Purpose: List or search the cycles of one release, several releases or a whole QMetry project, one page at a time.
-   Parameters: `projectKey` (required), `releaseId` (one ID or a list) or `releaseName` (both optional; without them every release of the project is searched, up to 500), `limit` (1 to 500, default 10), `next` (cursor from the previous page), `filter` (`cycleId`, `name`, `description`, `isArchived`, `isDefault`, `createdDate`, `startDate`, `completionDate`), `sort` (one of `cycleId` or `name`, default newest first) and `fields` (default `cycleId`, `name`, `releaseId` and `associatedRelease`).
-   Returns: Matching cycles (`data`), each with the ID and name of its release, the `total` number of matches, and `pagination` (`hasMore`, `next`). Archived cycles are left out unless `filter.isArchived` is `true`, which returns archived ones only; every cycle of an archived release is archived. An empty result says in `_note` when archived cycles were not searched.
-   Use case: Find a cycle's ID, together with its release's ID, before linking a test suite, test case or requirement to it.

### `fetch_builds`

-   Purpose: List or search the builds of a QMetry project, one page at a time.
-   Parameters: `projectKey` (required), `limit` (1 to 500, default 10), `next` (cursor from the previous page), `filter` (`name`, `isArchived`, `cycleCount`, `releaseCount`, `associatedReleaseNames`, `defaultCycleNames`, `defaultReleaseNames`, `defaultReleaseCycles`), `sort` (`name` only, default newest first) and `fields` (default `buildId` and `name`).
-   Returns: Matching builds (`data`), the `total` number of matches, and `pagination` (`hasMore`, `next`). Archived builds are left out unless `filter.isArchived` is `true`, which returns archived ones only. `createdDate` is in UTC (`yyyy-MM-dd HH:mm:ss`).
-   Use case: Find a build's ID by name before updating execution statuses or importing automation results.

### `fetch_platforms`

-   Purpose: List or search the platforms of a QMetry project, one page at a time.
-   Parameters: `projectKey` (required), `limit` (1 to 500, default 10), `next` (cursor from the previous page), `filter` (`platformId`, `name`, `createdBy`, `platformAttributes`, `isArchived`, `createdDate`), `sort` (one of `platformId` or `name`, default newest first) and `fields` (default `platformId` and `name`).
-   Returns: Matching platforms (`data`), the `total` number of matches, and `pagination` (`hasMore`, `next`). Archived platforms are left out unless `filter.isArchived` is `true`, which returns archived ones only. `createdDate` is in UTC (`yyyy-MM-dd HH:mm:ss`).
-   Use case: Find a platform's ID by name before linking it to a test suite or filtering executions.

### `fetch_api_call_quota`

-   Purpose: Fetch the QMetry Open API call quota for the account behind the configured API key. Calls to this tool do not count toward the quota.
-   Returns: Whether limits are enforced (`limitEnabled`), hourly and daily `limit`, `consumed`, `remaining` and `resetsAt` (UTC), and `serverTime`.
-   Use case: Check remaining calls before a large batch of operations, diagnose rate-limit or quota-exceeded errors, find out when the quota resets.

### `create_requirement`

-   Purpose: Create a new requirement in QMetry with metadata and release/cycle mapping.
-   Parameters: Requirement name (`name`), optional folder ID (`rqFolderId`), priority, component array, owner (`requirementOwner`), state (`requirementState`), description, release/cycle mapping (`associateRelCyc`, `releaseCycleMapping`), and custom fields (`udfFields`).
-   Returns: JSON object containing the new requirement ID, summary, and creation metadata.
-   Use case: Create requirements with detailed metadata and custom fields (UDFs), set priority/state using valid IDs from `Fetch Custom Lists` and owner from project info, associate with release/cycle for planning, create requirements in a specific folder.
-   Note: If the project's Requirement module is integrated with Jira or Azure, this tool will refuse to create the requirement in QMetry — requirements must be created directly in the external system (Jira or Azure) and synced into QMetry.

### `update_requirement`

-   Purpose: Update an existing QMetry requirement by requirement ID and version ID.
-   Parameters: Requirement ID (`rqId`), version ID (`rqVersionId`), optional flag to create a new version (`updateWithVersion`), and optional fields to update including name, description, priority, owner (`requirementOwner`), state (`requirementState`), component array, attachments, and custom fields (`udfFields`, `UDF`).
-   Returns: JSON object containing the updated requirement ID, summary, and update metadata.
-   Use case: Update requirement metadata or custom fields (UDFs), change priority/owner/state, modify description, create a new requirement version while updating, bulk update using entity key auto-resolution.
-   Note: If the project's Requirement module is integrated with Jira or Azure, this tool will refuse to update the requirement in QMetry — requirements must be updated directly in the external system (Jira or Azure) and synced into QMetry.

### `fetch_requirements`

-   Purpose: List or search the requirements of a QMetry project, one page at a time, including requirements synced from Jira or Azure.
-   Parameters: `projectKey` (required), `limit` (1 to 500, default 10), `next` (cursor from the previous page), `filter` (`entityKey`, `rqIds`, `externalKey`, `name`, `priority`, `requirementState`, `component`, `requirementOwner`, `reviewStatus`, `createdBy`, `updatedBy`, `createdSystem`, `createdDate`, `updatedDate`, `linkedTcCount`, `linkedDfCount`, `attachmentCount`, `isArchived`, `folderId`, `folderPath`, `includeSubFolders`, `version`, `customFields`) and `fields` (standard or custom field names).
-   Returns: Matching requirements (`data`), oldest first, and `pagination` (`hasMore`, `next`). There is no total count. Only active requirements are returned unless `isArchived` is `true`. Custom fields are returned only when listed in `fields`. Dates are in the API key user's date format.
-   Use case: Find requirements by key, Jira/Azure key, name, priority, state, owner, folder, date or custom field, or get the numeric requirement ID (`rqID`) other tools need.
-   Note: Lists and people are filtered by name, not ID. The `name` filter matches whole words (`log*` for words starting with "log"). Custom date fields take `{ "from", "to" }` with both dates as `yyyy-MM-dd`.
-   Known limitation: QMetry does not return the requirement version ID here yet. Read it from `rqVersionID` of `qmetry_requirement_details`, passing `associatedVersion` as the version. Requirements cannot be filtered by release or cycle.

### `qmetry_requirement_details`

-   Purpose: Get the QMetry requirement details.
-   Parameters: Requirement identifier (`id`, the numeric `rqID`), version number (`version`; the latest one is `associatedVersion` from `fetch_requirements`).
-   Returns: Complete details for the given requirement, including its version ID (`rqVersionID`).
-   Use case: Retrieve requirement details, or the version ID needed to update or link a requirement.

### `linked_requirements_to_testcase`

-   Purpose: Link requirements to test case.
-   Parameters: Test case identifier (`tcID`), test case version identifier (`tcVersionId`), and requirement version identifiers (`rqVersionIds`).
-   Returns: Requirements linked to test case successfully.
-   Use case: Link requirements to test case.

### `fetch_test_cases_linked_to_requirement`

-   Purpose: Get test cases that are linked to a specific requirement in QMetry.
-   Parameters: Requirement numeric ID (`rqID`).
-   Returns: Complete list of test cases linked to a requirement.
-   Use case: Retrieve all test cases linked to a specific requirement.

### `fetch_requirements_linked_to_test_case`

-   Purpose: Get requirements that are linked to a specific test case in QMetry.
-   Parameters: Test Case numeric ID (`tcID`).
-   Returns: Complete list of requirements linked to a test case.
-   Use case: Retrieve all requirements linked to a specific test case.

### `create_test_case`

-   Purpose: Create a new test case in QMetry with steps, metadata, and release/cycle mapping.
-   Parameters: Test case folder ID (`tcFolderID`), test case name (`name`), optional steps array with custom fields, priority, components, owner, state, type, testing type, estimated time, description, and release/cycle mapping.
-   Returns: JSON object containing the new test case ID, summary, and creation metadata.
-   Use case: Create test cases with detailed steps and custom fields (UDFs), set priority/component using valid IDs from `Fetch Custom Lists` and owner from project info, associate with release/cycle for planning, add test cases for automation or manual testing types.

### `update_test_case`

-   Purpose: Update an existing QMetry test case by test case ID.
-   Parameters: Test case ID (`tcID`), version ID (`tcVersionID`), optional fields to update including name, priority, owner, component, state, type, description, estimated time, testing type, steps array, remove steps array, and step update flag (`isStepUpdated`).
-   Returns: JSON object containing the updated test case information and metadata.
-   Use case: Update test case metadata or steps with custom fields (UDFs), edit/add/remove test steps with step IDs, change priority/owner/state, update only metadata without affecting steps, modify description or estimated time.

### `fetch_test_cases`

-   Purpose: List or search the test cases of a QMetry project, one page at a time.
-   Parameters: `projectKey` (required), `limit` (1 to 500, default 10), `next` (cursor from the previous page), `filter` (`entityKey`, `tcIds`, `summary`, `priority`, `testCaseState`, `testCaseType`, `testingType`, `component`, `owner`, `createdBy`, `approvalStatus`, `executionMinutes`, `isShared`, `isArchived`, `createdDate`, `updatedDate`, `folderId` or `folderPath`, `includeSubFolders`, `version`, `customFields`) and `fields` (standard or custom field names).
-   Returns: Matching test cases (`data`), oldest first, and `pagination` (`hasMore`, `next`). There is no total count. Archived test cases are left out unless `filter.isArchived` is `true`, which returns archived ones only. Custom fields are returned only when listed in `fields`. Dates are in the API key user's date format.
-   Use case: Find test cases by key, name, priority, state, owner, folder, date or custom field, or get the IDs other tools need.
-   Note: Lists and people are filtered by name, not ID. The `summary` filter matches whole words (`log*` for words starting with "log"). Custom date fields take `{ "from", "to" }` with both dates as `yyyy-MM-dd`.

### `qmetry_testcase_details`

-   Purpose: Get the QMetry test case details.
-   Parameters: Test Case identifier (`tcID`).
-   Returns: Complete details for given test case.
-   Use case: Retrieve test case details.

### `qmetry_testcase_details_by_version`

-   Purpose: Get the QMetry test case detail for specific version.
-   Parameters: Test Case identifier (`id`), Version identifier (`version`).
-   Returns: Complete details for given test case version.
-   Use case: Retrieve test case details for a specific version.

### `qmetry_testcase_steps`

-   Purpose: Get the QMetry test case steps.
-   Parameters: Test Case identifier (`id`).
-   Returns: Complete test case steps details for given test case.
-   Use case: Retrieve test case steps.

### `qmetry_testcase_executions`

-   Purpose: Get execution records for a specific test case by ID.
-   Parameters: Test Case identifier (`tcID`).
-   Returns: Complete list of test case executions.
-   Use case: Retrieve available test case execution records including Test Run UDFs.

### `link_test_case_to_issues`

-   Purpose: Link one or more defects/issues to a QMetry test case.
-   Parameters: Test case entity key (`tcID`), array of numeric issue/defect IDs (`dfIDs`).
-   Returns: JSON object with success status and linkage details.
-   Use case: Link single or multiple defects/issues directly to a test case for traceability, automate defect coverage mapping, maintain issue-test case relationships.

### `create_test_suite`

-   Purpose: Create a new test suite in QMetry with metadata and release/cycle mapping.
-   Parameters: Test suite parent folder ID (`parentFolderId`), test suite name (`name`), optional automation flag (`isAutomatedFlag`), description, owner, state, and release/cycle mapping with build ID.
-   Returns: JSON object containing the new test suite ID, summary, and creation metadata.
-   Use case: Create test suites with metadata and custom fields (UDFs), set state using valid IDs from `Fetch Custom Lists` and owner from project info, associate with release/cycle/build for planning, create automated or manual test suites.

### `update_test_suite`

-   Purpose: Update an existing QMetry test suite by test suite ID.
-   Parameters: Test suite ID (`id`), entity key (`entityKey`), folder ID (`TsFolderID`), optional fields to update including name, description, owner, and state.
-   Returns: JSON object containing the updated test suite information and metadata.
-   Use case: Update test suite summary/name with custom fields (UDFs), change owner or state, modify description, bulk update using entity key auto-resolution.

### `fetch_test_suites`

-   Purpose: List or search the test suites of a QMetry project, one page at a time.
-   Parameters: `projectKey` (required), `limit` (1 to 500, default 10), `next` (cursor from the previous page), `filter` (`entityKey`, `tsIds`, `name`, `testSuiteState`, `testsuiteStatus`, `testsuiteOwner`, `platform`, `releaseNameList`, `cycleNameList`, `createdBy`, `updatedBy`, `createdDate`, `updatedDate`, `dateLastExecuted`, `linkedTcCount`, `linkedPlatform`, `attachmentCount`, `reflectCreated`, `isArchived`, `folderId` or `folderPath`, `includeSubFolders`, `customFields`) and `fields` (standard or custom field names).
-   Returns: Matching test suites (`data`), oldest first, and `pagination` (`hasMore`, `next`). There is no total count. Archived test suites are left out unless `filter.isArchived` is `true`, which returns archived ones only. Custom fields are returned only when listed in `fields`. Dates are in the API key user's date format.
-   Use case: Find test suites by key, name, state, owner, platform, release, cycle, folder, date or custom field, or get the numeric test suite ID (`tsID`) other tools need.
-   Note: Lists, people, platforms, releases and cycles are filtered by name, not ID. `testSuiteState` must have the same capitals. The `name` filter matches whole words (`log*` for words starting with "log", double quotes for an exact phrase). Custom date fields take `{ "from", "to" }` with both dates as `yyyy-MM-dd`.
-   Known limitations: QMetry currently returns `totalExecutionTime` as 0 for every test suite, and it cannot be used as a filter. With `releaseNameList` and `cycleNameList` together, QMetry checks each one separately, so a suite in several releases can be returned although it is not in that cycle of that release; `Fetch Executions by Test Suite` shows the real pairs.

### `link_testcases_to_testsuite`

-   Purpose: Link test cases to a test suite in QMetry.
-   Parameters: Test suite ID (`tsID`), array of test case version identifiers, flag to indicate if linking from requirements (default false).
-   Returns: JSON object with linkage status and details.
-   Use case: Link test cases to a test suite by entity keys, bulk link multiple test cases to a suite, automate test suite composition from test cases.

### `requirements_linked_testcases_to_testsuite`

-   Purpose: Link test cases (including those linked to requirements) to a test suite in QMetry.
-   Parameters: Test suite ID (`tsID`), array of test case version identifiers from requirements, flag to indicate linking from requirements (set to true).
-   Returns: JSON object with linkage status and details.
-   Use case: Link requirements-linked test cases to a test suite, bulk link multiple requirements-linked test cases, automate test suite composition from requirement-based test cases.

### `link_platforms_to_testsuite`

-   Purpose: Link one or more platforms to a QMetry test suite.
-   Parameters: Test suite ID (`qmTsId`), comma-separated platform IDs (`qmPlatformId`).
-   Returns: JSON object with linkage status, success message, and details.
-   Use case: Link single or multiple platforms to a test suite for cross-platform testing, define execution environments, organize test suites by supported platforms.

### `get_testsuites_by_testcase`

-   Purpose: Get test suites that can be linked to test cases in QMetry.
-   Parameters: Test Suite folder ID identifier (`tsFolderID`).
-   Returns: Complete list of test suites for the given test case.
-   Use case: Retrieve available test suites that can be linked to a test case.

### `get_testcases_by_testsuite`

-   Purpose: Get test cases that are linked to a specific test suite in QMetry.
-   Parameters: Test Suite identifier (`tsID`).
-   Returns: Complete list of test cases linked to the test suite with test case details and metadata.
-   Use case: Retrieve all test cases associated with a specific test suite for execution planning and management.

### `qmetry_executions_by_testsuite`

-   Purpose: Get executions for a given test suite in QMetry.
-   Parameters: Test Suite identifier (`tsID`), Test Suite folder ID (`tsFolderID`).
-   Returns: Complete list of executions for the test suite with execution details.
-   Use case: Retrieve test suite execution data.

### `get_testcase_runs_by_testsuite_run`

-   Purpose: Get test case runs under a specific test suite run execution in QMetry.
-   Parameters: Test Suite Run identifier (`test suite run ID`).
-   Returns: Complete list of test case runs with detailed execution information, status, tester details, and run metadata.
-   Use case: Retrieve individual test case execution results and status within a specific test suite run, including Test Run UDFs.

### `update_testcase_execution_status`

-   Purpose: Update the execution status of test cases within a specific test suite run in QMetry.
-   Parameters: Test Suite Run identifier (`qmTsRunId`), Test Case Run identifiers (`entityIDs`), Execution Status ID (`runStatusID`), Type of entity('TCR'/'TCSR') to execute (`entityType`), optional per-run Test Run UDF values (`udfValuesByRun`, keyed by Test Case Run ID and UDF field name; `TCR` only).
-   Returns: On success, `{ success, udfUpdates, statusUpdate }`. If any target run is missing a mandatory Test Run UDF, nothing is updated and the tool returns code `MANDATORY_TEST_RUN_UDF_MISSING` with the missing fields per run.
-   Use case: Update execution status for one or more test cases within a test suite run. For `TCR` updates, mandatory Test Run UDFs must be populated first; missing values can be supplied through `udfValuesByRun` and are written before the status is changed.

### `create_issue`

-   Purpose: Create a new issue in QMetry for linking to test executions.
-   Parameters: Issue name (`name`), issue type ID (`issueType`), issue priority ID (`issuePriority`), optional issue owner (`issueOwner`), description, affected release array, affected cycles array, and component array.
-   Returns: JSON object containing the new issue ID, defect ID, and creation metadata.
-   Use case: Create defects/issues with summary, metadata, and custom fields (UDFs), set issueType/priority using valid IDs from `Fetch Custom Lists` and owner from project info, associate with releases/cycles for planning, create issues for automation or manual testing types.

### `update_issue`

-   Purpose: Update an existing QMetry issue by defect ID.
-   Parameters: Defect ID (`DefectId`), optional entity key (`entityKey`), optional fields to update including summary, issue type, priority, owner, description, affected release, and affected cycles.
-   Returns: JSON object with update status and details.
-   Use case: Update issue summary/title with custom fields (UDFs), change issue priority/type/owner, update affected release or cycles, modify description, bulk update using DefectId and entityKey.

### `fetch_defects_or_issues`

-   Purpose: List or search the issues of a QMetry project, one page at a time, including issues synced from Jira or Azure.
-   Parameters: `projectKey` (required), `limit` (1 to 500, default 10), `next` (cursor from the previous page), `filter` (`entityKey`, `dfIds`, `externalKey`, `summary`, `issueType`, `issueState`, `issuePriority`, `component`, `issueOwner`, `createdBy`, `updatedBy`, `associatedReleases`, `associatedCycles`, `environment`, `createdSystem`, `createdDate`, `updatedDate`, `attachmentCount`, `linkedRqCount`, `linkedTcCount`, `linkedTcrCount`, `isWatcher`, `customFields`) and `fields` (standard or custom field names).
-   Returns: Matching issues (`data`), oldest first, and `pagination` (`hasMore`, `next`). There is no total count, and archived issues are not returned. Custom fields are returned only when listed in `fields`. Dates are in the API key user's date format.
-   Use case: Find issues by key, Jira/Azure key, summary, priority, state, owner, release, cycle, date or custom field, or get the numeric issue ID other tools need.
-   Note: Lists, people, releases and cycles are filtered by name, not ID, and list names must have the same capitals. The `summary` filter matches whole words (`log*` for words starting with "log"). Custom date fields take `{ "from", "to" }` with both dates as `yyyy-MM-dd`.
-   Known limitation: for issues synced from Jira, QMetry currently returns `issueState`, `issuePriority` and `issueType` empty, and filtering by them does not find these issues.

### `link_issues_to_testcase_run`

-   Purpose: Link one or more issues to a QMetry test case run (execution).
-   Parameters: Array of issue IDs (`issueIds`), test case run ID (`tcrId`).
-   Returns: JSON object with linkage status and details.
-   Use case: Link single or multiple issues to a test case run, automate defect association during test execution, maintain traceability between defects and test runs.

### `get_issues_linked_to_tc`

-   Purpose: Get issues that are linked to a specific test case in QMetry.
-   Parameters: Test Case identifier (`tcID`).
-   Returns: Complete list of issues linked to the test case with issue details, priorities, and status information.
-   Use case: Retrieve defects and issues associated with a specific test case for traceability and defect tracking.

### `get_linked_issues_by_testcase_run`

-   Purpose: Get issues that are linked to a specific test case run in QMetry.
-   Parameters: Test Case Run identifier (`entityId`).
-   Returns: Complete list of issues linked to the test case run with issue details, priorities, status, owner information, and linkage metadata.
-   Use case: Retrieve issues associated with specific test case executions for defect tracking, traceability analysis, and test execution quality monitoring.

### `fetch_issue_executions`

 -   Purpose: Get test case executions that are linked to a specific QMetry-native (non-Jira) defect/issue.
 -   Parameters: Defect/issue numeric ID (`linkedAssetId`), optional filter (`filter`), optional platform filter (`platformID`), and pagination (`start`, `page`, `limit`).
 -   Returns: Complete list of executions linked to the defect/issue, including Test Run UDF values when configured.
 -   Use case: Retrieve test executions associated with a defect for traceability/coverage analysis and inspect Test Run UDFs captured during execution.

### `import_automation_test_results`

-   Purpose: Import/Publish automation test results from TestNG, JUnit, Cucumber, Robot, HPUFT, or QAF frameworks into QMetry.
-   Parameters: file(Supported file formats: .json, .xml and .zip), entityType ( Supported values: TESTNG, CUCUMBER, JUNIT, HPUFT, QAF, ROBOT).
-   Returns: JSON object with requestId, status and additional metadata.
-   Use case: Import results from automated test executions for reporting and analysis.
-   Note: 1. If the uploaded file does not include a valid entityType, you must specify the entity type explicitly in your prompt (e.g., TESTNG, JUNIT, CUCUMBER, etc.), 2. The automation test result file must be available within your workspace before publishing.

### `get_automation_status`

-   Purpose: Get the status of an automation import job by request ID.
-   Parameters: Request identifier (`requestId`).
-   Returns: JSON object containing the automation status details (e.g., PASS, FAIL, IN_PROGRESS, etc.).
-   Use case: Check and track the processing status of a specific automation results import job.

## Notes

-   `fetch_releases`, `fetch_cycles`, `fetch_builds`, `fetch_platforms`, `fetch_test_cases`, `fetch_requirements`, `fetch_test_suites` and `fetch_defects_or_issues` are available from QMetry version 8.31.0 onwards.
-   Test Run UDFs support in `qmetry_testcase_executions`, `get_testcase_runs_by_testsuite_run`, and `fetch_issue_executions` is available from QMetry version 8.26.0
onwards.
