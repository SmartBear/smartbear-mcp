import { ToolError } from "../../common/tools";
import { QMETRY_DATE_TIME_FORMATS, QMETRY_DEFAULTS } from "../config/constants";
import { QMETRY_PATHS } from "../config/rest-endpoints";
import { DEFAULT_PAGINATION } from "../types/common";
import {
  type CreateCyclePayload,
  type CreateReleasePayload,
  type CycleSearchPayload,
  DEFAULT_CREATE_CYCLE_PAYLOAD,
  DEFAULT_CREATE_RELEASE_PAYLOAD,
  DEFAULT_CYCLE_FIELDS,
  DEFAULT_FETCH_BUILD_PAYLOAD,
  DEFAULT_FETCH_PLATFORMS_PAYLOAD,
  DEFAULT_FETCH_PROJECTS_PAYLOAD,
  DEFAULT_FETCH_RELEASES_PAYLOAD,
  type FetchBuildsPayload,
  type FetchCyclesPayload,
  type FetchPlatformsPayload,
  type FetchProjectsPayload,
  type FetchReleasesPayload,
  type UpdateCyclePayload,
  type UpdateReleasePayload,
} from "../types/project";
import { qmetryRequest } from "./api/client-api";
import { resolveDefaults } from "./utils";

const PROJECT_LIST_FIELDS_TO_OMIT = new Set([
  "userDefault",
  "isRichText",
  "isAutoAddValue",
  "isSyncTCMailSend",
  "isPartLevelComplianceEnabled",
  "isBuildSelectionMandatory",
  "isDeriveTCRStatusFromTCSRStatus",
  "isDefineTestCaseDependency",
  "isAutoSyncNewTcVersionEnabled",
  "isTCSRPartLevelComplianceDisabled",
]);

// Fields of the project info response (applicationContext and its sections)
// that we don't want to expose to the LLM.
const PROJECT_FIELDS_TO_OMIT = new Set([
  "clientData",
  "disabledRoleRights",
  "automationFrameworks",
  "currentUserRoleRights",
  "userRoleRights",
  "licenseDetail",
  "bddRepos",
  "atgTCFields",
  "allowEditRecordData",
  "allowEditPublicView",
  "logiServerUrl",
  "dynamicWebhookEnabled",
  "isLocked",
  "isBuildLOcked",
  "isReleaseLocked",
  "isProjectLocked",
  "cicdRequestTimeoutInSeconds",
  "thumbnailCreated",
  "qisearchBearerToken",
  "openAISecretKey",
  "openAISalt",
  "qmetrySamlUrl",
  "qmetrySAMLContext",
  "BDD_MQ_NAME",
  "riskBasedAnalysisEnabled",
  "riskBasedAtRQLevel",
  "riskBasedAtTCLevel",
  "isDropMandatory",
  "isPlatformScopeFeatureEnabled",
  "isSyncAcrossDomainEnabled",
  "isTestDataEnabled",
  "isTestCaseApprover",
  "isTestSuiteApprover",
  "isTestSuiteCloser",
  "isRequirementReviewer",
  "isPartLevelComplianceEnabled",
  "isAutoApproveTestRunEnabled",
  "isDeriveTCRStatusFromTCSRStatus",
  "isDefineTestCaseDependency",
  "isAutoSyncNewTcVersionEnabled",
  "isBddConfigured",
  "isMFAMandatory",
  "part11ComplianceAuthType",
  "userPreferredAutoActivatePrediction",
  "isQIEnabled",
  "isReflectEnabled",
  "isAskMeAnythingEnabledAI",
  "isDocLinkConfigForProjectAI",
  "isNetSearchConfigForProjectAI",
  "isAutoGenerateTcTcStepsAI",
  "isGenerateNewTcInExistingTcAI",
  "isEditTcStepsInExistingTcAI",
  "isGenerateNewTcForStoryAI",
  "isFlakyScoreEnabled",
  "isSuccessRateEnabled",
  "isQueryAssistanceEnabledClient",
  "isQueryAssistanceEnabledUser",
  "isDocSearchEnabled",
  "isTestingTypeVisible",
  "isMatrixViewEnabled",
  "isTCSRPartLevelComplianceDisabled",
  "isProjectLogoCustomization",
  "alEvents",
  "alModules",
  "isScimEnabled",
  "atgJiraFields",
  "nomenclature",
  "nomenclatureInfo",
  "refreshContent",
  "packages",
]);

/** A project in short form: what the model needs to identify it. */
export interface ProjectSummary {
  id: number | string;
  key: string;
  name?: string;
}

/** The project a tool call actually ran against, echoed back to the model. */
export interface ResolvedProject {
  key?: string;
  id?: number | string;
  name?: string;
  /** `explicit`: the caller passed projectKey. `qmetry-selected`: QMetry's selected project. */
  source: "explicit" | "qmetry-selected";
}

// Project list rows use slightly different spellings across QMetry endpoints,
// so accept each of them.
function pickField(entry: Record<string, unknown>, names: string[]): unknown {
  for (const name of names) {
    const value = entry[name];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
}

/** Normalizes one project list row to `{id, key, name}`, or undefined if it has no id or key. */
function toProjectSummary(entry: unknown): ProjectSummary | undefined {
  if (!entry || typeof entry !== "object") return undefined;
  const e = entry as Record<string, unknown>;
  const id = pickField(e, ["projectID", "projectId", "id"]);
  const key = pickField(e, ["projectKey", "key"]);
  const name = pickField(e, ["name", "projectName"]);
  if (
    (typeof id !== "number" && typeof id !== "string") ||
    typeof key !== "string"
  ) {
    return undefined;
  }
  return { id, key, ...(typeof name === "string" ? { name } : {}) };
}

/** True for a plain (non-array) object. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Drops PROJECT_FIELDS_TO_OMIT keys from an object and from each of its object-valued sections. */
function omitProjectFields(
  source: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (PROJECT_FIELDS_TO_OMIT.has(key)) continue;
    out[key] = isPlainObject(value)
      ? Object.fromEntries(
          Object.entries(value).filter(
            ([inner]) => !PROJECT_FIELDS_TO_OMIT.has(inner),
          ),
        )
      : value;
  }
  return out;
}

/**
 * Retrieves the application context (`/rest/api/1/client/data`):
 * `userInfo`, `clientConfigInfo`, `projectInfo`, `modules` and `tcRunTimer`.
 *
 * With project `"default"` QMetry answers for the project currently selected
 * in the QMetry UI by the API key's user; with a key, for that project. The
 * call does not change the selected project.
 */
export async function getApplicationContext(
  token: string,
  baseUrl: string,
  project?: string,
): Promise<Record<string, unknown>> {
  const result = await qmetryRequest<Record<string, unknown>>({
    method: "GET",
    path: QMETRY_PATHS.PROJECT.APPLICATION_CONTEXT,
    token,
    baseUrl: baseUrl || QMETRY_DEFAULTS.BASE_URL,
    project: project || QMETRY_DEFAULTS.PROJECT_KEY,
  });
  return isPlainObject(result) ? result : {};
}

/**
 * Project context used by the server itself (folder auto-resolution, date
 * normalization, projectID fill, integration gate, result's project block):
 * the `projectInfo` section of the application context, flattened, plus the
 * user's `dateTimeFormatID` and the `dateTimeFormatNew` list of formats.
 */
export async function getProjectContext(
  token: string,
  baseUrl: string,
  project?: string,
): Promise<Record<string, unknown>> {
  const context = await getApplicationContext(token, baseUrl, project);
  const projectInfo = isPlainObject(context.projectInfo)
    ? context.projectInfo
    : {};
  const userInfo = isPlainObject(context.userInfo) ? context.userInfo : {};
  return {
    ...projectInfo,
    dateTimeFormatID: userInfo.dateTimeFormatID,
    dateTimeFormatNew: QMETRY_DATE_TIME_FORMATS,
  };
}

/** Whether the project's modules are synced with an external tracker (Jira, Azure, ...). */
export interface ExternalTrackerInfo {
  isExtTrackerConfigured?: unknown;
  extTrackerType?: unknown;
}

/**
 * Retrieves the project's external tracker flags
 * (`/rest/api/1/project/externaltracker`). Only `isExtTrackerConfigured`
 * and `extTrackerType` are kept; the ATG field lists and authentication info
 * are dropped.
 */
export async function getExternalTrackerInfo(
  token: string,
  baseUrl: string,
  project?: string,
): Promise<ExternalTrackerInfo> {
  const result = await qmetryRequest<Record<string, unknown>>({
    method: "GET",
    path: QMETRY_PATHS.PROJECT.EXTERNAL_TRACKER_INFO,
    token,
    baseUrl: baseUrl || QMETRY_DEFAULTS.BASE_URL,
    project: project || QMETRY_DEFAULTS.PROJECT_KEY,
  });
  const info = isPlainObject(result) ? result : {};
  return {
    isExtTrackerConfigured: info.isExtTrackerConfigured,
    extTrackerType: info.extTrackerType,
  };
}

/**
 * Handler of 'Fetch QMetry Project Info'. Returns the application context
 * sections (`projectInfo`, `clientConfigInfo`, `userInfo`, `modules`,
 * `tcRunTimer`) with PROJECT_FIELDS_TO_OMIT removed from each, plus the
 * project's `isExtTrackerConfigured` / `extTrackerType` and the user's date
 * format (`dateTimeFormatID`, `dateTimeFormatNew`).
 *
 * @param token - QMetry API authentication token
 * @param baseUrl - QMetry instance base URL (defaults to configured URL)
 * @param project - Project key, or "default" for the project selected in QMetry
 */
export async function getProjectInfo(
  token: string,
  baseUrl: string,
  project?: string,
): Promise<Record<string, unknown>> {
  const [context, tracker] = await Promise.all([
    getApplicationContext(token, baseUrl, project),
    getExternalTrackerInfo(token, baseUrl, project),
  ]);
  const userInfo = isPlainObject(context.userInfo) ? context.userInfo : {};
  return {
    ...omitProjectFields(context),
    isExtTrackerConfigured: tracker.isExtTrackerConfigured,
    extTrackerType: tracker.extTrackerType,
    dateTimeFormatID: userInfo.dateTimeFormatID,
    dateTimeFormatNew: QMETRY_DATE_TIME_FORMATS,
  };
}

/**
 * Works out which project a project context (see `getProjectContext`) is for:
 * its `projectKey`, `currentProjectId` and `currentProjectName`. Without a
 * `projectKey`, an explicitly requested key is used, otherwise the key is
 * left out.
 */
export function resolveProjectFromInfo(
  info: Record<string, unknown>,
  requestedKey: string | undefined,
): ResolvedProject {
  const explicit =
    !!requestedKey && requestedKey !== QMETRY_DEFAULTS.PROJECT_KEY;
  const id = info.currentProjectId as number | string | undefined;
  const name =
    typeof info.currentProjectName === "string"
      ? info.currentProjectName
      : undefined;
  const key =
    typeof info.projectKey === "string" && info.projectKey
      ? info.projectKey
      : explicit
        ? requestedKey
        : undefined;
  return {
    ...(key ? { key } : {}),
    ...(id !== undefined ? { id } : {}),
    ...(name ? { name } : {}),
    source: explicit ? "explicit" : "qmetry-selected",
  };
}

/** Execution status fields that carry no information for the caller. */
const EXECUTION_STATUS_FIELDS_TO_OMIT = new Set([
  "execStatusManagementID",
  "isAutoStopTimer",
  "isAllowSuccessorExecution",
  "isAutoPropagateStatus",
  "defaultRunStatus",
  "color",
  "statusIcon",
  "projectID",
]);

/**
 * Fetches the execution (run) statuses available to the API key's user:
 * `getrolerights` gives the user's `roleID`, then `execution/list` returns the
 * statuses for that role. Each status keeps `id` (QMetry's
 * `execStatusManagementID`, the run status ID other tools take), `name`,
 * `displayName`, `priority`, `defaultPriority`, `defaultRunName`,
 * `isArchived`, `isMasterStatus` and `isDefault`; icons, colors and timer
 * flags are dropped.
 */
export async function getExecutionStatuses(
  token: string,
  baseUrl: string,
  project: string | undefined,
  _payload: Record<string, unknown> = {},
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const rights = await qmetryRequest<Record<string, unknown>>({
    method: "GET",
    path: QMETRY_PATHS.PROJECT.GET_ROLE_RIGHTS,
    token,
    baseUrl: resolvedBaseUrl,
    project: resolvedProject,
  });
  const roleID = isPlainObject(rights) ? rights.roleID : undefined;
  if (
    (typeof roleID !== "number" && typeof roleID !== "string") ||
    roleID === ""
  ) {
    throw new ToolError(
      "[getExecutionStatuses] Could not determine the user's roleID from QMetry's role rights.",
    );
  }

  const statuses = await qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.PROJECT.EXECUTION_STATUS_LIST,
    token,
    baseUrl: resolvedBaseUrl,
    project: resolvedProject,
    body: { roleID },
  });
  if (!Array.isArray(statuses)) return statuses;

  return statuses.map((status) => {
    if (!isPlainObject(status)) return status;
    const rest = Object.fromEntries(
      Object.entries(status).filter(
        ([key]) => !EXECUTION_STATUS_FIELDS_TO_OMIT.has(key),
      ),
    );
    return { id: status.execStatusManagementID, ...rest };
  });
}

/**
 * Fetches every custom list of the project with its values
 * (`/rest/api/1/project/listfieldvalues`): system lists such as priority,
 * testCaseState and issueType, user-defined lists, and the project's user
 * roster under `user`. Each value is `{ id, name, uniqueLabel, isArchived }`
 * (some lists add `description`, `igConfigurationID` or `trackerListId`).
 */
export async function getCustomLists(
  token: string,
  baseUrl: string,
  project: string | undefined,
  _payload: Record<string, unknown> = {},
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  return qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.PROJECT.LIST_WITH_VALUES,
    token,
    baseUrl: resolvedBaseUrl,
    project: resolvedProject,
    body: {},
  });
}

/** Edit distance, used to rank "did you mean" project suggestions. */
function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        prev + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      prev = tmp;
    }
  }
  return row[b.length];
}

const MAX_PROJECT_SUGGESTIONS = 3;
const PROJECT_LIST_PAGE_SIZE = 100;
const PROJECT_LIST_MAX_PAGES = 5;

/**
 * Ranks the projects whose key or name is closest to `wanted`: exact
 * case-insensitive key or name first, then prefix matches, then by edit
 * distance on the key. Projects that are clearly unrelated are dropped.
 */
export function rankProjectSuggestions(
  wanted: string,
  projects: ProjectSummary[],
): ProjectSummary[] {
  const w = wanted.trim().toLowerCase();
  if (!w) return [];
  const scored = projects.map((p) => {
    const key = p.key.toLowerCase();
    const name = (p.name ?? "").toLowerCase();
    let score: number;
    if (key === w || name === w) score = 0;
    else if (key.startsWith(w) || w.startsWith(key) || name.startsWith(w))
      score = 1;
    else score = 2 + editDistance(w, key);
    return { p, score };
  });
  const limit = 2 + Math.max(1, Math.floor(w.length / 2));
  return scored
    .filter((s) => s.score <= limit)
    .sort((a, b) => a.score - b.score)
    .slice(0, MAX_PROJECT_SUGGESTIONS)
    .map((s) => s.p);
}

/**
 * Best-effort lookup of the projects closest to an invalid project key, for a
 * "did you mean" hint. Reads the active (non-archived) project list; returns
 * an empty list if that lookup fails.
 */
export async function suggestProjects(
  token: string,
  baseUrl: string,
  wanted: string,
): Promise<ProjectSummary[]> {
  try {
    const projects: ProjectSummary[] = [];
    let seen = 0;
    for (let page = 1; page <= PROJECT_LIST_MAX_PAGES; page++) {
      const result = (await getProjects(token, baseUrl, undefined, {
        params: { showArchive: false },
        start: (page - 1) * PROJECT_LIST_PAGE_SIZE,
        page,
        limit: PROJECT_LIST_PAGE_SIZE,
        filter: "[]",
      })) as { data?: unknown[]; total?: number } | undefined;
      const data = Array.isArray(result?.data) ? result.data : [];
      seen += data.length;
      for (const item of data) {
        const summary = toProjectSummary(item);
        if (summary) projects.push(summary);
      }
      const total = result?.total;
      if (
        data.length < PROJECT_LIST_PAGE_SIZE ||
        (typeof total === "number" && seen >= total)
      ) {
        break;
      }
    }
    return rankProjectSuggestions(wanted, projects);
  } catch {
    return [];
  }
}

/**
 * Fetches a List of projects.
 */
export async function getProjects(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: FetchProjectsPayload,
) {
  const body: FetchProjectsPayload = {
    ...DEFAULT_FETCH_PROJECTS_PAYLOAD,
    ...payload,
  };

  const result = await qmetryRequest<{
    data: Record<string, unknown>[];
    total: number;
  }>({
    method: "POST",
    path: QMETRY_PATHS.PROJECT.GET_PROJECTS,
    token,
    baseUrl: baseUrl || QMETRY_DEFAULTS.BASE_URL,
    project: project || QMETRY_DEFAULTS.PROJECT_KEY,
    body,
  });

  if (result && Array.isArray(result.data)) {
    return {
      ...result,
      data: result.data.map((item) =>
        Object.fromEntries(
          Object.entries(item).filter(
            ([key]) => !PROJECT_LIST_FIELDS_TO_OMIT.has(key),
          ),
        ),
      ),
    };
  }

  return result;
}

/** One page of a cursor-paged `/rest/api/1/<entity>/search` endpoint. */
interface SearchPage<Row = unknown> {
  data?: Row[];
  /** All matches, not only this page. */
  total?: number;
  pagination?: { hasMore?: boolean; next?: string | null };
}

type SearchPayload =
  | FetchReleasesPayload
  | CycleSearchPayload
  | FetchBuildsPayload
  | FetchPlatformsPayload;

/**
 * Requests one page of a search endpoint.
 *
 * With `next` only the cursor and `limit` are sent: the cursor already carries
 * the first page's filter, sort and fields, and QMetry ignores them otherwise.
 */
function searchPage<Row>(
  path: string,
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: SearchPayload,
) {
  return qmetryRequest<SearchPage<Row>>({
    method: "POST",
    path,
    token,
    baseUrl: baseUrl || QMETRY_DEFAULTS.BASE_URL,
    project: project || QMETRY_DEFAULTS.PROJECT_KEY,
    body: payload.next ? { next: payload.next, limit: payload.limit } : payload,
  });
}

/** Fetches one page of the project's releases. */
export async function getReleases(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: FetchReleasesPayload,
) {
  return searchPage(
    QMETRY_PATHS.PROJECT.GET_RELEASES,
    token,
    baseUrl,
    project,
    {
      ...DEFAULT_FETCH_RELEASES_PAYLOAD,
      ...payload,
    },
  );
}

/** Most release IDs one `cycle/search` accepts, and the largest page. */
const MAX_SEARCH_RELEASES = 500;

/**
 * Finds the IDs of the releases to search for cycles, as `cycle/search` needs
 * them. `name` keeps the release with exactly that name (ignoring case), or
 * else every release whose name contains it. Active cycles only exist in active
 * releases, so archived releases are looked up only with `includeArchived`.
 * @throws If more releases are found than one `cycle/search` accepts.
 */
async function findReleaseIds(
  token: string,
  baseUrl: string,
  project: string | undefined,
  name: string | undefined,
  includeArchived: boolean,
): Promise<number[]> {
  const search = (filter: FetchReleasesPayload["filter"]) =>
    searchPage<{ releaseId: number; name: string }>(
      QMETRY_PATHS.PROJECT.GET_RELEASES,
      token,
      baseUrl,
      project,
      {
        limit: MAX_SEARCH_RELEASES,
        fields: ["releaseId", "name"],
        ...(filter ? { filter } : {}),
      },
    );

  // Without isArchived QMetry returns active releases only, and with it
  // archived ones only, so both take two requests.
  const pages = await Promise.all([
    search(name ? { name } : undefined),
    ...(includeArchived
      ? [search({ ...(name ? { name } : {}), isArchived: true })]
      : []),
  ]);

  const releases = pages.flatMap((page) => page?.data ?? []);
  const total = pages.reduce(
    (sum, page) => sum + (page?.total ?? page?.data?.length ?? 0),
    0,
  );
  if (total > MAX_SEARCH_RELEASES) {
    throw new ToolError(
      `[getCycles] ${total} releases match, but QMetry can search the cycles of at most ${MAX_SEARCH_RELEASES} releases at once. ` +
        "Narrow it down with a more specific 'releaseName', or pass 'releaseId'.",
    );
  }

  const wanted = name?.toLowerCase();
  const exact = wanted
    ? releases.filter((release) => release.name?.toLowerCase() === wanted)
    : [];
  return (exact.length > 0 ? exact : releases).map(
    (release) => release.releaseId,
  );
}

const ARCHIVED_NOT_SEARCHED =
  "If the user may mean an archived one, call again with filter.isArchived: true.";

/**
 * Fetches one page of cycles.
 *
 * `cycle/search` needs release IDs. When the caller has none, they are looked
 * up first, by `releaseName` or else for the whole project. An empty first page
 * gets a `_note` when archived cycles were left out, because QMetry answers an
 * archived release with a plain empty list.
 */
export async function getCycles(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: FetchCyclesPayload,
) {
  const { releaseName, ...search } = payload;
  const limit = search.limit ?? DEFAULT_PAGINATION.limit;
  const searchCycles = (body: CycleSearchPayload) =>
    searchPage(QMETRY_PATHS.PROJECT.GET_CYCLES, token, baseUrl, project, body);

  if (search.next) return searchCycles({ next: search.next, limit });

  if (search.releaseId !== undefined && releaseName !== undefined) {
    throw new ToolError(
      "[getCycles] Pass either 'releaseId' or 'releaseName', not both.",
    );
  }

  const isArchived = search.filter?.isArchived;
  const name = releaseName?.trim();
  const releaseId =
    search.releaseId ??
    (await findReleaseIds(token, baseUrl, project, name, isArchived === true));

  if (Array.isArray(releaseId) && releaseId.length === 0) {
    const named = name ? ` matches the name '${name}'` : " exists";
    return {
      data: [],
      total: 0,
      pagination: { hasMore: false, next: null },
      _note:
        isArchived === true
          ? `No active or archived release${named} in this project. List the releases with 'Fetch Releases'.`
          : `No active release${named} in this project. Archived releases were not searched. ${ARCHIVED_NOT_SEARCHED}`,
    };
  }

  const page = await searchCycles({
    ...search,
    releaseId,
    limit,
    fields: search.fields?.length ? search.fields : DEFAULT_CYCLE_FIELDS,
  });

  if (isArchived === undefined && page?.data?.length === 0) {
    return {
      ...page,
      _note:
        "No active cycle matches. Archived cycles were not searched, and an archived release has only archived cycles. " +
        ARCHIVED_NOT_SEARCHED,
    };
  }
  return page;
}

/** Fetches one page of the project's builds. */
export async function getBuilds(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: FetchBuildsPayload,
) {
  return searchPage(QMETRY_PATHS.PROJECT.GET_BUILD, token, baseUrl, project, {
    ...DEFAULT_FETCH_BUILD_PAYLOAD,
    ...payload,
  });
}

/** Fetches one page of the project's platforms. */
export async function getPlatforms(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: FetchPlatformsPayload,
) {
  return searchPage(
    QMETRY_PATHS.PROJECT.GET_PLATFORMS,
    token,
    baseUrl,
    project,
    { ...DEFAULT_FETCH_PLATFORMS_PAYLOAD, ...payload },
  );
}

/**
 * Fetches the hourly and daily Open API call quota status for the account.
 * Calls to this endpoint do not count toward the quota.
 */
export async function getApiQuotaStatus(
  token: string,
  baseUrl: string,
  project: string | undefined,
  _payload: Record<string, unknown> = {},
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  return qmetryRequest({
    method: "GET",
    path: QMETRY_PATHS.PROJECT.GET_API_QUOTA_STATUS,
    token,
    baseUrl: resolvedBaseUrl,
    project: resolvedProject,
    // The quota endpoint expects the literal "default" scope, not a numeric project scope.
    extraHeaders: {
      scope: "default",
      "Content-Type": "application/json",
    },
  });
}

/**
 * Creates a new release in QMetry with optional cycle
 *
 * @param token - QMetry API authentication token
 * @param baseUrl - QMetry instance base URL
 * @param project - Project key
 * @param payload - Release and cycle data
 * @returns Promise resolving to the created release information
 */
export async function createRelease(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: CreateReleasePayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const body: CreateReleasePayload = {
    ...DEFAULT_CREATE_RELEASE_PAYLOAD,
    ...payload,
  };

  if (typeof body.release.name !== "string") {
    throw new ToolError(
      "[createRelease] Missing or invalid required parameter: 'release.name'.",
    );
  }
  if (body.cycle && typeof body.cycle.name !== "string") {
    throw new ToolError(
      "[createRelease] Missing or invalid required parameter: 'cycle.name'.",
    );
  }

  return qmetryRequest({
    method: "POST",
    path: QMETRY_PATHS.PROJECT.CREATE_RELEASE,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
}

/**
 * Creates a new cycle within an existing release in QMetry
 *
 * @param token - QMetry API authentication token
 * @param baseUrl - QMetry instance base URL
 * @param project - Project key
 * @param payload - Cycle data including releaseID
 * @returns Promise resolving to the created cycle information
 */
export async function createCycle(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: CreateCyclePayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const body: CreateCyclePayload = {
    ...DEFAULT_CREATE_CYCLE_PAYLOAD.cycle,
    ...payload,
  };

  if (typeof body.cycle.name !== "string") {
    throw new ToolError(
      "[createCycle] Missing or invalid required parameter: 'cycle.name'.",
    );
  }
  if (typeof body.cycle.releaseID !== "number") {
    throw new ToolError(
      "[createCycle] Missing or invalid required parameter: 'cycle.releaseID'.",
    );
  }

  return qmetryRequest({
    method: "POST",
    path: QMETRY_PATHS.PROJECT.CREATE_CYCLE,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
}

const UPDATE_CYCLE_FIELDS = ["name", "startDate", "targetDate"] as const;

/**
 * Updates an existing cycle in QMetry
 * @param token - QMetry API token
 * @param baseUrl - QMetry base URL
 * @param project - Project key
 * @param payload - Cycle data including buildID and releaseID for identification
 * @returns Promise resolving to the updated cycle information
 */
export async function updateCycle(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: UpdateCyclePayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const cycle = payload?.cycle;
  if (!cycle || typeof cycle !== "object") {
    throw new ToolError(
      "[updateCycle] Missing or invalid required parameter: 'cycle'.",
    );
  }
  if (typeof cycle.buildID !== "number") {
    throw new ToolError(
      "[updateCycle] Missing or invalid required parameter: 'cycle.buildID'.",
    );
  }
  if (typeof cycle.releaseID !== "number") {
    throw new ToolError(
      "[updateCycle] Missing or invalid required parameter: 'cycle.releaseID'.",
    );
  }
  if (!UPDATE_CYCLE_FIELDS.some((f) => cycle[f] !== undefined)) {
    throw new ToolError(
      "[updateCycle] At least one of 'cycle.name', 'cycle.startDate' or 'cycle.targetDate' must be provided.",
    );
  }
  if (cycle.name !== undefined && cycle.name.trim() === "") {
    throw new ToolError(
      "[updateCycle] Invalid parameter: 'cycle.name' must not be empty.",
    );
  }

  return qmetryRequest({
    method: "PUT",
    path: QMETRY_PATHS.PROJECT.UPDATE_CYCLE,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body: payload,
  });
}

const UPDATE_RELEASE_FIELDS = [
  "name",
  "description",
  "startDate",
  "targetDate",
] as const;

/**
 * Updates an existing release in QMetry
 * @param token - QMetry API token
 * @param baseUrl - QMetry base URL
 * @param project - Project key
 * @param payload - Release data with its releaseID, plus the projectID the server fills from projectKey
 * @returns Promise resolving to the updated release information
 */
export async function updateRelease(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: UpdateReleasePayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const release = payload?.release;
  if (!release || typeof release !== "object") {
    throw new ToolError(
      "[updateRelease] Missing or invalid required parameter: 'release'.",
    );
  }
  if (typeof release.projectID !== "number") {
    throw new ToolError(
      "[updateRelease] Missing or invalid required parameter: 'release.projectID'.",
    );
  }
  if (typeof release.releaseID !== "number") {
    throw new ToolError(
      "[updateRelease] Missing or invalid required parameter: 'release.releaseID'.",
    );
  }
  if (!UPDATE_RELEASE_FIELDS.some((f) => release[f] !== undefined)) {
    throw new ToolError(
      "[updateRelease] At least one of 'release.name', 'release.description', 'release.startDate' or 'release.targetDate' must be provided.",
    );
  }
  if (release.name !== undefined && release.name.trim() === "") {
    throw new ToolError(
      "[updateRelease] Invalid parameter: 'release.name' must not be empty.",
    );
  }

  return qmetryRequest({
    method: "PUT",
    path: QMETRY_PATHS.PROJECT.UPDATE_RELEASE,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body: payload,
  });
}
