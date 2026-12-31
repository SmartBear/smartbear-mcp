# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### Added

- [QMetry] Added the `Fetch Execution Statuses` tool (`qmetry_fetch_execution_statuses`) to list the execution statuses available to the API key's user in a project (`projectKey` required). It reads the user's `roleID` from `/rest/admin/getrolerights` and lists that role's statuses from `/rest/admin/execution/list`. Each status's `execStatusManagementID` is returned as `id` (the `runStatusID` other tools take); `isAutoStopTimer`, `isAllowSuccessorExecution`, `isAutoPropagateStatus`, `defaultRunStatus`, `color`, `statusIcon` and `projectID` are dropped. `Bulk Update Test Case Execution Status` now tells the model to match a status by `displayName` from this tool
- [QMetry] Added the `Fetch Custom Lists` tool (`qmetry_fetch_custom_lists`) to return every custom list of a project with its values (`/rest/api/1/project/listfieldvalues`, `projectKey` required). Tool descriptions that told the model to read IDs from `customListObjs` in `Fetch QMetry Project Info` now point to this tool, except the owner/user lists, which are unchanged for now
- [QMetry] Added the `Update Release` tool (`qmetry_update_release`) to change an existing release's name, description, start date or target date. `projectKey` and `release.releaseID` are required, plus at least one field to change. Release names must be unique within a project; QMetry rejects duplicates with `AD.RELEASE_DUPLICATE`
- [QMetry] Added the `Fetch Issues Linked to Execution` tool (`qmetry_fetch_issues_linked_to_execution`) to list the issues linked to a test execution (test suite run). It takes the execution's `tsRunID`, or resolves it with `Fetch Executions by Test Suite` from the test suite, release, cycle and platform, all four required; if several executions match, the user is asked to pick one. Results show the execution header (test suite, release, cycle, platform), the total count, and each issue's key, summary, type, state and priority. Filtering and sorting are not supported yet
- [QMetry] Added the `Link Release Cycle with Requirement` tool (`qmetry_link_release_cycle_with_requirement`) to link releases and their cycles to requirements that already exist (`Update Requirement` cannot change releases or cycles). To create a requirement with a release/cycle, pass `releaseCycleMapping` to `Create Requirement` instead; its hints now say so. One call takes one or more releases (`releaseCycleMapping`, each with its `cycleIds`) and one or more requirement versions (`requirements`), and links every listed release/cycle to every listed requirement; a release or requirement listed twice is rejected before the request is sent. Release and cycle names are resolved with `Fetch Cycles`, a requirement key with `Fetch Requirements`, and a named version with `Fetch Requirement Details`; the latest version is used when none is given. If any of these cannot be resolved, the user is asked. Release/cycle pairs that were already linked are reported back (`duplicate_rel_cycle`, or `RQ.REL_CYC_EXIST` when all were); an invalid release (`CO.INVALID_RELEASE_ID`), cycle (`CO.INVALID_BUILD_ID`) or requirement (`RQ.ENTITY_NOT_FOUND_ERROR`) fails the whole request. The project's numeric ID that the API needs (`destinationProjectId`) is filled by the server from `projectKey`.
- [QMetry] Added the `Link Release Cycle with Test Case` tool (`qmetry_link_release_cycle_with_test_case`) to link releases and their cycles to test cases that already exist (`Update Test Case` cannot change releases or cycles). To create a test case with a release/cycle, pass `releaseCycleMapping` to `Create Test Case` instead; the `Create Test Case` and `Update Test Case` hints now say so. One call takes one or more releases (`releaseCycleMapping`, each with its `cycleIds`) and one or more test case versions (`testCases`, each `{ tcID, tcVersionID }`), and links every listed release/cycle to every listed test case; a release or test case listed twice is rejected before the request is sent. Release and cycle names are resolved with `Fetch Cycles`, a test case key with `Fetch Test Cases`, and a named version with `Fetch Test Case Version Details`; the latest version is used when none is given. If any of these cannot be resolved, the user is asked. Release/cycle pairs that were already linked are reported back (`duplicate_rel_cycle`, or `TC.REL_CYC_EXIST` when all were); an invalid release (`CO.INVALID_RELEASE_ID`), cycle (`CO.INVALID_BUILD_ID`) or test case (`RQ.ENTITY_NOT_FOUND_ERROR`) fails the whole request. The request-body building for this tool and `Link Release Cycle with Requirement` now lives in one shared helper. The project's numeric ID that the API needs (`destinationProjectId`) is filled by the server from `projectKey`.
- [BugSnag] Added `bugsnag_list_project_collaborators` tool to list the people with access to a project. Each collaborator includes `id`, `name`, `email`, `project_role` (their role on this project), `is_admin` (organization admin), `pending_invitation` and `last_request_at`. The optional `collaboratorNameEmailOrId` parameter filters by exact ID or by part of a name or email address, ignoring case. Account security fields (two-factor status, recovery codes, password change dates) are never returned. [#696](https://github.com/SmartBear/smartbear-mcp/pull/696)

### Removed

- [QMetry] **Breaking:** QMetry is deprecating the Get Info API (`/rest/admin/project/getinfo`), and the server no longer calls it. `Fetch QMetry Project Info` and every internal project lookup (root folder auto-resolution, the project's date format, the integration gate, the project echo) now use `/rest/api/1/client/data`, plus `/rest/api/1/project/externaltracker` for `isExtTrackerConfigured` and `extTrackerType`. The `Fetch QMetry Project Info` response changed shape: it returns the `userInfo`, `clientConfigInfo`, `projectInfo`, `modules` and `tcRunTimer` sections (root folders, `isRQConfigured`, `currentProjectId`, `currentProjectName` and `projectKey` are now under `projectInfo`), the tracker flags, the user's `dateTimeFormatID`, and `dateTimeFormatNew`, now a fixed list of the four supported formats kept in the server. It no longer returns `allstatus` (use `Fetch Execution Statuses`), `customListObjs` (use `Fetch Custom Lists`) or the `projects` list. Fields in `PROJECT_FIELDS_TO_OMIT` are still removed. There is no fallback to Get Info
- [QMetry] **Breaking:** `projectKey` is now required on every tool that works inside a project. A call that leaves it out, or passes a blank value or `default`, is rejected before any request is sent, with a message telling the AI how to find the key; the server no longer falls back to the project selected in the QMetry UI for these tools. Three tools still accept no project: `Fetch QMetry list Projects`, `Fetch QMetry Project Info` and `Fetch API Call Quota`. Tool descriptions now tell the AI to find a key with `Fetch QMetry list Projects` (filter by `name` for a project name, match `projectID` for a numeric ID), to ask the user when no project was named, to use `Fetch QMetry Project Info` without a key only when the user asks for the project selected in QMetry, and, when the user switches projects, to act on an earlier item in the project its result reported. Every project-scoped result now carries a `{"project": {"key", "source"}}` block (plus `id` and `name` when the call looked up project info), with no extra request. All tool examples now pass a `projectKey`

- [QMetry] **Breaking:** removed the `viewId` parameter from `Fetch Test Cases`, `Fetch Test Case Steps With UDF`, `Fetch Requirements`, `Fetch Test Suites`, `Fetch Test Suites for Test Case`, `Fetch Executions by Test Suite`, `Fetch Test Case Runs by Test Suite Run`, `Bulk Update Test Case Execution Status`, `Fetch Defects or Issues` and `Fetch Test Run UDF Values`. The QMetry backend no longer needs it, so these tools no longer fetch project info to resolve `latestViews.*.viewId`, saving one API call per request. A `viewId` passed by an older caller is ignored. `Bulk Update Test Case Execution Status` checks mandatory Test Run UDFs without a view. `folderPath` still defaults to the root folder (`""`), now set inside the client instead of by the auto-resolve step, and is no longer added to requests of tools that have no folder

- [QMetry] **Breaking:** `Fetch Test Cases` now uses `/rest/api/1/testcase/search` instead of `/rest/testcases/list/viewColumns`, with no fallback to the old endpoint, and needs QMetry 8.31.0 or later. `start`, `page`, `scope`, `udfFilter`, `folderPath`, `folderID` and the folder display options are gone: pass `pagination.next` from the previous response as `next` (`limit` is 1 to 500, still 10 by default), and put folders in `filter.folderId` or `filter.folderPath` (subfolders included unless `includeSubFolders` is `false`). `filter` is now an object instead of a JSON string and takes names instead of IDs, for example `{"priority": ["Major"]}`; unknown filter fields are rejected. New filters include custom fields (`customFields`), ISO dates, labels and a version number. Rows return `tcID`, `tcVersionID`, `tcVersion` and `summary` (previously `id`, `versionId`, `associatedVersion` and `name`), and now also the state, type, owner and folder; other standard or custom fields are returned when listed in the new `fields` parameter. No longer available: the total count, the linked issue, requirement and test suite counts, filtering by release, cycle or `updatedBy`, and matching part of a word in the name. Results are oldest first. Hints of the tools that take a test case ID now show the new key filter

- [QMetry] **Breaking:** `Fetch Test Suites` now uses `/rest/api/1/testsuite/search` instead of `/rest/testsuites/list/viewColumns`, with no fallback to the old endpoint, and needs QMetry 8.31.0 or later. `start`, `page`, `sort`, `scope`, `getSubEntities`, `udfFilter` and `folderPath` are gone: pass `pagination.next` from the previous response as `next` (`limit` is 1 to 500, still 10 by default), and put folders in `filter.folderId` or `filter.folderPath` (subfolders included unless `includeSubFolders` is `false`). `filter` is now an object instead of a JSON string and takes names instead of IDs, for example `{"releaseNameList": ["Release 8.12"], "cycleNameList": ["Cycle 8.12.1"]}`; unknown filter fields are rejected instead of ignored. New filters include custom fields (`customFields`), ISO dates, the last execution date, state and `reflectCreated`. Rows return `tsID` (previously `id`) and names for state, owner, platform, release and cycle; other standard or custom fields are returned when listed in the new `fields` parameter. Archived test suites are left out unless `filter.isArchived` is `true`. No longer available: the total count, sorting (results are oldest first), matching part of a word in the name, and filtering by execution time. Known limitations, which the tool tells the model about: QMetry currently returns `totalExecutionTime` as 0, and a release and a cycle filter given together are checked separately, not as a pair. Hints of the tools that take a test suite ID now show the new key filter and `tsID`

- [QMetry] **Breaking:** `Fetch Defects or Issues` now uses `/rest/api/1/issue/search` instead of `/rest/issues/list/viewColumns` (and `/rest/issues/list/viewColumns/v1` for Jira/Azure projects), with no fallback to the old endpoints, and needs QMetry 8.31.0 or later. The tool no longer looks up the project's external tracker first: one request covers QMetry issues and issues synced from Jira/Azure, and filters now work for both. `start`, `page` and `sort` are gone: pass `pagination.next` from the previous response as `next` (`limit` is 1 to 500, still 10 by default). `filter` is now an object instead of a JSON string and takes names instead of IDs, for example `{"issuePriority": ["Major"]}` or `{"associatedReleases": "Release 8.12"}`; unknown filter fields are rejected instead of ignored. New filters include custom fields (`customFields`), the Jira/Azure key (`externalKey`) and ISO dates. Rows return `summary`, `issueType`, `issueState` and `issuePriority` (previously `name` and the `Alias` fields), and the same names for Jira/Azure issues (previously `ext_` fields); other standard or custom fields are returned when listed in the new `fields` parameter. No longer available: the total count, sorting (results are oldest first), matching part of a word in the name, and `trackerURL` and `ext_reporter` of Jira/Azure issues. Known limitation: QMetry currently returns `issueState`, `issuePriority` and `issueType` empty for issues synced from Jira, and the tool tells the model so. Hints of the tools that take an issue ID now show the new key filter

- [QMetry] **Breaking:** `Fetch Requirements` now uses `/rest/api/1/requirement/search` instead of `/rest/requirements/list/viewColumns`, with no fallback to the old endpoint, and needs QMetry 8.31.0 or later. `start`, `page`, `sort`, `scope`, `filterType`, `isJiraFilter`, `udfFilter` and the folder display options are gone: pass `pagination.next` from the previous response as `next` (`limit` is 1 to 500, still 10 by default). `filter` is now an object instead of a JSON string and takes names instead of IDs, for example `{"priority": ["Major"]}` or `{"entityKey": ["MAC-RQ-730"]}`; unknown filter fields are rejected instead of ignored. New filters include custom fields (`customFields`), the Jira/Azure key (`externalKey`), ISO dates, the number of linked test cases (`linkedTcCount`) and an older version's values (`version`). Folders are searched with their subfolders unless `includeSubFolders` is `false`. Rows return `rqID`, `priority`, `requirementState` and `requirementOwner`; other standard or custom fields are returned when listed in the new `fields` parameter. No longer available: the total count, sorting (results are oldest first), filtering by release or cycle, and matching part of a word in the name. Known limitation: QMetry does not return the requirement version ID in this API yet, so the tools that need it now tell the model to read `rqVersionID` from `Fetch Requirement Details` (or from `Fetch Requirements Linked to Test Case` when linking several requirements to a test case). `Fetch Requirement Details` also no longer says that version 1 is the latest version

- [QMetry] **Breaking:** `Fetch Platforms` now uses `/rest/api/1/platform/search` instead of `/rest/admin/platform/list`, with no fallback to the old endpoint. The `start` and `page` parameters are gone: pass `pagination.next` from the previous response as `next` (`limit` is 1 to 500, still 10 by default). `filter` and `sort` are now objects instead of JSON strings, for example `{"name": "chrome"}` and `{"name": "ASC"}`; unknown filter fields are rejected. Rows return `platformId` (previously `platformID`) and `name` unless other columns are requested with the new `fields` parameter. New filters: `platformId`, `createdBy`, `platformAttributes` and `createdDate`. Archived platforms are left out unless `filter.isArchived` is `true`, which returns archived ones only. `Create Test Suite`, `Link Platforms to Test Suite` and the execution tools now tell the model to read `platformId`

- [QMetry] **Breaking:** `Fetch Builds` now uses `/rest/api/1/build/search` instead of `/rest/admin/drop/list`, with no fallback to the old endpoint. The `start` and `page` parameters are gone: pass `pagination.next` from the previous response as `next` (`limit` is 1 to 500, still 10 by default). `filter` is now an object instead of a JSON string, for example `{"name": "Build 1.0"}`; unknown filter fields are rejected. Rows return `buildId` (previously `dropID`, same value) and `name` unless other columns are requested with the new `fields` parameter. New: sorting by `name`, and filters on `cycleCount`, `releaseCount`, `associatedReleaseNames`, `defaultCycleNames`, `defaultReleaseNames` and `defaultReleaseCycles`. Archived builds are left out unless `filter.isArchived` is `true`, which returns archived ones only. `Bulk Update Test Case Execution Status` and `Import Automation Test Results` now tell the model to read `buildId`

- [QMetry] **Breaking:** `Fetch Releases and Cycles` (`qmetry_fetch_releases_and_cycles`) is replaced by two tools, `Fetch Releases` (`qmetry_fetch_releases`) and `Fetch Cycles` (`qmetry_fetch_cycles`). They use `/rest/api/1/release/search` and `/rest/api/1/cycle/search` instead of the deprecated `/rest/admin/scope/tree`, with no fallback to it. Both return pages (`limit` is 1 to 500, 10 by default; pass `pagination.next` as `next`) and take `filter`, `sort` and `fields`; unknown filter fields are rejected. `Fetch Cycles` takes a `releaseId`, a `releaseName`, or neither to search the whole project (up to 500 releases), and each cycle comes with its `releaseId` and `associatedRelease`. `relID` and `cyclID` are now `releaseId` and `cycleId`, with the same values. `allProjects` and `projectID` are gone: call the tool once per `projectKey`. `showArchive` is replaced by `filter.isArchived`, where `true` returns archived ones only; when `Fetch Cycles` finds nothing and archived cycles were not searched, a `_note` says so. The tools that take a release or cycle ID now tell the model to get it from these two tools. `Fetch Releases`, `Fetch Cycles`, `Fetch Builds` and `Fetch Platforms` need QMetry 8.31.0 or later

- [QMetry] **Breaking:** no tool takes the numeric project ID next to `projectKey` any more: `release.projectID` (`Create Release`), `cycle.projectID` (`Create Cycle`) and `projectId` (`Fetch Quality Gate Configuration`, `Execute Quality Gate Report`) are gone. The two values could name different projects, for example after switching projects, and nothing checked it. The server now looks the ID up from `projectKey` (`/rest/api/1/client/data`), once per project, and reuses it for later calls of the same QMetry URL and API key or token (see `CACHE_TTL` and `CACHE_ENABLED`). A call that still sends one of these IDs works, but the ID is ignored: the project is always the one `projectKey` names. `Import Automation Test Results` and the `removeSteps` data of `Update Test Case` are unchanged

- [QMetry] **Breaking:** removed the `Set QMetry Project Info` tool (`qmetry_set_qmetry_project_info`). It only fetched project info and never changed the project other tools use, but its name suggested it did. Use `Fetch QMetry list Projects` to find a project's key, and pass `projectKey` on every project-scoped call

### Changed

- [Swagger] `validate_api` tool description now lists A2A Agent Cards as supported and says that MCP, GraphQL and gRPC definitions are not validated yet, so LLM clients call the tool for A2A.
- [QMetry] The `default` project key is now documented as what it is: the project currently selected in the QMetry UI by the API key's user. It is accepted only by the tools that need no project (see the Breaking entry above), and tool descriptions no longer tell the model to use it
- [QMetry] Project-scoped tools now report the project they ran against as a second content block, `{"project": {"key", "source"}}`, plus `id` and `name` when the call fetched project info (creates, updates, and Fetch Test Suites for Test Case when it auto-resolves `tsFolderID`); reporting the key makes no extra request. Project info is fetched at most once per call instead of up to twice, and its key is used for the rest of the call, so a project switch in the QMetry UI cannot split one call across two projects. Nothing is stored between calls
- [QMetry] `Execute Quality Gate Report`, `Update Issue` and `Fetch Linked Issues of Test Case Run` now tell the AI to get release and cycle IDs from `Fetch Releases` and `Fetch Cycles`. Their inputs and requests are unchanged
- [QMetry] Create and update tools for test cases, test suites and issues, and `Fetch UDF Layout`, no longer tell the model to call `Fetch QMetry Project Info` before every create or update to read the date format. The server already converts date-picker UDF values (including step UDFs) to the project's format; the hints now ask for ISO `YYYY-MM-DD` dates
- [QMetry] `Create Release`, `Update Release`, `Create Cycle` and `Update Cycle` now take `startDate` and `targetDate` as ISO `YYYY-MM-DD` (other common formats are also read) and the server converts them to the API key user's date format (`dateTimeFormatID`) before sending. A date that is not a real calendar day (for example `2026-02-30`) is refused before anything is sent, and so are dates when the user's format cannot be read. A call that sends a date makes one project-context request. `Fetch QMetry Project Info` no longer tells the model to reformat dates itself before every create or update; its hints now say that tools which write dates take ISO dates
- [QMetry] An invalid project key (`CO.INVALID_PROJECT_ID`) now adds up to three "Did you mean" suggestions from the active project list to the error. This covers both ways QMetry reports it: the `CO.INVALID_PROJECT_ID` code, and the 403 "Project not found or you do not have access to it." that the newer `/rest/api/1` endpoints send without a code, which used to tell the user to check their API key instead. When the project key is valid, the same 403 means an ID in the call (such as a `releaseId` in `Fetch Cycles`) does not exist or belongs to another project, and the error says so

- [QMetry] Project context is now taken from each tool call's `projectKey` argument (sent as the `project` header) instead of being stored on the server instance, so QMetry tools behave the same on stateless 2026-07-28 HTTP connections, where every request gets a fresh server. The numeric `scope` and `orgcode` headers derived from project info are no longer sent.

- [QMetry] Internal: the QMetry client now uses the SDK v2 types (`configure(server: SmartBearMcpServer, config)`, tool callbacks typed `(args, ctx: ServerContext) => Promise<CallToolResult>`). No behavior change.

### Fixed

- [QMetry] Create Release and Create Cycle now fill the required numeric `release.projectID` / `cycle.projectID` from the call's `projectKey`. Their descriptions previously promised this auto-resolution but nothing did it, so a call with only `projectKey` sent no project ID. A call whose project ID cannot be found is stopped before anything is sent
- [QMetry] When QMetry answers a project info lookup for a different project than the call's `projectKey`, the call no longer carries on in that other project. It is stopped, or, where the lookup is optional (such as the date format preflight of the create and update tools), it continues in the project that was asked for
- [QMetry] Failed QMetry tool calls are now reported as errors. Previously every exception was caught and returned as an ordinary result, so clients never saw `isError`, usage analytics counted failures as successes, and genuine bugs never reached BugSnag. QMetry API errors and invalid-input errors are now `ToolError`s, returned to the model as `isError: true` results (and not reported to BugSnag); unexpected exceptions are reported. The Create Test Case and Create Test Suite mandatory-field checks and the mandatory Test Run UDF check in Bulk Update Test Case Execution Status also return `isError: true`. Tool result content blocks no longer carry a non-standard `success` property.
- [QMetry] A successful (2xx) QMetry response that is not JSON, such as an SSO sign-in page, a corporate proxy notice, a maintenance page, or a base URL pointing at a web app, now returns an `isError` result explaining the likely causes and quoting the start of the page, instead of a raw `Unexpected token '<'` JSON parse error that was treated as a server bug and reported to BugSnag. A 2xx response with an empty body (e.g. 204 No Content) is now treated as success (`{ "success": true }`) instead of failing with `Unexpected end of JSON input`. Applies to all QMetry tools, including Import Automation Test Results.
- [QMetry] Create Test Case, Create/Update Requirement, Link Requirements to Testcase, Link Test Case to Issues, Create/Update Test Suite, Link Test Cases to Test Suite, Requirements Linked Test Cases to Test Suite, Update Issue and Import Automation Test Results now accept a `projectKey` argument. Previously their schemas had none, so any `projectKey` was dropped and they used the project last set with `Set QMetry Project Info`, which on 2026-07-28 HTTP is always `default`.
- [QMetry] Test Run UDF values are no longer returned empty when QMetry sends a run's `udfjson` as an object instead of JSON text. This affected `Fetch Test Case Runs by Test Suite Run`, `Fetch Test Case Executions` and `Fetch Test Run UDF Values`. `Bulk Update Test Case Execution Status` had the same problem and stopped the update for mandatory Test Run UDFs that were already filled in. All UDF readers, including `Fetch Issue Executions`, now share one parser that accepts both forms

## [0.45.0] - 2026-11-24

### Changed

- [BugSnag] Improved tool descriptions for errors, events, projects, releases and performance so LLM clients use them correctly. Each parameter now says what it is, where to get its value and what its default does. The shared schemas in `input-schemas.ts` carry most of this wording, including project IDs vs. names/slugs, `direction`, `sort`, `releaseStage`, `spanGroupId`, and the filter defaults and the `eq`, `ne` and `empty` filter types.
- [BugSnag] Tool hints now point to the next tool to call (for example error ID to Get Error or Get Events, span trace ID to Get Trace) and explain how to widen the default filters when results are empty. Added hints for Get Event and Get Event Details From Dashboard URL (dashboard URLs), pagination and payload size for List Error Events, and the `span.since=7d` default and trace time-window requirements for the performance tools.
- [BugSnag] `update_error` now says it changes workflow state (snooze, fix, discard and similar) for the whole team and should be confirmed with the user first, and documents each operation.
- [BugSnag] Get Error and Get Events on an Error no longer apply `event.since=30d` and `error.status=open` by default, because the caller has already picked a specific error. They now return all events unless filters are passed. List Project Errors and other list tools keep those defaults.
- [Zephyr] `get-test-cases` tool accepts optional `nameOrKey` parameter to filter results by the Test Case names or keys. This parameter requires `projectKey` parameter to also be provided.
- [Zephyr] Update Zephyr Schemas.

### Fixed

- [Common] The HTTP transport now rejects a request whose `Authorization` bearer JWT has expired with `401` and an RFC 6750 challenge (`WWW-Authenticate: Bearer error="invalid_token"`, with `resource_metadata` pointing to the Protected Resource Metadata endpoint). Previously the expired token only failed inside the tool call and reached the client as a tool error in an HTTP `200`, so OAuth clients never used their refresh token. The check covers `/mcp` for both the 2025-11-25 and 2026-07-28 protocol revisions, the legacy `GET /sse` and `POST /message`, and runs before session lookup, so the client refreshes its token before starting a new session. Opaque tokens and tokens sent in product-specific headers are not checked. [PLAT-17333](https://smartbear.atlassian.net/browse/PLAT-17333)
- [BugSnag] List Project Errors now documents its default `event.since=30d` and `error.status=open` filters, so fixed, ignored, snoozed or older errors no longer look like they don't exist.
- [BugSnag] The pagination fields described for List Project Errors now match what the tool returns (`data_count`, `total_count`), and the Get Build hint no longer refers to a non-existent "List builds" tool.
- [BugSnag] `Get Release` no longer fails with `Expected response to be an array`. The builds in a release are now listed from `/release_groups/{id}/releases` instead of the release group endpoint, which returns a single object.[PLAT-17136](https://smartbear.atlassian.net/browse/PLAT-17136)
- [Common] HTTP transport: sessions abandoned by clients (no `DELETE`, SSE stream never closed) were never freed, so memory grew until the process ran out of heap. Sessions idle for longer than `SESSION_IDLE_TIMEOUT_MS` (default 4 hours, `0` disables) are now closed; sessions with an open stream or a request in flight are never reaped. A client returning with a reaped session id receives 404 and must re-initialize. stdio mode is unaffected. Per-server caches no longer run node-cache's sweep timer, which kept each cache reachable after its server was gone.

## [0.44.0] - 2026-11-13

### Added

- [Common] The server now sends a short instructions text when an assistant connects(stdio and HTTP). It says that only tools for configured products are registered and points to `smartbear_list_integrations`.
- [Common] Added the `smartbear_list_integrations` tool. It is always available, takes no input and needs no credentials. It lists every product with a short description and whether it is configured. For configured products it shows the tool count and which toolsets are enabled. For products that are not configured it shows the environment variable and HTTP header each setting needs. Only products allowed by `MCP_CLIENTS` are listed, and BearQ, Reflect and QMetry always show as configured because they accept per-request OAuth tokens.
- [PactFlow] Added a `Drift MCP Tests` GitHub Actions workflow (`.github/workflows/drift.yml`) that runs `npm run test:drift` in CI, and `scripts/ci/drift-publish-provider-contract`, which publishes the MCP definition and the Drift results to PactFlow as a provider contract.
- [PactFlow] Added Drift test cases for the PactFlow MCP tools (hand-written cases in `src/pactflow/drift/pactflow.testcases.yaml` and generated calls in `pactflow.tools.testcases.yaml`) and `npm run test:drift` (`scripts/drift-verify.mjs`), which runs them against the mock PactFlow API using the Drift CLI and its MCP plugin. Results are written to `drift-results/`, which is gitignored.
- [PactFlow] Added a mock PactFlow API (`src/pactflow/drift/mock-pactflow.mjs`) that serves learned fixtures for every PactFlow tool, and `npm run drift:generate` (`scripts/drift-generate-definition.mjs`), which regenerates the MCP definition and the generated tool-call fixtures from the tools the built server advertises.
- [PactFlow] Added Drift MCP plugin tests for the PactFlow integration in `src/pactflow/drift/`, run with `npm run test:drift` (needs the Drift CLI and its MCP plugin). They verify the PactFlow tools and prompt the server advertises against a generated MCP definition (`src/pactflow/drift/pactflow.mcp.yaml`, regenerate with `npm run drift:generate`) and invoke every PactFlow tool against a mock PactFlow API, validating each result against its output schema, with hand-written cases for results, tool errors and invalid arguments. A `Drift MCP Tests` workflow runs them in CI and publishes the definition and results to PactFlow as a provider contract.

### Fixed

- [BugSnag] `Pentest - MCP Session ID Acts as a Bearer Token Due to Cached-Credential Fallback` Now The session id no longer grants any authority on the Bugsnag path.
- [Common] Pentest: an MCP session id alone no longer acts as the session owner's credential on the HTTP transport. Every `POST`, `GET` (event stream) and `DELETE` on `/mcp`, and every legacy `POST /message`, must now carry a credential for the identity that opened the session.
- [Zephyr] Default weblink description if not provided is set to url value.

### Changed

- [Common] With the stdio transport and no product configured, the server no longer registers every product's tools. Only `smartbear_list_integrations` is available, and it tells the assistant what each product needs. Set the credentials for at least one product to get its tools.
- [Common] HTTP sessions are now bound to the exact credential that opened them, for every product. A refreshed OAuth access token no longer matches its existing session, so the client starts a new session with the new token. Clients that follow the MCP Streamable HTTP spec do this automatically, without the user logging in again. Session-scoped state, such as an open Reflect recording, does not carry over to the new session.

## [0.43.0] - 2026-11-02

### Added

- [Swagger] Added one-click install buttons for VS Code (GitHub Copilot), Cursor, and Claude Desktop to the Swagger Remote MCP Server setup docs. Reorganized the Kiro section to use the same button-first layout for consistency.
- [Common] Added a Claude plugin bundle in `plugin/` for submission to Anthropic's Claude directory, replacing the deprecated MCPB desktop extension listing. It runs the server with `npx` pinned to the released version and asks for each product's settings through plugin user configuration, with tokens stored as sensitive values. `scripts/bump.js` now updates the plugin's version and pin on each release.
- [Swagger] Portal product tools (`swagger_create_portal_product`, `swagger_update_portal_product`): added a `visibility` parameter (`visible`, `hidden` or `conditional`). `conditional` shows the product on the portal landing page only to users who have access to it, and is not allowed for public products. Product output now includes `visibility`.
- [QMetry] Execute Quality Gate Report tool: added an optional `extKeys` parameter (array of external issue keys, e.g. Jira keys like `PROJ-123`) to scope the gate report to specific external requirements.
- [QMetry] Project info now includes `isApprovalWorkflowEnabled`.
- [PactFlow] All PactFlow tools now declare an `outputSchema` and return `structuredContent`. Schemas follow the PactFlow OpenAPI description but are lenient (every property optional, extra fields allowed) so OSS Pact Broker responses validate. Tools whose API returns no body (deletes, setting a user's roles) return `{ "success": true }`. Paginated tools also report `pagination`.
- [BearQ] Added tools to run, list, and monitor BearQ workflows.
- [PactFlow] Added `contract-testing_list_deployed_or_released_versions` (all versions of a pacticipant that have ever been deployed or released) and `contract-testing_list_environment_versions` (versions of a pacticipant associated with an environment). Both support `pageNumber`/`pageSize` and are available on PactFlow only.
- [Common] `/health` now returns `version` (read from the root `package.json`, not `process.env.npm_package_version`, since the Docker entrypoint runs `node dist/index.js` directly) and `region` (currently hardcoded to `null` - No regional Zephyr deployment exists yet). `/ready` is unchanged.
- [PactFlow] Expanded the consumer Pact tests against the PactFlow API (`pactflow-application-saas`) to cover every operation the client calls: added interactions for the previously untested operations (admin roles, branches, version listing and update, integrations, invite users, team user patch, create secret, update webhook, provider contract publish, provider-level BDCT results), the documented error statuses (400, 404, 409, 410, 422), and all required response fields. Pact coverage against the consumer-filtered PactFlow OAS is now 100% for paths, status codes, and required request/response fields, and the pact passes bi-directional contract testing on PactFlow.
- [QMetry] Added `qmetry_fetch_api_call_quota` tool to fetch the hourly and daily Open API call limits, calls consumed, calls remaining and reset times. Calls to this tool do not count toward the quota.
- [QMetry] Bulk Update Test Case Execution Status tool now enforces mandatory Test Run UDFs for `TCR` updates: if any target run is missing a mandatory value, nothing is updated and the tool returns `MANDATORY_TEST_RUN_UDF_MISSING` with the missing fields per run. A new optional `udfValuesByRun` parameter supplies Test Run UDF values per run, which are written before the status update. `viewId` is auto-resolved from project info.

### Changed

- [QMetry] Test suite execution tools now report linked defects as two separate counts: `linkedDfCount` (defects linked to the test execution) and `linkedStepDfCount` (defects linked to its test step executions).
- [QMetry] Condensed the Update Test Case tool hints to reduce context size.

### Fixed

- [PactFlow] Consumer pact tests for `contract-testing_list_deployed_or_released_versions` and `contract-testing_list_environment_versions` now use a provider state that exists on the PactFlow provider (`pacticipant ServiceA version 1.0.0 is deployed to environment 00000000-0000-0000-0000-000000000002`). The previous states were unknown to the provider, which made the CDCT verification fail with an empty list and a 404.
- [QMetry] API error handling now reads the response body once. Previously a non-JSON error body made the fallback `text()` call throw "Body is unusable", hiding the real error.
- [PactFlow] `contract-testing_list_integrations` and `contract-testing_get_integrations_by_team` now send `Accept: application/hal+json`. Without it PactFlow negotiated `text/vnd.graphviz` for `/integrations` and the response could not be parsed as JSON.
- [PactFlow] `contract-testing_admin_patch_team_users` now sends `Content-Type: application/json-patch+json`, which is the only content type PactFlow accepts for `PATCH /admin/teams/{teamId}/users` (it previously returned 415).
- [Swagger] Fixed `swagger_validate_api` output schema rejecting findings with `information`, `hint` or `unknown` severity and documented `column` as 1-based, matching the `/specs/validate` contract.
- [QMetry] Update Test Case tool now sends the owner as `testcaseOwner`, the field name the QMetry API expects (was `owner`).
- [QMetry] Update Issue tool now accepts `affectedCycles` as an array of cycle IDs (was a single number).


### Removed

- [Swagger] Removed the `hidden` parameter from `swagger_create_portal_product` and `swagger_update_portal_product`, use `visibility` instead. A leftover `hidden` is silently ignored, so when creating a product the portal default applies, which is hidden for most organizations. Send `visibility: "visible"` to make it visible.

## [0.42.0] - 2026-10-07

### Added

- [Common] Usage analytics for the remote (HTTP) server, reported to the shared SmartBear Amplitude project when `MCP_SERVER_AMPLITUDE_API_KEY` is set: `Server Initialized`, `Session Started`, `Session Ended`, `Tool Called` and `Tools Listed` events, each carrying `app_name`, `organization`, `analytics_id` (`sha256(email.toLowerCase())` when the product's OAuth token carries an `email` claim, matching SmartBear ID; otherwise `sha256("<integration>:<user id>")` from the claim the product declares), `source` (`MCP`) and `user_agent`. `Tool Called` and `Tools Listed` also carry `mcp_client_name`, `mcp_client_version` and `protocol_version`, so client adoption and protocol migration are measurable for 2026-07-28 clients, which have no `initialize` handshake or session and therefore produce no lifecycle events. Tool arguments, results, credentials and raw email are never sent. Identity claim locations and `app_name` are declared per product via the new optional `Client.analytics` field; BugSnag ships the reference declaration, other integrations report anonymous events until theirs is added. Products that receive their credential in a product-specific header rather than `Authorization` can name it with `analytics.tokenHeader`, which is tried ahead of `Authorization` while that remains the fallback, the first candidate decoding as a JWT winning; no integration declares one yet. Events are flushed on session end and on SIGTERM; a missing key or an Amplitude outage never affects tool calls. Stdio (local) usage is not tracked.

### Fixed


- [Common] Reduced stdio startup time so the `initialize` response is not delayed by module loading,which could exceed client timeouts on some environment's. `swagger-client` is now loaded only when a Contract Testing tool resolves an OpenAPI document, and products excluded by `MCP_CLIENTS` or `MCP_TOOLSETS` are no longer imported at startup.


### Changed

- [Swagger] `create_api_from_prompt` and `create_or_update_api` tools: added an optional `version` parameter to save the API definition under a specific version, instead of relying solely on the definition's `info.version` field (or the fixed `1.0.0` default on create). Accepts `null` as well as omission, since some MCP clients send `null` for an unset optional field.

## [0.41.3] - 2026-09-30

### Added

- [Swagger] Added `swagger_validate_api` tool to validate OpenAPI and AsyncAPI definitions (raw content or an existing registry API). [#723](https://github.com/SmartBear/smartbear-mcp/pull/723)
- [QTM4J] Added optional `folderId` support to `create_test_case` and `create_test_cycle`. If omitted, the asset is created in the `MCP Generated` folder. [#721](https://github.com/SmartBear/smartbear-mcp/pull/721)

### Fixed

- [QTM4J] Fixed `search_test_cases` folder filtering to use `folderId` instead of `folders`, matching the backend API contract. [#721](https://github.com/SmartBear/smartbear-mcp/pull/721)

## [0.41.0] - 2026-09-16

### Added

- [Swagger] Added Kiro (AWS) setup instructions and one-click install badge for the Swagger Remote MCP Server.

### Changed

- [Common] Rewrote the transport bootstrap to serve both the 2025-11-25 and 2026-07-28 (RC) MCP protocol revisions from a single deployment, on stdio (`serveStdio`, `legacy: "serve"`) and HTTP (per-request routing between the existing sessionful wiring and a new stateless `createMcpHandler` leg). Existing 2025-11-25 clients are unaffected. [#687](https://github.com/SmartBear/smartbear-mcp/pull/687)
- [Common] Modern-era (2026-07-28) requests now carry client identity: the protocol version, client info and capabilities are extracted from each request's `_meta` envelope into the request context, so error reports are attributed for clients that no longer send an `initialize` handshake, and downstream `User-Agent` attribution follows on stdio. On the HTTP transport the downstream `User-Agent` is still fixed at configuration time and does not yet reflect the per-request client (pre-existing behavior, tracked separately). Legacy per-connection capture is unchanged. [#691](https://github.com/SmartBear/smartbear-mcp/pull/691)
- [Common] Protocol-compliance fixes for the modern (2026-07-28) era: cacheable list/read results (`tools/list`, `prompts/list`, `resources/list`, `resources/templates/list`, `resources/read`) now carry cache hints (`ttlMs` from `CACHE_TTL`, `cacheScope: private`); `tools/list` output is deterministically ordered (alphabetical by name, both eras); the modern era no longer advertises the deprecated `logging` capability (SEP-2577), while `tools.listChanged` remains advertised on both eras (the SDK's serving entries implement `subscriptions/listen` natively for modern clients); `Mcp-Method` and `Mcp-Name` are allowed through CORS. SEP-2243 param-driven request headers (`Mcp-Param-<Name>`, declared via `x-mcp-header` schema annotations) are validated against tool arguments natively by the SDK; no tool currently declares one, so no additional CORS entries are needed for them. Legacy (2025-11-25) capability declarations and cache-result envelopes are unchanged; resource-not-found errors are now reported as -32602 (Invalid Params) in both eras per the 2026-07-28 spec, and clients should accept both -32602 and the former -32002. [#708](https://github.com/SmartBear/smartbear-mcp/pull/708)
- [Common] Elicitation on the modern (2026-07-28) era now uses the multi round-trip pattern ([SEP-2322](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/2322)): tools that need user input return an `input_required` result carrying an embedded `elicitation/create` request, and the client's retry supplies the answers via `inputResponses`. Answers from earlier rounds are correlated through a server-minted `requestState`. Modern clients that do not declare the `elicitation` capability, and all legacy (2025-11-25) clients, keep the existing instruction-based fallback. [#705](https://github.com/SmartBear/smartbear-mcp/pull/705)
- [Zephyr] Change outputSchema for issue link test cases, cycles and executions to be objects instead of arrays. [#706](https://github.com/SmartBear/smartbear-mcp/pull/706)

### Fixed

- [Swagger] Updated and fixed Functional Testing tool descriptions for clarity and LLM usability: added explicit async/polling guidance to `run_test` and `run_suite`, enumerated status values with descriptions for `get_test_status` and `get_suite_status`, added `limit`/`offset` pagination hints and total run count to `get_test_history`, standardized status terminology to `canceled` across all tool descriptions, and restructured the public doc into `Tests` and `Suites` sections with bold field labels and cross-tool references.

- [Common] Security: `WWW-Authenticate` OAuth discovery URLs are no longer derived from the client-supplied `Host` header over a hardcoded `http://`. The header is now built via `getBaseUrl()`, honouring the `BASE_URL` env var and deriving the scheme from `X-Forwarded-Proto`. `X-Forwarded-Host` is now only trusted when the new `TRUST_PROXY` env var is enabled, since it can be forged by clients on deployments without a proxy stripping it. Both variables are documented in the README.
- [Common] The `Smartbear-Toolsets` header (used to load only specific tool groups, e.g. `qtm4j:testcases`) was missing from the allowed CORS headers, so browsers were blocking it before it reached the server. It's now added to the allow-list and works as expected.

## [0.40.0] - 2026-09-02

### Added

- [QMetry] Added `Create Requirement` and `Update Requirement` tools for creating and modifying requirements, with automatic root-folder resolution, sync-gate protection, and UDF support (including DATETIMEPICKER normalization). [#699](https://github.com/SmartBear/smartbear-mcp/pull/699)
- [QMetry] Added `Link Test Case to Issues` tool for associating defects/issues with a test case. [#699](https://github.com/SmartBear/smartbear-mcp/pull/699)
- [QMetry] `Create Test Case` now auto-generates 2–5 steps from context when the user does not provide them, and automatically applies `stepDefaultValues` from the UDF layout to every step's UDF fields. [#699](https://github.com/SmartBear/smartbear-mcp/pull/699)
- [Swagger] Extended the `create_test` Functional Testing tool with a step-level `baseUrl`/`apiName` and a definition-level `parameters` array. Every step must now set `baseUrl` to its server/common URL; it is extracted into a generated `baseURL<ApiName>` parameter (falling back to `baseURL<Host>` when `apiName` is not set) and templated into the step's `url`. OAS-style `{pathParam}` placeholders in every step's `url` are always converted to `${var(pathParam)}` references with matching generated parameters, and a `{pathParam}` shared by more than one step must be defined in `parameters` so its value stays in sync across steps. `parameters` only accepts these path/base-URL parameters, not request body parameters.
- [Zephyr] Added `Get Folders` tool to retrieve Folders available within a Zephyr account, with optional filtering by project key and folder type.

### Changed

- [Swagger] `create_api_from_prompt` tool: now create-only - fails with a conflict error instead of overwriting when the generated API version already exists. Marked as non-destructive.
- [QMetry] Security: Removed `Qmetry-Token` and `apikey` header fallbacks from `getToken()` to prevent OAuth bypass on HTTP transport. [#697](https://github.com/SmartBear/smartbear-mcp/pull/697)
- [QMetry] Security: Added input validation (`.max(255)`, `.regex()`, `..` guard) on `fileName` in `ExportHtmlReportArgsSchema`. [#697](https://github.com/SmartBear/smartbear-mcp/pull/697)
- [QMetry] Trimmed noisy fields from test suite list, issue list, and project info API responses to reduce token usage. [#699](https://github.com/SmartBear/smartbear-mcp/pull/699)

### Fixed

- [Swagger] `create_or_update_api` tool: no longer forces private visibility when updating an existing API. Visibility is now set to private only on creation; updates preserve the API's current visibility.

## [0.39.0] - 2026-08-31

### Changed

- [PactFlow] Refactored the internal PactFlow client from a monolithic 2,400-line class into six domain API classes (`PacticipantApi`, `EnvironmentApi`, `ContractApi`, `WebhookApi`, `AdminApi`, `AIApi`) backed by a shared `HttpClient`. This is an internal implementation change; all tool behaviour and the external `PactflowClient` interface are unchanged. [#686](https://github.com/SmartBear/smartbear-mcp/pull/686)
- [Swagger] Functional Testing improvements: clarified the `create_suite` `name` parameter to require a human-readable suite name; renamed the `suiteId` parameter to `slug` on `run_suite`, `get_suite_status`, `list_suite_executions`, and `cancel_suite_execution` and their responses; and dropped the redundant numeric `id` from `Suite` objects returned by `create_suite` and `list_suites`.
- [Swagger] Updated the `list_tests` tool to return test definition `url` for each found test. Updated the `list_suites` tool to return the Suite definition `url` for each found Suite.

## [0.38.0] - 2026-08-27

- [Bugsnag] Use a single process-wide `CacheService` and namespace every cache key with a SHA-256 hash of the authenticated caller's token. [#679](https://github.com/SmartBear/smartbear-mcp/pull/679)
- [Bugsnag] Prefer the request auth header when resolving the cache namespace via `getAuthToken()` so per-request auth is honored.
- [Bugsnag] Ensure unauthenticated callers bypass the shared cache to avoid exposing cached data.
- [Bugsnag] Updated cache usage in `getOrganization()`, `getProjects()`, `getCurrentProject()`, `getProjectEventFields()`, and `getProjectTraceFields()`.

### Changed

- [Swagger] Updated `update_portal_product` to returns a `url` field in the response, providing the portal URL for the updated product. [#684](https://github.com/SmartBear/smartbear-mcp/pull/684)

- [Common] Removed support for the MCP `sampling` capability, which was deprecated in the 2026-07-28 MCP specification revision ([SEP-2577](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/2577)). The server no longer negotiates the `sampling` client capability or sends `sampling/createMessage` requests. [#685](https://github.com/SmartBear/smartbear-mcp/pull/685)
- [PactFlow] The `generate`/`review` tools' OpenAPI matcher recommendation flow no longer relies on MCP sampling: when an OpenAPI document is provided without a `matcher`, the tool now always returns a prompt for the host AI to execute directly and resubmit with a single recommended matcher, rather than a list of up to 5 recommendations to choose from via elicitation. [#685](https://github.com/SmartBear/smartbear-mcp/pull/685)

## [0.37.0] - 2026-08-20

- [QMetry]: Added Test Case, Test Suite, Issue module, Create/Update UDF capability Added. [#666](https://github.com/SmartBear/smartbear-mcp/pull/666)

### Added

- [Swagger] Added `patch_api` Registry tool that applies targeted search/replace edits to a YAML API definition and saves the result as a new version or in place. Edits are atomic - nothing is saved unless every edit applies - and failed edits are reported with `no_match`/`ambiguous` details so the caller can correct them.
- [Swagger] Extended the `create_test` Functional Testing tool's steps with assertion support via a step-level `assertions` object: `statusCodes` for HTTP status code ranges, and `body`/`bodyType`/`bodyRules` for asserting on response body fields.

### Changed

- [Swagger] `get_api_definition` tool: added a `format` parameter - `json` (default) may convert YAML to JSON, `text` returns the definition as YAML, which is the required source for `patch_api` edits.
- [Swagger] Improved error handling on Swagger Functional Testing, providing more information when requests to the upstream API fail

## [0.36.0] - 2026-08-18

### Added

- [PactFlow] `publish_provider_contract` tool: added support for AsyncAPI provider contracts (`specification: "asyncapi"`), alongside the existing OpenAPI (`"oas"`) support.

### Changed

- [Zephyr] Update Zephyr Schemas [#664](https://github.com/SmartBear/smartbear-mcp/pull/664)
- [Common] Migrated the MCP server implementation from `@modelcontextprotocol/sdk` v1 to the `@modelcontextprotocol/{server,node,server-legacy}` v2 packages. This is an internal implementation change; tool, prompt, and resource behavior is unchanged. As part of this, `[Zephyr]` tools that combine a params and body schema (e.g. `create_test_case_issue_link`, `update_test_case`) now advertise a flat JSON Schema instead of `allOf`, for compatibility with MCP clients that don't support `allOf`. [#654](https://github.com/SmartBear/smartbear-mcp/pull/654)
- [Common] Corrected the Node.js version requirement in the README to 22+.

### Fixed

- [Swagger] Fixed `swagger_get_document` and `swagger_update_document` tools returning `MCP error -32602` schema mismatch when the API response contained additional properties not defined in the output schema.

### Fixed

- [Swagger] Corrected tool annotation hints for the Functional Testing tools so they no longer fall back to registration defaults: `run_test` and `run_suite` are now declared open-world (`openWorldHint: true`), `cancel_suite_execution` is declared destructive (`destructiveHint: true`), and all tools use the shared `READ_ONLY`/`WRITE`/`WRITE_DESTRUCTIVE` presets to set `readOnlyHint`/`destructiveHint`/`openWorldHint` explicitly.

## [0.35.0] - 2026-08-11

### Added

- [QMetry] Added OAuth authentication support and 3 new Release Readiness tools (`fetch_quality_gate_configuration`, `execute_quality_gate_report`, `export_html_report`). [#637](https://github.com/SmartBear/smartbear-mcp/pull/637)

## [0.34.0] - 2026-08-06

### Changed

- [Swagger] `standardize_api` tool: returns a `url` only when the server confirms the fix was saved (`savedVersion`).
- [Swagger] `resolve_organization_portal` tool: the generated subdomain now follows the Portal UI convention - slugified organization name plus a random 3-character suffix (e.g. `acmecorp-k7p`), appended even without a collision.
- [Swagger] `create_portal` tool: the `subdomain` parameter description now recommends the same convention, while the client still picks the value.
- [PactFlow] Added `pageNumber`/`pageSize` pagination (default page size 5) across list and Bi-Directional Contract Testing tools, with tool-layer caching for PactFlow endpoints that don't paginate natively. [#623](https://github.com/SmartBear/smartbear-mcp/pull/623)
- [QTM4J] Added API quota information to the QTM4J integration documentation. [#638](https://github.com/SmartBear/smartbear-mcp/pull/638)

### Added

- [Swagger] Added `create_suite` Functional Testing tool that creates a new test Suite from one or more ordered blocks of tests, with optional parallel execution, retry attempts, and tunnel agent override.

### Fixed

- [Swagger] Fixed Swagger Functional Testing Integration documentation to include all available tools and their descriptions, as well as adjusts wrong tool sections.
- [Swagger] Corrected `openWorldHint` tool annotations: portal, product, table-of-contents, document, and registry write tools are now declared as closed-world (`openWorldHint: false`); only the AI-backed `create_api_from_prompt` and `standardize_api` tools remain open-world.

## [0.33.0] - 2026-07-28

### Added

- [Swagger] Added `create_test` Functional Testing tool that creates a new API test with set of steps.
- [Zephyr] Added `Get Test Plans` tool that retrieves Test Plans using the cursor-paginated NextGen endpoint.

### Changed

- [Zephyr] Refactor to keep REST API schemas unmodified and ensure correct payload for update operations [#609](https://github.com/SmartBear/smartbear-mcp/pull/609)

### Security

- Fixed session isolation vulnerability (Base Path Injection / SSRF): `ClientRegistry.configure()` now calls `cloneClient()` to produce a fresh client instance per session, preventing per-session state (base-path URLs, auth tokens) stored on one session's client from leaking into concurrent sessions.
- Fixed credential leakage vulnerability: because each session receives its own client clone, an unauthenticated session no longer inherits a previously authenticated session's `SwaggerClient` API instance or API key. An unauthenticated session has no Swagger tools available.
- [Swagger] Changed `portal_base_path`, `registry_base_path`, `ui_base_path`, and `functional_testing_base_path` config fields from `z.string()` to `z.url()`, enabling allowlist enforcement via `MCP_ALLOWED_ENDPOINTS` and rejecting non-URL values at parse time.

## [0.32.0] - 2026-07-23

### Added

- [QTM4J] Added test execution tools to start executions, update test case and step executions. [#604](https://github.com/SmartBear/smartbear-mcp/pull/604)
- [QTM4J] Added API request tracking. [#604](https://github.com/SmartBear/smartbear-mcp/pull/604)

### Fixed

- [QTM4J] Fixed `search_test_cases` response validation errors when test case fields are missing. [#604](https://github.com/SmartBear/smartbear-mcp/pull/604)

## [0.31.0] - 2026-07-16

### Changed

- [BearQ] Remove draft-test refinement tools and add `bearq_delete_test_cases` [#593](https://github.com/SmartBear/smartbear-mcp/pull/593)

### Fixed

- [Swagger] Adjusted some of the Swagger Functional Testing tools responses to return `url` of test or test Suite execution.

## [0.30.0] - 2026-07-16

### Added

- [Swagger] Added output schemas to Swagger Portal and Registry tools, enabling structured, validated responses for all portal, product, section, document, table-of-contents, and registry operations.
- [Swagger] Introduced tool constants (`READ_ONLY`, `WRITE`, `WRITE_DESTRUCTIVE`) to annotate each Swagger tool with semantic flags (`readOnly`, `openWorld`, `destructive`) for better client-side tool classification.
- [Swagger] Added `get_test_history` Functional Testing tool that retrieves the execution history for a given test, returning past runs with pass/fail status, run time, creation timestamp, and per-step failure details for failed runs.

### Changed

- [Pactflow] Replaced the static `USER_AGENT` constant with a dynamic `getUserAgent()` call in `PactflowClient.requestHeaders`, ensuring the outbound `User-Agent` header always includes the identified MCP client name and version. Removed the `SOURCE_APPLICATION` header.

- [Reflect] Add create_test and create_segment tools to enable agents to port tests from open source frameworks (Selenium, Cypress, Playwright) and other SmartBear products (TestComplete, BearQ) to Reflect.

- [Swagger] Refactor error handling for Functional Testing tools

### Fixed

- [Pactflow] Corrected MCP tool hint annotations for all 102 PactFlow tools. Previously, `readOnlyHint` defaulted to `true` for every tool because no tool explicitly set `readOnly`, causing write/delete operations to be misreported as read-only. All tools now declare all four hints explicitly: `readOnly` (58 read-only, 44 write), `destructive` (true for DELETE ops, `resetAdminRoles`, and `regenerateToken`), `idempotent` (false for creates, records, patch, execute, and invite operations), and `openWorld` (true for `executeWebhook`, `executeWebhooks`, and `inviteUsers` which trigger external HTTP requests or send emails).
- [Swagger] Added a conditional required-field rule to the `create_table_of_contents` tool's `content` schema so `url` is structurally required only when `content.type` is `apiUrl`, instead of relying solely on prose descriptions. Addresses an "Unclear Arguments" flag from ChatGPT app review while keeping `content` as a flat object for manual tool testing.
- [Swagger] Fixed a client-side "data should NOT have additional properties" validation error shown for tools like `get_portal_product` that return extra fields (e.g. `role`, `createdAt`, `updatedAt`) not modeled in their output schema. The MCP server now advertises the intended `additionalProperties: true` for these loosely-typed output schemas instead of losing that setting during tool registration. [#553](https://github.com/SmartBear/smartbear-mcp/pull/553)

### Security

- [Swagger] Prevented organization admin email addresses from being exposed through the `list_organizations` tool. Introduced `OrganizationListItem` type that omits the `email` field, filtered organization list data at the MCP boundary, and updated the output schema and documentation accordingly.

## [0.29.0] - 2026-07-13

### Changed

- [Common] Co-located all unit test files with their source files (`path/to/file.ts` → `path/to/file.test.ts`), removing the top-level `src/tests/unit/` directory. Updated `vitest.config.ts` include/exclude globs and coverage excludes accordingly.

### Security

- [Common] Upgraded `libcrypto3` and `libssl3` Alpine packages from `3.5.6-r0` to `3.5.7-r0` in the Docker release image to address CVE-2026-34182 (CRITICAL), CVE-2026-45447 (HIGH), CVE-2026-7383 (HIGH), and CVE-2026-45445 (HIGH) [#572](https://github.com/SmartBear/smartbear-mcp/pull/572)

- [Common] Capture MCP client identity (`clientInfo.name`/`version`) from the `initialize` handshake and store it in the session context. The normalized client name and version are forwarded on the outbound User-Agent for all downstream API requests and attached to BugSnag event metadata, enabling usage attribution by originating MCP client (Claude, Cursor, Copilot Studio, etc.) without client-side changes [#532](https://github.com/SmartBear/smartbear-mcp/pull/532)
- [Zephyr] Update Zephyr Schemas - Change ComponentID min in Create Test Case to 1 [#574](https://github.com/SmartBear/smartbear-mcp/pull/574)

### Fixed

- [Pactflow] Fixed CDCT failures: removed `deployable` from the `can-i-deploy` summary matcher (the API legitimately returns `null` when no verification result exists between integrated services, not a boolean) and removed the `PUT /webhooks/{id}` consumer interaction which fails provider-side UUID validation due to the 16-character minimum enforced by the webhook contract. [#578](https://github.com/SmartBear/smartbear-mcp/pull/578)

- [Pactflow] Fixed consumer pact tests for AI generate and review endpoints: updated both interactions to expect `202 Accepted` with a `StatusResponse` body (`status`, `session_id`, `submitted_at`, `status_url`, `result_url`) instead of a synchronous `200` response, matching the async job pattern the `pactflow-ai-api` provider now uses.

### Added

- [Pactflow] Added Pact V4 consumer contract tests covering PactflowClient HTTP interactions, with a dedicated CI pipeline that publishes pacts to PactFlow and gates on CDCT verification. Tests cover can-i-deploy, matrix, pacticipants, environments, deployments, webhooks, secrets, labels, admin users/teams/roles, system accounts, API tokens, BDCT endpoints, and more. Fixed `setTeamUsers` request body key (`uuids` → `users`) to match the provider API contract.

- [Swagger] Extended Swagger Functional Testing integration with `run_suite`, and `get_suite_status` tools for executing available suites and querying their execution.

- [Swagger] Added `list_suite_executions` tool for reviewing the execution history and timings of a test suite in your Swagger Functional Testing workspace. Requires `SWAGGER_FUNCTIONAL_TESTING_API_TOKEN` env var.

- [Swagger] Added `cancel_suite_execution` tool for stopping an ongoing test suite execution in your Swagger Functional Testing workspace. Requires `suiteId` and `executionId`. Requires `SWAGGER_FUNCTIONAL_TESTING_API_TOKEN` env var.

- [BearQ] Add environment targeting to the run tools and a `bearq_list_environments` tool [#565](https://github.com/SmartBear/smartbear-mcp/pull/565)

## [0.28.0] - 2026-07-07

### Changed

- [Pactflow]: Send the MCP client's name and version to Pactflow via a `SOURCE_APPLICATION` header on requests, captured from the client info supplied in the MCP `initialize` request. [#556](https://github.com/SmartBear/smartbear-mcp/pull/556)

### Added

- [Swagger] `create_documentation_page` now accepts an optional `pageSlug` parameter. When provided, it is used as the page URL slug; otherwise the slug is generated from the page title.
- [Swagger] Added `list_suites` tool for discovering test suites in your Swagger Functional Testing workspace. Requires `SWAGGER_FUNCTIONAL_TESTING_API_TOKEN` env var.

### Fixed

- [Zephyr] Fixed `get_test_case_steps` returning a schema validation error [#543](https://github.com/SmartBear/smartbear-mcp/pull/543)
- [Zephyr] Update Zephyr schemas [#562](https://github.com/SmartBear/smartbear-mcp/pull/562)

## [0.27.2] - 2026-07-01

- [CI] Extracted publishing of the standalone `com.smartbear/swagger-mcp` registry entry (`server.swagger.json`) into a dedicated, manually triggered `publish-swagger-mcp.yaml` workflow (`workflow_dispatch`), removing those steps from the main `publish.yaml`. [#554](https://github.com/SmartBear/smartbear-mcp/pull/554)

## [0.27.1] - 2026-06-29

- [Swagger]: Removed the https://swagger.mcp.smartbear.com/mcp streamable-http remote from the remotes array in server.json.[#550](https://github.com/SmartBear/smartbear-mcp/pull/550)

## [0.27.0] - 2026-06-29

- [Qmetry]: add Test Run UDF workflow support and customer fixes [#538](https://github.com/SmartBear/smartbear-mcp/pull/538)

### Added

- [Swagger] Extended `publish_portal_product` to build published URLs dynamically from `SWAGGER_PORTAL_BASE_PATH`, support preview and section/table-of-contents paths, and return the resolved `liveUrl` or `previewUrl` plus product, portal, and table-of-contents metadata in the publish response. If `portal.customDomain` is present, the client now uses it as the full host without appending the portal UI suffix. For url generation product and portal details ar required and section and toc details are optional.
  [#525](https://github.com/SmartBear/smartbear-mcp/pull/525)

- [Swagger] Add `create_documentation_page` tool to create a documentation page in a portal product in a single call. Supports `markdown` and `html` content types with `internal` or `external` source. Returns page details and a `draftUrl` to edit the page in the portal admin.

- [Swagger] Extended Swagger Functional Testing integration with `run_test`, and `get_test_status` tools for executing available API tests and querying their execution.

## [0.26.1] - 2026-06-24

### Fixed

- [Swagger] Register Portal/Studio tools when authenticated via OAuth. Previously only an explicit API key (`SWAGGER_API_KEY` / `Swagger-Api-Key` header) enabled the tools, so OAuth-only sessions listed no Swagger tools. [#537](https://github.com/SmartBear/smartbear-mcp/pull/537)

## [0.26.0] - 2026-06-19

### Added

- [Swagger] Add `scan_api_standardization_from_registry` tool to fetch and scan an API definition from the registry, returning results with total issue count and counts by severity [#510](https://github.com/SmartBear/smartbear-mcp/pull/510)
- [Swagger] Add Swagger Functional Testing integration with `list_tests` tool for discovering available API tests. Requires `SWAGGER_FUNCTIONAL_TESTING_API_TOKEN` env var.
- [Swagger] Added `Resolve Organization Portal` tool to find or create a portal for an organization. [#526](https://github.com/SmartBear/smartbear-mcp/pull/526)
- [Common] Added transport mode (stdio/http) to User-Agent header for all API requests [#517](https://github.com/SmartBear/smartbear-mcp/pull/517)
- [Collaborator] Add user agent header to API requests [#517](https://github.com/SmartBear/smartbear-mcp/pull/517)
- [Reflect] Added `get_test_detail` tool for retrieving full test details including name, description, and all recorded steps [#524](https://github.com/SmartBear/smartbear-mcp/pull/524)

## [0.25.1] - 2026-06-08

### Fixed

- [Common] Reverted [#487](https://github.com/SmartBear/smartbear-mcp/pull/487) due to request scoping issue. [#512](https://github.com/SmartBear/smartbear-mcp/pull/512)

## [0.25.0] - 2026-06-03

### Added

- [Common] Add `MCP_TOOLSETS` environment variable to allow tools to be grouped into sets for better organization and client control [#474](https://github.com/SmartBear/smartbear-mcp/pull/474)
- [Common] Split authorization and configuration options to better suit OAuth flow [#487](https://github.com/SmartBear/smartbear-mcp/pull/487)
- [QTM4J] Added support for linking and unlinking requirements, test cases, and test cycles through new tools. [#505](https://github.com/SmartBear/smartbear-mcp/pull/505)
- [QTM4J] Added tools for retrieving linked requirements and test cases across requirements, test cases, and test cycles. [#505](https://github.com/SmartBear/smartbear-mcp/pull/505)

## [0.24.0] - 2026-05-28

### Added

- [QTM4J] Added test cycle management capabilities, including create, search, and update operations. [#501](https://github.com/SmartBear/smartbear-mcp/pull/501)
- [QTM4J] Added test automation capabilities, including automation result uploads and import history retrieval. [#501](https://github.com/SmartBear/smartbear-mcp/pull/501)

### Fixed

- [PactFlow] Remove `.email()` Zod validator from PactFlow admin user tool schemas — the generated JSON Schema pattern used regex lookahead which is rejected by strict JSON Schema validators (e.g. OpenAI gpt-5.5) [#491](https://github.com/SmartBear/smartbear-mcp/issues/491)
- [BearQ] Fix BearQ integration page not appearing in live docs [#496](https://github.com/SmartBear/smartbear-mcp/pull/496)
- [Swagger] Add constraint in the create_portal tool schema description, that allows only one Portal per organization.

## [0.23.0] - 2026-05-22

### Added

- [BearQ] Add BearQ integration with 11 tools for AI-powered QA: run regression tests, run/refine test cases and functional areas, expand the application model, chat with the QA lead agent, and manage async tasks (`get_task`, `get_task_status`, `wait_for_task`, `stop_task`) [#485](https://github.com/SmartBear/smartbear-mcp/pull/485)

## [0.22.0] - 2026-05-21

### Fixed

- [Common] Only advertise prompts and resources capabilities when provided by clients [#480](https://github.com/SmartBear/smartbear-mcp/pull/480)

## [0.21.1] - 2026-05-20

### Added

- [QTM4J] Add QTM4J (QMetry Test Management for Jira) capabilities to MCP [#476](https://github.com/SmartBear/smartbear-mcp/pull/476)

## [0.20.0] - 2026-05-15

### Added

- [Common] Add graceful shutdown on SIGTERM/SIGINT in HTTP mode: drains active sessions (closes Streamable HTTP and SSE transports, runs per-client `cleanupSession` hooks including Reflect WebSocket teardown), with a configurable deadline via `MCP_SHUTDOWN_TIMEOUT_MS` (default 25s) [#455](https://github.com/SmartBear/smartbear-mcp/pull/455)
- [Common] Split health/readiness probes: `GET /health` is now liveness-only and always returns 200 when the process is responsive; `GET /ready` is the readiness probe and returns 503 during drain so load balancers stop routing new sessions to draining pods. Both probes set `Cache-Control: no-store`. [#455](https://github.com/SmartBear/smartbear-mcp/pull/455)
- [Common] Add product prefix to registered resources and prompts [#458](https://github.com/SmartBear/smartbear-mcp/pull/458)

### Fixed

- [Common] Streamable HTTP requests carrying an `MCP-Session-Id` the server doesn't recognize now return `404` (with a JSON-RPC error envelope, code `-32001`) instead of `400`. This aligns with the MCP Streamable HTTP spec's Session Management rules, which require a 404 for requests against a terminated session and oblige clients to respond by sending a fresh `InitializeRequest`. In multi-pod deployments this lets clients transparently re-initialize after a pod restart or routing reshuffle drops the in-memory session, instead of treating it as a permanent protocol error. [#449](https://github.com/SmartBear/smartbear-mcp/pull/449)
- [Common] Configuration options can now be passed in via query string parameters for HTTP transport [#453](https://github.com/SmartBear/smartbear-mcp/pull/453)
- [Swagger] Remove unused `role` parameter from the `create_portal_product` tool. [#469](https://github.com/SmartBear/smartbear-mcp/pull/469)
- [Swagger] Portal API error responses now surface the human-readable reason instead of showing `HTTP 400:` with no message. The client reads the `application/problem+json` error body and extracts the `detail` field (RFC 7807); falls back to `message` if absent. [#468](https://github.com/SmartBear/smartbear-mcp/pull/468)
- [Pactflow][Collaborator] Reduced tool names under the apparent 64 character limit for Claude connectors [#470](https://github.com/SmartBear/smartbear-mcp/pull/470)
- [Pactflow] Fix bug that prevents MCP server from starting with no configuration (for tool exploration) [#445](https://github.com/SmartBear/smartbear-mcp/pull/445)

## [0.19.2] - 2026-05-05

- [Zephyr] fix Zephyr for Rovo Agent (avoid using nullish for update test case and update test cycle tools) [#442](https://github.com/SmartBear/smartbear-mcp/pull/442)

## [0.19.1] - 2026-05-04

### Added

- [Zephyr] Update Zephyr schemas for Rovo [#439](https://github.com/SmartBear/smartbear-mcp/pull/439)

## [0.19.0] - 2026-04-29

### Added

- [Reflect] Add jpeg format support for get-screenshot tool [#435](https://github.com/SmartBear/smartbear-mcp/pull/435)
- [Swagger] Added optional `newVersion` parameter to the `standardize_api` tool to save the fixed API definition as a new version instead of overwriting the current one

## [0.18.3] - 2026-04-16

### Added

- [Zephyr] Add zephyr custom base url for remote mcp config [#428](https://github.com/SmartBear/smartbear-mcp/pull/428)

## [0.18.2] - 2026-04-15

### Fixed

- [Common] Updated dependencies to address security vulnerabilities [#423](https://github.com/SmartBear/smartbear-mcp/pull/423)

## [0.18.1] - 2026-04-13

### Fixed

- [Common] Fixed an issue with configuring clients excessively when using stdio transport, only configure clients that have authentication provided [#421](https://github.com/SmartBear/smartbear-mcp/pull/421)

## [0.18.0] - 2026-04-10

### Added

- [Common] Added OAuth token support for HTTP transport clients. [#330](https://github.com/SmartBear/smartbear-mcp/pull/330)

### Changed

- [Portal] Adjusted internal script to recent changes in Portal's API [#404](https://github.com/SmartBear/smartbear-mcp/pull/404)

## [0.17.1] - 2026-04-09

### Added

- [Pactflow] Added tools for CRUD over BDCT, Pacticipants, Environments, Permissions management [#414](https://github.com/SmartBear/smartbear-mcp/pull/414)

## [0.17.0] - 2026-04-07

### Added

- [Zephyr] Added a tool `update-test-steps` for updating test execution test steps [#386](https://github.com/SmartBear/smartbear-mcp/pull/386)
- [BugSnag] Added "Get Events on an Error" tool for listing the events that have grouped into a specified error [#406](https://github.com/SmartBear/smartbear-mcp/pull/406)

### Changed

- [Zephyr] Added context to the `create-test-case` tool description about automatic empty test step creation. [#401](https://github.com/SmartBear/smartbear-mcp/pull/401)
- [Zephyr] Updated REST schemas - removed read-only fields from UpdateTestCase and UpdateTestCycle operations. [#407](https://github.com/SmartBear/smartbear-mcp/pull/407)

## [0.16.0] - 2026-03-25

### Added

- [Reflect] Added `list_segments` tool: Lists the reusable test steps in the account, and includes some relevant metadata about each segment to help the Agent understand when a segment could be used as part of accomplishing a task. [#369](https://github.com/SmartBear/smartbear-mcp/pull/369)
- [Reflect] Added `connect_to_session` tool: Establishes a WebSocket connection to a live Reflect test recording session. [#369](https://github.com/SmartBear/smartbear-mcp/pull/369)
- [Reflect] Added `add_prompt_step` tool: Adds a natural language instruction to the test. This could be a single action, assertion, or query. [#369](https://github.com/SmartBear/smartbear-mcp/pull/369)
- [Reflect] Added `get_screenshot` tool: Returns a screenshot of the current browser window (Web) or device (Mobile). The Agent is instructed to analyze the screenshot to determine the current state of the page and to decide what to do next to complete its assigned task. [#369](https://github.com/SmartBear/smartbear-mcp/pull/369)
- [Reflect] Added `delete_previous_step`: Performs an "undo" on a step or segment that was previously added. The Agent is instructed to use this tool when a step or segment that it has added has failed or did not perform the task as intended. [#369](https://github.com/SmartBear/smartbear-mcp/pull/369)
- [Reflect] Added `add_segment` tool: Adds an existing set of reusable test steps to the test. [#369](https://github.com/SmartBear/smartbear-mcp/pull/369)
- [Reflect] Updated "instructions" with guidance to the Agent on how to properly construct a Reflect test. [#369](https://github.com/SmartBear/smartbear-mcp/pull/369)
- [Reflect] Added a "reflect-sap-test" skill that includes additional guidance for the Agent when creating tests for SAP. [#369](https://github.com/SmartBear/smartbear-mcp/pull/369)

### Changed

- [Zephyr] Enforce strictness of Zephyr's schemas. [#383](https://github.com/SmartBear/smartbear-mcp/pull/383)
- [Zephyr] Allow the GetTestCaseLinks tool to return invalid-format URLs. [#397](https://github.com/SmartBear/smartbear-mcp/pull/397)

## [0.15.0] - 2026-03-18

### Added

- [Zephyr] Added a tool `create-issue-link` for creating a link between a Jira issue and a Test Case [#340](https://github.com/SmartBear/smartbear-mcp/pull/340)
- [Zephyr] Added a tool `create-folder` for creating folder [#329](https://github.com/SmartBear/smartbear-mcp/pull/329)
- [Zephyr] Added a tool `create-test-script` for creating Test Script [#328](https://github.com/SmartBear/smartbear-mcp/pull/328)
- [Zephyr] Added a tool `create-test-steps` for creating Test Steps for a Test Case [#353](https://github.com/SmartBear/smartbear-mcp/pull/353)
- [Zephyr] Added a tool `update-test-execution` for updating a test execution [#345](https://github.com/SmartBear/smartbear-mcp/pull/345)
- [Zephyr] Added a tool `create-test-cycle-issue-link` for creating a link between a Jira issue and a Test Cycle [#359](https://github.com/SmartBear/smartbear-mcp/pull/359)
- [Zephyr] Added a tool `get-test-steps` for getting a list of test steps for test case [#355](https://github.com/SmartBear/smartbear-mcp/pull/355)
- [Zephyr] Added a tool `get-test-cases` for fetching test cases linked to a Jira issue [#358](https://github.com/SmartBear/smartbear-mcp/pull/358)
- [Zephyr] Added a tool `create-web-link` for creating a Web link for a Test Cycle [#354](https://github.com/SmartBear/smartbear-mcp/pull/354)
- [Zephyr] Added a tool `create-test-execution-issue-link` for creating a link between a Jira issue and a Test Execution [#362](https://github.com/SmartBear/smartbear-mcp/pull/362)
- [Zephyr] Added a tool `get-test-steps` for getting a list of test steps for test execution [#367](https://github.com/SmartBear/smartbear-mcp/pull/367)
- [QMetry] Enhance LLM prompt handling with contextual metadata and usage tracking [#371](https://github.com/SmartBear/smartbear-mcp/pull/371)
- [Zephyr] Added a tool `get-links` for fetching links associated with given Test Cycle [#372](https://github.com/SmartBear/smartbear-mcp/pull/372)
- [Zephyr] Added a tool `get-links` for fetching links associated with given Test Case [#373](https://github.com/SmartBear/smartbear-mcp/pull/373)
- [Zephyr] Added a tool `get-test-cycles` for fetching Test Cycles linked to a Jira issue [#374](https://github.com/SmartBear/smartbear-mcp/pull/374)
- [Zephyr] Added a tool 'get-test-execution-links' for fetching links associated with given Test Execution [#376](https://github.com/SmartBear/smartbear-mcp/pull/376)
- [Zephyr] Added a tool 'get-test-executions' for fetching Test Executions associated with given Issue [#378](https://github.com/SmartBear/smartbear-mcp/pull/378)

### Changed

- [BugSnag] Remove eager caching during client configuration at startup - this is now lazy-loaded, but still cached as before for future requests [#356](https://github.com/SmartBear/smartbear-mcp/pull/356)
- [Reflect] Refactored implementation of existing tools. The `get-test-status` tool no longer requires a `testId`.
- [QMetry] Enhance LLM prompt handling with contextual metadata and usage tracking [#371](https://github.com/SmartBear/smartbear-mcp/pull/371)

## [0.14.1] - 2026-02-26

### Fixed

- [Zephyr] Fix issue with tools output schema validation

## [0.14.0] - 2026-02-25

### Added

- [Zephyr] Added a tool `create-test-case` for creating a Test Case [#320](https://github.com/SmartBear/smartbear-mcp/pull/320)
- [Zephyr] Added a tool `create-test-cycle` for creating a Test Cycle [#323](https://github.com/SmartBear/smartbear-mcp/pull/323)
- [Zephyr] Added a tool `update-test-case` for updating a Test Case [#325](https://github.com/SmartBear/smartbear-mcp/pull/325)
- [Zephyr] Added a tool `update-test-cycle` for updating a Test Cycle [#336](https://github.com/SmartBear/smartbear-mcp/pull/336)
- [Zephyr] Added a tool `create-test-execution` for creating a Test Execution [#335](https://github.com/SmartBear/smartbear-mcp/pull/335)
- [BugSnag] Updated the update errors tool to include functionality for snoozing BugSnag errors [#333](https://github.com/SmartBear/smartbear-mcp/pull/333)
- [Zephyr] Added a tool `create-web-link` for creating a Web link for a Test Case [#337](https://github.com/SmartBear/smartbear-mcp/pull/337)
- [BugSnag] Update the update errors tool to include functionality for linking and unlinking issues for BugSnag errors [#339](https://github.com/SmartBear/smartbear-mcp/pull/339)

## [0.13.5] - 2026-02-02

### Fixed

- [Swagger] Shorten tool name for API creation prompt [#317](https://github.com/SmartBear/smartbear-mcp/pull/317)
- [Common] Update images in docs [#316](https://github.com/SmartBear/smartbear-mcp/pull/316)

## [0.13.4] - 2026-01-28

### Added

- [Swagger] Added `source` property to Portal create TOC and update Document schemas [#314](https://github.com/SmartBear/smartbear-mcp/pull/314)

### Fixed

- [Swagger] Default URI to the UserManagementApi updated [#308](https://github.com/SmartBear/smartbear-mcp/pull/308)

## [0.13.3] - 2026-01-21

### Fixed

- [common] added pollyfills for sampling and elicitation to enable these mcp features to be used in ai apps like claude code [#306](https://github.com/SmartBear/smartbear-mcp/pull/306)

## [0.13.2] - 2026-01-13

### Fixed

- [common] update to latest mcp server.json from the previous deprecated schema

## [0.13.1] - 2026-01-13

### Fixed

- [common] npm publish issue in dockerfile

## [0.13.0] - 2026-01-09

### Added

- [Swagger] Added `SWAGGER_PORTAL_BASE_PATH`, `SWAGGER_REGISTRY_BASE_PATH` and `SWAGGER_UI_BASE_PATH` environment variables for configuring custom API endpoints, useful for on-premise Swagger Studio installations [#283](https://github.com/SmartBear/smartbear-mcp/pull/283)
- [PactFlow] Add metrics tools [#281](https://github.com/SmartBear/smartbear-mcp/pull/281)
- [Swagger] Extract version from X-Version header and update response structure [#287](https://github.com/SmartBear/smartbear-mcp/pull/287)
- [PactFlow] Disable AI tools for on-prem and OSS broker. [#295](https://github.com/SmartBear/smartbear-mcp/pull/295)

### Fixed

- [BugSnag] Remove misleading warning for event fields if no API is provided in configuration [#284](https://github.com/SmartBear/smartbear-mcp/pull/284)
- [Common] Allow all tools to be registered if stdio unconfigured. [#256](https://github.com/SmartBear/smartbear-mcp/pull/256)
- [BugSnag] Avoid a warning message for no projects found if no API key is configured. [#284](https://github.com/SmartBear/smartbear-mcp/pull/256)
- [BugSnag] Regenerate api client with original field name casing. [#292](https://github.com/SmartBear/smartbear-mcp/pull/292)

### Removed

- [Swagger] Remove `create_api_from_template` tool for as a non-useful for LLM [#288](https://github.com/SmartBear/smartbear-mcp/pull/288)

## [0.12.1] - 2025-12-09

### Changed

- [Swagger] Removed delete document functionality as this operation is not supported by the Portal API
- [Swagger] Removed delete portal functionality as this operation is not allowed via MCP

### Fixed

- [BugSnag] Fixed an issue with filter query formatting [#277](https://github.com/SmartBear/smartbear-mcp/pull/277)

## [0.12.0] - 2025-12-03

### Added

- [Zephyr] Added a tool for retrieving Environments [#243](https://github.com/SmartBear/smartbear-mcp/pull/243)
- [Zephyr] Added a tool for retrieving a list of Test Executions [#213](https://github.com/SmartBear/smartbear-mcp/pull/213)
- [Swagger] Added `create_api_from_prompt` tool for generating API definitions from natural language descriptions using SmartBear AI, with automatic governance and standardization [#257](https://github.com/SmartBear/smartbear-mcp/pull/257)
- [Swagger] Added `standardize_api` tool for scanning and automatically fixing API definitions to comply with governance and standardization rules using SmartBear AI [#257](https://github.com/SmartBear/smartbear-mcp/pull/257)
- [BugSnag] Added tools for querying performance data and managing network grouping rules: List/Get Span Groups, List Spans, Get Trace, List Trace Fields, Get/Set Network Endpoint Groupings [#253](https://github.com/SmartBear/smartbear-mcp/pull/253)
- Added --version command line argument to display the current version [#258](https://github.com/SmartBear/smartbear-mcp/pull/258)
- [QMetry] Add Automation Result Import Tools, Release/Cycle Creation, and few Bug Fixes [#264](https://github.com/SmartBear/smartbear-mcp/pull/264)
- [QMetry] Add Contextual Metadata to Tools for Better LLM Prompt Handling [#270](https://github.com/SmartBear/smartbear-mcp/pull/270)

### Changed

- [BugSnag] Removed event threads from Get Error response and introduced Get Event (by ID) [#263](https://github.com/SmartBear/smartbear-mcp/pull/263)

## [0.11.0] - 2025-11-20

### Added

- [Zephyr] Added a tool for retrieving Test Cycle [#210](https://github.com/SmartBear/smartbear-mcp/pull/210)
- [Zephyr] Added a tool for retrieving statuses [#212](https://github.com/SmartBear/smartbear-mcp/pull/212)
- [Zephyr] Added a tool for retrieving Test Cases [#230](https://github.com/SmartBear/smartbear-mcp/pull/230)
- [BugSnag] Add "Get Current Project" tool to retrieve details of the currently configured project and improve project detection if not configured at startup [#229](https://github.com/SmartBear/smartbear-mcp/pull/229)
- [Zephyr] Added a tool for retrieving Priorities [#227](https://github.com/SmartBear/smartbear-mcp/pull/227)
- [Zephyr] Added a tool for retrieving a Test Case [#215](https://github.com/SmartBear/smartbear-mcp/pull/215)
- [Zephyr] Added a tool for retrieving a Test Execution [#239](https://github.com/SmartBear/smartbear-mcp/pull/239)

### Changed

- [API Hub / Swagger] Rebranding from API Hub to Swagger [#233](https://github.com/SmartBear/smartbear-mcp/pull/233). **Note:** The environment variable `API_HUB_API_KEY` has been replaced with `SWAGGER_API_KEY`. The old variable name will still be supported for some time for backward compatibility.

## [0.10.0] - 2025-11-11

### Added

- [Common] Add HTTP transport support (StreamableHTTP & legacy SSE) [#196](https://github.com/SmartBear/smartbear-mcp/pull/196)
- [Common] Add centralized client registry system [#196](https://github.com/SmartBear/smartbear-mcp/pull/196)
- [Common] Add common cache service [#196](https://github.com/SmartBear/smartbear-mcp/pull/196)

### Changed

- [Common] Refactor client authentication [#196](https://github.com/SmartBear/smartbear-mcp/pull/196)
- [Qmetry] New QMetry MCP Server Tools Added, Refactored the existing tools structure [#217](https://github.com/SmartBear/smartbear-mcp/pull/217)
- [Collaborator] Initial Collaborator client implementation [#223](https://github.com/SmartBear/smartbear-mcp/pull/223)

## [0.9.0] - 2025-10-22

### Added

- [Qmetry] Added 4 New QMetry tools to enhance test management capabilities [#194](https://github.com/SmartBear/smartbear-mcp/pull/194)
- [Qmetry] Implement comprehensive test case tooling with enhanced error handling [#193](https://github.com/SmartBear/smartbear-mcp/pull/193)
- [API Hub] Add `scan_api_standardization` tool for validating API definitions against governance and standardization rules [#176](https://github.com/SmartBear/smartbear-mcp/pull/176)

## [0.8.0] - 2025-10-13

### Added

- [API Hub] Add `create_or_update_api` tool for creating or updating new API definitions in API Hub for Design [#257](https://github.com/SmartBear/smartbear-mcp/pull/257)
- [API Hub] Add `create_api_from_template` tool for creating new API definitions from templates in API Hub for Design [#257](https://github.com/SmartBear/smartbear-mcp/pull/257)
- [Zephyr] Add Zephyr capabilities to MCP [#171](https://github.com/SmartBear/smartbear-mcp/pull/171)

### Changed

- [BugSnag] Consolidate release and build tools [#173](https://github.com/SmartBear/smartbear-mcp/pull/173)

## [0.7.0] - 2025-10-02

### Added

- [Qmetry] Add QMetry Test Management capabilities to MCP [#152](https://github.com/SmartBear/smartbear-mcp/pull/152)
- [API Hub] Add `search_apis_and_domains` tool for discovering APIs and Domains in API Hub for Design [#154](https://github.com/SmartBear/smartbear-mcp/pull/154)
- [API Hub] Add `get_api_definition` tool for fetching resolved API definitions from API Hub for Design [#154](https://github.com/SmartBear/smartbear-mcp/pull/154)

## [0.6.0] - 2025-09-15

### Added

- [PactFlow] Add tool for matrix [#118](https://github.com/SmartBear/smartbear-mcp/pull/118)
- [PactFlow] Add tool for fetching AI entitlement [#129](https://github.com/SmartBear/smartbear-mcp/pull/129)
- [PactFlow] Add matcher recommendation in generate and review tool [#130](https://github.com/SmartBear/smartbear-mcp/pull/130)
- [BugSnag] Retrieve releases and builds, including stability scores [#139](https://github.com/SmartBear/smartbear-mcp/pull/109)

### Changed

- [BugSnag] Catch initialization errors to allow tools to remain discoverable [#139](https://github.com/SmartBear/smartbear-mcp/pull/139)

## [0.5.0] - 2025-09-08

### Added

- [BugSnag] Add pagination, sorting and total counts to list errors tool [#88](https://github.com/SmartBear/smartbear-mcp/pull/88)
- [PactFlow] Add remote OAD reading support to Generate and Review tool [#104](https://github.com/SmartBear/smartbear-mcp/pull/104)
- [PactFlow] Add tool for can-i-deploy PactFlow API [#106](https://github.com/SmartBear/smartbear-mcp/pull/106)

### Changed

- [BugSnag] BREAKING CHANGE: Rename Insight Hub tool to BugSnag, following rebranding. Configuration variables `INSIGHT_HUB_AUTH_TOKEN`, `INSIGHT_HUB_PROJECT_API_KEY` and `INSIGHT_HUB_ENDPOINT` need to be updated to `BUGSNAG_AUTH_TOKEN`, `BUGSNAG_PROJECT_API_KEY` and `BUGSNAG_ENDPOINT` after upgrade. [#101](https://github.com/SmartBear/smartbear-mcp/pull/101)
- [BugSnag] Remove API links from API responses [#110](https://github.com/SmartBear/smartbear-mcp/pull/110)

## [0.4.0] - 2025-08-26

### Added

- [Common] Add abstract server and registerTools / resources to simplify tool registration and standardise error monitoring across products [#70](https://github.com/SmartBear/smartbear-mcp/pull/70)
- [PactFlow] Add tool to generate Pact tests [#71](https://github.com/SmartBear/smartbear-mcp/pull/71)
- [PactFlow] Add tool to fetch provider states for PactFlow and Pact Broker [#87](https://github.com/SmartBear/smartbear-mcp/pull/87)
- [PactFlow] Add tool to review Pact tests [#89](https://github.com/SmartBear/smartbear-mcp/pull/89)

### Changed

- [Common] Derive tool name from title [#83](https://github.com/SmartBear/smartbear-mcp/pull/83)

## [0.3.0] - 2025-08-11

### Added

- Add vitest for unit testing [#41](https://github.com/SmartBear/smartbear-mcp/pull/41)
- [BugSnag] Add tool to update errors [#45](https://github.com/SmartBear/smartbear-mcp/pull/45)
- [BugSnag] Add latest event and URL to error details [#47](https://github.com/SmartBear/smartbear-mcp/pull/47)

### Changed

- [BugSnag] Improve data returned when getting error information [#61](https://github.com/SmartBear/smartbear-mcp/pull/61)

### Removed

- [BugSnag] Remove search field from filtering [#42](https://github.com/SmartBear/smartbear-mcp/pull/42)

## [0.2.2] - 2025-07-11

### Added

- [API Hub] Add user agent header to API requests [#34](https://github.com/SmartBear/smartbear-mcp/pull/34)
- [Reflect] Add user agent header to API requests [#34](https://github.com/SmartBear/smartbear-mcp/pull/34)

## [0.2.1] - 2025-07-09

### Changed

- Bumped `@modelcontextprotocol/sdk` to latest (v1.15.0) [#29](https://github.com/SmartBear/smartbear-mcp/pull/29)
- [BugSnag] Improved tool descriptions [#29](https://github.com/SmartBear/smartbear-mcp/pull/29)

### Added

- [BugSnag] Add API headers to support On-premise installations [#30](https://github.com/SmartBear/smartbear-mcp/pull/30)

## [0.2.0] - 2025-07-08

### Added

- [BugSnag] Add project API key configuration and initial caching [#27](https://github.com/SmartBear/smartbear-mcp/pull/27)
- [BugSnag] Add error filtering by both standard fields and custom filters [#27](https://github.com/SmartBear/smartbear-mcp/pull/27)
- [BugSnag] Add endpoint configuration for non-bugsnag.com endpoints and improve handling for unsuccessful status codes [#26](https://github.com/SmartBear/smartbear-mcp/pull/26)

## [0.1.1] - 2025-07-01

### Changed

- Updated README to reflect the correct package name and usage instructions
- Added more fields to package.json for better npm integration

## [0.1.0] - 2025-06-30

### Added

- Initial release of SmartBear MCP server npm package
- Provides programmatic access to SmartBear BugSnag, Reflect, and API Hub
- Includes runtime field filtering for API responses based on TypeScript types
- Documentation and usage instructions for npm and local development
