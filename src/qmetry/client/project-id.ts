import { createHmac } from "node:crypto";
import { CacheService } from "../../common/cache";
import { QMetryToolsHandlers } from "../config/constants";

/**
 * Tools whose request needs the numeric project ID, mapped to the argument
 * that carries it (a dotted path for a nested one). The server fills it with
 * the ID of the call's `projectKey` and replaces any other value, so the key
 * and the ID can never name different projects.
 *
 * To add a tool: add its line here and leave the ID out of its input schema.
 */
export const PROJECT_ID_FIELD: Partial<Record<string, string>> = {
  [QMetryToolsHandlers.CREATE_RELEASE]: "release.projectID",
  [QMetryToolsHandlers.UPDATE_RELEASE]: "release.projectID",
  [QMetryToolsHandlers.CREATE_CYCLE]: "cycle.projectID",
  [QMetryToolsHandlers.LINK_RELEASE_CYCLE_WITH_REQUIREMENT]:
    "destinationProjectId",
  [QMetryToolsHandlers.LINK_RELEASE_CYCLE_WITH_TESTCASE]:
    "destinationProjectId",
  [QMetryToolsHandlers.FETCH_TEST_CASES]: "projectId",
  [QMetryToolsHandlers.FETCH_REQUIREMENTS]: "projectId",
  [QMetryToolsHandlers.FETCH_ISSUES]: "projectId",
  [QMetryToolsHandlers.FETCH_TEST_SUITES]: "projectId",
  [QMetryToolsHandlers.FETCH_GATE_CONFIGURATION]: "projectId",
  [QMetryToolsHandlers.EXECUTE_GATE_REPORT]: "projectId",
};

/** A project's key and numeric ID, both taken from one QMetry response. */
export interface ProjectIdentity {
  key: string;
  id: number;
}

// The projects looked up so far, kept for the life of the process: on the
// 2026-07-28 HTTP transport every request gets a fresh client instance, so the
// client itself cannot hold them. This is not a "current project": every call
// still names its own, and an entry only saves looking up an ID that QMetry
// never changes. Losing one costs a request.
//
// Built lazily so it reads CACHE_ENABLED and CACHE_TTL when first needed.
let sharedCache: CacheService | undefined;
function getSharedCache(): CacheService {
  sharedCache ??= new CacheService();
  return sharedCache;
}

/**
 * Two accounts can use the same project key for different projects, and the
 * cloud ones share a base URL, so the key covers the URL and the credential
 * too. Hashed, so the credential is not kept in the cache.
 */
function cacheKey(token: string, baseUrl: string, projectKey: string): string {
  return createHmac("sha256", "qmetry-project-id")
    .update(JSON.stringify([baseUrl, token, projectKey]))
    .digest("hex");
}

/**
 * Reads the project's key and ID from a project context (see
 * `getProjectContext`). Returns undefined when it holds no usable ID.
 */
export function readProjectIdentity(
  info: Record<string, unknown>,
  requestedKey: string,
): ProjectIdentity | undefined {
  const id = Number(info.currentProjectId);
  if (!Number.isSafeInteger(id) || id <= 0) return undefined;
  const key =
    typeof info.projectKey === "string" && info.projectKey
      ? info.projectKey
      : requestedKey;
  return { key, id };
}

/**
 * The key of the project a project context is for, when that is not the
 * project that was asked for; otherwise undefined. QMetry's `project` header
 * also takes a project's name or ID, so those count as the same project.
 */
export function findOtherProject(
  info: Record<string, unknown>,
  requestedKey: string,
): string | undefined {
  const { projectKey, currentProjectName, currentProjectId } = info;
  if (typeof projectKey !== "string" || !projectKey) return undefined;
  const requested = requestedKey.toLowerCase();
  return [projectKey, currentProjectName, currentProjectId].some(
    (value) => String(value).toLowerCase() === requested,
  )
    ? undefined
    : projectKey;
}

/** The key and ID already looked up for this account's project, if any. */
export function recallProject(
  token: string,
  baseUrl: string,
  projectKey: string,
): ProjectIdentity | undefined {
  return getSharedCache().get<ProjectIdentity>(
    cacheKey(token, baseUrl, projectKey),
  );
}

/** Keeps a looked-up project's key and ID for later calls of this account. */
export function rememberProject(
  token: string,
  baseUrl: string,
  projectKey: string,
  project: ProjectIdentity,
): void {
  getSharedCache().set(cacheKey(token, baseUrl, projectKey), project);
}

/** Sets the project ID at a PROJECT_ID_FIELD path of a tool's arguments. */
export function setProjectId(
  args: Record<string, any>,
  path: string,
  id: number,
): void {
  const parents = path.split(".");
  const field = parents.pop() as string;
  const target = parents.reduce<any>((node, name) => node?.[name], args);
  if (target && typeof target === "object") target[field] = id;
}
