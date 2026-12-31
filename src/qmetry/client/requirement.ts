import { ToolError } from "../../common/tools";
import { QMETRY_PATHS } from "../config/rest-endpoints";
import { DEFAULT_PAGINATION } from "../types/common";
import {
  type CreateRequirementPayload,
  DEFAULT_CREATE_REQUIREMENT_PAYLOAD,
  DEFAULT_FETCH_REQUIREMENT_DETAILS_PAYLOAD,
  DEFAULT_FETCH_REQUIREMENTS_LINKED_TO_TESTCASE_PAYLOAD,
  DEFAULT_REQUIREMENT_FIELDS,
  DEFAULT_UPDATE_REQUIREMENT_PAYLOAD,
  type FetchRequirementDetailsPayload,
  type FetchRequirementsLinkedToTestCasePayload,
  type FetchRequirementsPayload,
  type LinkReleaseCycleWithRequirementPayload,
  type UpdateRequirementPayload,
} from "../types/requirements";
import { qmetryRequest } from "./api/client-api";
import {
  assertModuleNotIntegrated,
  type QMetryCallContext,
} from "./integration-gate";
import { buildReleaseCycleScopeBody } from "./release-cycle-scope";
import { fetchUdfLayout } from "./udf";
import { omitListUiMetadata, resolveDefaults, systemDateFilter } from "./utils";

/**
 * Create a requirement.
 * Internal (QMetry-native) requirements only.
 * @param context - optional; `udfLayout` is the RQ "ADD" layout client.ts already
 *   fetched for this call (reused instead of fetched again); `projectInfo` is the
 *   project context + tracker flags reused by the integration gate.
 * @throws If `name` is missing/invalid, or if the Requirement module is synced with Jira/Azure.
 */
export async function createRequirement(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: CreateRequirementPayload,
  context?: QMetryCallContext,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const { udfFields, ...restPayload } = payload as any;
  // Explicit top-level fields win over same-named udfFields keys (same order as the other domains).
  const body: CreateRequirementPayload = {
    ...DEFAULT_CREATE_REQUIREMENT_PAYLOAD,
    ...(udfFields ?? {}),
    ...restPayload,
  };

  if (typeof body.name !== "string" || body.name.trim() === "") {
    throw new ToolError(
      "[createRequirement] Missing or invalid required parameter: 'name'.",
    );
  }

  await assertModuleNotIntegrated(
    token,
    resolvedBaseUrl,
    resolvedProject,
    "RQ",
    "createRequirement",
    "created",
    context,
  );

  // Pre-flight (best-effort): use the requirement UDF layout to (1) fill configured
  // UDF defaults the caller left empty and (2) stop before creating when a mandatory
  // UDF still has no value, so the user can be asked for it. Only UDFs are handled:
  // their layout names are the payload keys, which is not guaranteed for system fields.
  // Reuses the layout client.ts already fetched for this call; fetches only when none was passed.
  try {
    const layout =
      context?.udfLayout ??
      (await fetchUdfLayout(token, resolvedBaseUrl, resolvedProject, {
        entityType: "RQ",
        pageName: "ADD",
      }));
    const systemFieldNames = new Set(
      (layout.systemFields ?? []).map((f: any) => f.name),
    );

    for (const [fieldName, defaultValue] of Object.entries(
      layout.defaultValues ?? {},
    )) {
      if (systemFieldNames.has(fieldName)) continue;
      if (body[fieldName] !== undefined && body[fieldName] !== null) continue;
      body[fieldName] = defaultValue;
    }

    const missing = (layout.fields ?? [])
      .filter((f: any) => f.isMandatory)
      .filter((f: any) => {
        const val = body[f.name];
        return (
          val === undefined ||
          val === null ||
          val === "" ||
          (Array.isArray(val) && val.length === 0)
        );
      })
      .map((f: any) => f.label ?? f.name);
    if (missing.length > 0) {
      throw new ToolError(
        `[createRequirement] Missing mandatory fields: ${missing.join(", ")}. ` +
          "No requirement was created. Ask the user to provide values for these fields, then retry.",
      );
    }
  } catch (err: any) {
    // Re-throw our own mandatory-field error; swallow layout-fetch failures.
    if (err?.message?.startsWith("[createRequirement]")) throw err;
  }

  return qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.REQUIREMENT.CREATE_UPDATE_RQ,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
}

/**
 * Update a requirement.
 * Internal (QMetry-native) requirements only.
 * @throws If `rqId` or `rqVersionId` are missing/invalid, or if the Requirement module is synced with Jira/Azure.
 */
export async function updateRequirement(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: UpdateRequirementPayload,
  context?: QMetryCallContext,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const { udfFields, ...restPayload } = payload as any;
  // Explicit top-level fields win over same-named udfFields keys (same order as the other domains).
  const body: UpdateRequirementPayload = {
    ...DEFAULT_UPDATE_REQUIREMENT_PAYLOAD,
    ...(udfFields ?? {}),
    ...restPayload,
  };

  if (typeof body.rqId !== "number") {
    throw new ToolError(
      "[updateRequirement] Missing or invalid required parameter: 'rqId'.",
    );
  }
  if (typeof body.rqVersionId !== "number") {
    throw new ToolError(
      "[updateRequirement] Missing or invalid required parameter: 'rqVersionId'.",
    );
  }

  await assertModuleNotIntegrated(
    token,
    resolvedBaseUrl,
    resolvedProject,
    "RQ",
    "updateRequirement",
    "updated",
    context,
  );

  return qmetryRequest<unknown>({
    method: "PUT",
    path: QMETRY_PATHS.REQUIREMENT.CREATE_UPDATE_RQ,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
}

/**
 * Builds the `filters` of `requirement/search`. Active requirements only unless
 * `isArchived` is given, and subfolders included unless told otherwise. Custom
 * fields come first, so one can never replace a standard filter.
 */
function buildRequirementFilters(
  filter: NonNullable<FetchRequirementsPayload["filter"]>,
) {
  const {
    customFields,
    createdDate,
    updatedDate,
    externalKey,
    includeSubFolders = true,
    ...standard
  } = filter;
  const inFolder =
    standard.folderId !== undefined || standard.folderPath !== undefined;
  return {
    ...customFields,
    isArchived: false,
    ...standard,
    // Unquoted, "TQM-21" finds every requirement whose key has the word "TQM".
    ...(externalKey ? { externalKey: `"${externalKey}"` } : {}),
    ...(inFolder ? { includeSubFolders } : {}),
    ...systemDateFilter("createdDate", createdDate),
    ...systemDateFilter("updatedDate", updatedDate),
  };
}

/**
 * Fetches one page of the project's requirements.
 *
 * As in `testcase/search`, the cursor in `next` carries the filters only, so
 * `projectId`, `limit` and `fields` are sent with every page.
 */
export async function fetchRequirements(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: FetchRequirementsPayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );
  const {
    projectId,
    next,
    filter = {},
    limit = DEFAULT_PAGINATION.limit,
    fields = DEFAULT_REQUIREMENT_FIELDS,
  } = payload;

  return qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.REQUIREMENT.GET_RQ_LIST,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body: {
      projectId,
      limit,
      fields,
      ...(next ? { next } : { filters: buildRequirementFilters(filter) }),
    },
  });
}

/**
 * Fetches requirement details by numeric ID.
 * @throws If `id` or `version` are missing/invalid.
 */
export async function fetchRequirementDetails(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: FetchRequirementDetailsPayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const body: FetchRequirementDetailsPayload = {
    ...DEFAULT_FETCH_REQUIREMENT_DETAILS_PAYLOAD,
    ...payload,
  };

  if (typeof body.id !== "number") {
    throw new ToolError(
      "[fetchRequirementDetails] Missing or invalid required parameter: 'id'.",
    );
  }
  if (typeof body.version !== "number") {
    throw new ToolError(
      "[fetchRequirementDetails] Missing or invalid required parameter: 'version'.",
    );
  }

  return qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.REQUIREMENT.GET_RQ_DETAILS,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
}

/**
 * Fetches requirements linked to a specific test case.
 * @throws If `tcID` is missing/invalid.
 */
export async function fetchRequirementsLinkedToTestCase(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: FetchRequirementsLinkedToTestCasePayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const body: FetchRequirementsLinkedToTestCasePayload = {
    ...DEFAULT_FETCH_REQUIREMENTS_LINKED_TO_TESTCASE_PAYLOAD,
    ...payload,
  };

  if (typeof body.tcID !== "number") {
    throw new ToolError(
      "[fetchRequirementsLinkedToTestCase] Missing or invalid required parameter: 'tcID'.",
    );
  }

  const result = await qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.REQUIREMENT.GET_RQ_LINKED_TO_TC,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
  return omitListUiMetadata(result);
}

/**
 * Links one or more releases (each with one or more of its cycles) to one or
 * more existing requirement versions. Every release/cycle in the mapping is
 * linked to every requirement. QMetry treats a cycle as a build, so cycle
 * errors come back as CO.INVALID_BUILD_ID.
 * @throws If a required ID is missing/invalid, a list is empty, or a
 * releaseId / rqId is repeated.
 */
export async function linkReleaseCycleWithRequirement(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: LinkReleaseCycleWithRequirementPayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const body = buildReleaseCycleScopeBody(
    "linkReleaseCycleWithRequirement",
    "RQ",
    payload,
    {
      field: "requirements",
      idField: "rqId",
      versionField: "rqVersionId",
      label: "Requirement",
    },
  );

  return qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.REQUIREMENT.LINK_RELEASE_CYCLE,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
}
