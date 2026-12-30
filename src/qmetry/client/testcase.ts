import { ToolError } from "../../common/tools";
import { QMETRY_PATHS } from "../config/rest-endpoints";
import { DEFAULT_PAGINATION } from "../types/common.js";
import {
  type CreateTestCasesPayload,
  DEFAULT_CREATE_TESTCASES_PAYLOAD,
  DEFAULT_FETCH_TESTCASE_DETAILS_PAYLOAD,
  DEFAULT_FETCH_TESTCASE_EXECUTIONS_PAYLOAD,
  DEFAULT_FETCH_TESTCASE_STEPS_PAYLOAD,
  DEFAULT_FETCH_TESTCASE_VERSION_DETAILS_PAYLOAD,
  DEFAULT_FETCH_TESTCASES_LINKED_TO_REQUIREMENT_PAYLOAD,
  DEFAULT_LINKED_REQUIREMENT_TO_TESTCASE_PAYLOAD,
  DEFAULT_TESTCASE_FIELDS,
  DEFAULT_UPDATE_TESTCASES_PAYLOAD,
  type FetchTestCaseDetailsPayload,
  type FetchTestCaseExecutionsPayload,
  type FetchTestCaseStepsPayload,
  type FetchTestCaseStepsWithUdfPayload,
  type FetchTestCasesLinkedToRequirementPayload,
  type FetchTestCasesPayload,
  type FetchTestCaseVersionDetailsPayload,
  type LinkReleaseCycleWithTestCasePayload,
  type LinkTestcaseToIssuesPayload,
  type linkRequirementToTestCasePayload,
  type UpdateTestCasesPayload,
} from "../types/testcase.js";
import { qmetryRequest } from "./api/client-api";
import { buildReleaseCycleScopeBody } from "./release-cycle-scope";
import { omitListUiMetadata, parseUdfJson, resolveDefaults } from "./utils";

/**
 * Create test cases.
 * @throws If `tcFolderID` or `name` are missing/invalid.
 */
export async function createTestCases(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: CreateTestCasesPayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const { udfFields, skipSteps, ...restPayload } = payload as any;
  const body: CreateTestCasesPayload = {
    ...DEFAULT_CREATE_TESTCASES_PAYLOAD,
    ...(udfFields ?? {}),
    ...restPayload,
  };

  if (typeof body.tcFolderID !== "string") {
    throw new ToolError(
      "[createTestCases] Missing or invalid required parameter: 'tcFolderID'.",
    );
  }
  if (typeof body.name !== "string") {
    throw new ToolError(
      "[createTestCases] Missing or invalid required parameter: 'name'.",
    );
  }
  if (!skipSteps && (!Array.isArray(body.steps) || body.steps.length === 0)) {
    throw new ToolError(
      "[createTestCases] Missing or invalid required parameter: 'steps' — must be a non-empty array. Generate steps from context if the user did not provide them.",
    );
  }
  if (skipSteps && Array.isArray(body.steps) && body.steps.length > 0) {
    throw new ToolError(
      "[createTestCases] Contradictory payload: 'skipSteps' is true but 'steps' contains entries. Remove the steps array or set skipSteps to false.",
    );
  }
  if (skipSteps) {
    delete body.steps;
  }

  return qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.TESTCASE.CREATE_UPDATE_TC,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
}

/**
 * Update test cases.
 * @throws If `tcID` or `tcVersionID` are missing/invalid.
 */
export async function updateTestCase(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: UpdateTestCasesPayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const { udfFields, ...restPayload } = payload as any;
  const body: UpdateTestCasesPayload = {
    ...DEFAULT_UPDATE_TESTCASES_PAYLOAD,
    ...(udfFields ?? {}),
    ...restPayload,
  };

  if (typeof body.tcID !== "number") {
    throw new ToolError(
      "[updateTestCase] Missing or invalid required parameter: 'tcID'.",
    );
  }
  if (typeof body.tcVersionID !== "number") {
    throw new ToolError(
      "[updateTestCase] Missing or invalid required parameter: 'tcVersionID'.",
    );
  }

  return qmetryRequest<unknown>({
    method: "PUT",
    path: QMETRY_PATHS.TESTCASE.CREATE_UPDATE_TC,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
}

/** The `<name>From` / `<name>To` filters QMetry takes for a system date. */
function systemDateFilter(
  name: "createdDate" | "updatedDate",
  date: string | { from?: string; to?: string } | undefined,
) {
  const { from, to } =
    typeof date === "string" ? { from: date, to: date } : (date ?? {});
  return {
    ...(from ? { [`${name}From`]: from } : {}),
    ...(to ? { [`${name}To`]: to } : {}),
  };
}

/** Converts the tool's `filter` to the `filters` of `testcase/search`. */
function buildTestCaseFilters(
  filter: NonNullable<FetchTestCasesPayload["filter"]>,
) {
  const {
    customFields,
    createdDate,
    updatedDate,
    includeSubFolders = true,
    ...standard
  } = filter;
  const inFolder =
    standard.folderId !== undefined || standard.folderPath !== undefined;
  return {
    ...customFields,
    // Without isArchived QMetry returns active and archived test cases.
    isArchived: false,
    ...standard,
    ...systemDateFilter("createdDate", createdDate),
    ...systemDateFilter("updatedDate", updatedDate),
    ...(inFolder ? { includeSubFolders } : {}),
  };
}

/**
 * Fetches one page of the project's test cases.
 *
 * Unlike the other search endpoints, the cursor in `next` carries the filters
 * only, so `projectId`, `limit` and `fields` are sent with every page.
 */
export async function fetchTestCases(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: FetchTestCasesPayload,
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
    fields = DEFAULT_TESTCASE_FIELDS,
  } = payload;

  return qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.TESTCASE.GET_TC_LIST,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body: {
      projectId,
      limit,
      fields,
      ...(next ? { next } : { filters: buildTestCaseFilters(filter) }),
    },
  });
}

/**
 * Fetches a test case details.
 * @throws If `tcID` is missing/invalid.
 */
export async function fetchTestCaseDetails(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: FetchTestCaseDetailsPayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const body: FetchTestCaseDetailsPayload = {
    ...DEFAULT_FETCH_TESTCASE_DETAILS_PAYLOAD,
    ...payload,
  };

  if (typeof body.tcID !== "number") {
    throw new ToolError(
      "[fetchTestCaseDetails] Missing or invalid required parameter: 'tcID'.",
    );
  }

  return qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.TESTCASE.GET_TC_DETAILS,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
}

/**
 * Fetches a test case details by version.
 * @throws If `id` is missing/invalid.
 */
export async function fetchTestCaseVersionDetails(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: FetchTestCaseVersionDetailsPayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const body: FetchTestCaseVersionDetailsPayload = {
    ...DEFAULT_FETCH_TESTCASE_VERSION_DETAILS_PAYLOAD,
    ...payload,
  };

  if (!body.id) {
    throw new ToolError(
      "[fetchTestCaseVersionDetails] Missing or invalid required parameter: 'id'.",
    );
  }
  if (typeof body.version !== "number") {
    throw new ToolError(
      "[fetchTestCaseVersionDetails] Missing or invalid required parameter: 'version'.",
    );
  }

  return qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.TESTCASE.GET_TC_DETAILS_BY_VERSION,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
}

/**
 * Fetches a test case steps.
 * @throws If `id` is missing/invalid.
 */
export async function fetchTestCaseSteps(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: FetchTestCaseStepsPayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const body: FetchTestCaseStepsPayload = {
    ...DEFAULT_FETCH_TESTCASE_STEPS_PAYLOAD,
    ...payload,
  };

  if (typeof body.id !== "number") {
    throw new ToolError(
      "[fetchTestCaseSteps] Missing or invalid required parameter: 'id'.",
    );
  }

  return qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.TESTCASE.GET_TC_STEPS,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
}

/**
 * Fetches test case steps with UDF field values via viewColumns endpoint.
 * @throws If `tcID` is missing/invalid.
 */
export async function fetchTestCaseStepsWithUdf(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: FetchTestCaseStepsWithUdfPayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  if (typeof payload.tcID !== "number") {
    throw new ToolError(
      "[fetchTestCaseStepsWithUdf] Missing or invalid required parameter: 'tcID'.",
    );
  }

  const body = {
    tcID: String(payload.tcID),
    limit: payload.limit ?? 30,
    start: payload.start ?? 0,
    page: payload.page ?? 1,
    version: payload.version ?? 1,
    gridName: payload.gridName ?? "TCSTEPLIST",
  };

  return qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.TESTCASE.GET_TC_STEPS_WITH_UDF,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
}

/**
 * Fetches test cases linked to a specific requirement.
 * @throws If `rqID` is missing/invalid.
 */
export async function fetchTestCasesLinkedToRequirement(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: FetchTestCasesLinkedToRequirementPayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const body: FetchTestCasesLinkedToRequirementPayload = {
    ...DEFAULT_FETCH_TESTCASES_LINKED_TO_REQUIREMENT_PAYLOAD,
    ...payload,
  };

  if (typeof body.rqID !== "number") {
    throw new ToolError(
      "[fetchTestCasesLinkedToRequirement] Missing or invalid required parameter: 'rqID'.",
    );
  }

  const result = await qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.TESTCASE.GET_TC_LINKED_TO_RQ,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
  return omitListUiMetadata(result);
}

/**
 * Fetches executions for a specific test case.
 * Also fetches UDF metadata (once, project-wide) to enrich each execution with
 * ALL available Test Run UDF fields, including fields with no value set (null).
 * @throws If `tcid` is missing/invalid.
 */
export async function fetchTestCaseExecutions(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: FetchTestCaseExecutionsPayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const body: FetchTestCaseExecutionsPayload = {
    ...DEFAULT_FETCH_TESTCASE_EXECUTIONS_PAYLOAD,
    ...payload,
  };

  if (typeof body.tcid !== "number") {
    throw new ToolError(
      "[fetchTestCaseExecutions] Missing or invalid required parameter: 'tcid'.",
    );
  }

  const result = await qmetryRequest<Record<string, any>>({
    method: "POST",
    path: QMETRY_PATHS.TESTCASE.GET_TC_EXECUTIONS,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });

  if (result.hasTcRunUdf === false) {
    const rows: any[] = result.data ?? [];
    return {
      ...result,
      data: rows.map((row: any) => {
        const { testCaseStatus: _tcs, testSuiteStatus: _tss, ...rest } = row;
        return rest;
      }),
      testRunUdfNote:
        "No Test Run UDFs are configured for this project. " +
        "The 'testRunUdfs' field will not be present in execution records. " +
        "To enable Test Run UDF features, a project administrator must define Test Run UDF fields in the project settings.",
    };
  }

  // Fetch UDF metadata once — field definitions are project-wide and identical across all executions
  let fieldDefs: Record<string, any> = {};
  try {
    const meta = await qmetryRequest<{
      qmUDF?: { TCR?: Record<string, any> };
    }>({
      method: "POST",
      path: QMETRY_PATHS.UDF.TEST_RUN_UDF_METADATA,
      token,
      project: resolvedProject,
      baseUrl: resolvedBaseUrl,
      body: { entityType: "TCR" },
    });
    fieldDefs = meta.qmUDF?.TCR ?? {};
  } catch {
    // metadata call is best-effort — proceed without enrichment
  }

  const hasMetadata = Object.keys(fieldDefs).length > 0;
  const rows: any[] = result.data ?? [];

  const enrichedData = rows.map((row: any) => {
    const rawUdfs = parseUdfJson(row.udfjson);

    let testRunUdfs: any;
    if (hasMetadata) {
      // Show ALL project-defined UDF fields; value is null when not set on this execution
      testRunUdfs = Object.values(fieldDefs).map((def: any) => {
        let value: unknown = Object.hasOwn(rawUdfs, def.name)
          ? rawUdfs[def.name]
          : null;
        // Strip HTML from rich text (LARGETEXT) field values
        if (typeof value === "string" && /<[^>]+>/.test(value)) {
          value = value
            .replace(/<[^>]*>/g, " ")
            .replace(/&(nbsp|amp|lt|gt|quot);/g, (_, entity) => {
              if (entity === "nbsp") return " ";
              if (entity === "amp") return "&";
              if (entity === "lt") return "<";
              if (entity === "gt") return ">";
              if (entity === "quot") return '"';
              return `&${entity};`;
            })
            .replace(/\s+/g, " ")
            .trim();
        }
        return {
          name: def.name as string,
          label: def.fieldLabel as string,
          fieldID: def.projectUserFieldID as number,
          fieldType: def.fieldTypeName as string,
          value,
        };
      });
    } else {
      // Fallback: metadata unavailable — parse udfjson keys directly
      testRunUdfs = Object.fromEntries(
        Object.entries(rawUdfs).map(([key, val]) => {
          if (typeof val === "string" && /<[^>]+>/.test(val)) {
            const text = val
              .replace(/<[^>]*>/g, " ")
              .replace(/&(nbsp|amp|lt|gt|quot);/g, (_, entity) => {
                if (entity === "nbsp") return " ";
                if (entity === "amp") return "&";
                if (entity === "lt") return "<";
                if (entity === "gt") return ">";
                if (entity === "quot") return '"';
                return `&${entity};`;
              })
              .replace(/\s+/g, " ")
              .trim();
            return [key, text];
          }
          return [key, val];
        }),
      );
    }

    const {
      udfjson: _udfjson,
      testCaseStatus: _tcs,
      testSuiteStatus: _tss,
      ...rest
    } = row;
    return { ...rest, testRunUdfs };
  });

  return {
    ...result,
    data: enrichedData,
  };
}

/**
 * Links a requirement to a test case.
 * @throws If `tcID` or `tcVersionID` or `rqVersionIds` are missing/invalid.
 */
export async function linkRequirementToTestCase(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: linkRequirementToTestCasePayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const body: linkRequirementToTestCasePayload = {
    ...DEFAULT_LINKED_REQUIREMENT_TO_TESTCASE_PAYLOAD,
    ...payload,
  };

  if (typeof body.tcID !== "string") {
    throw new ToolError(
      "[linkRequirementToTestCase] Missing or invalid required parameter: 'tcID'.",
    );
  }
  if (typeof body.tcVersionId !== "number") {
    throw new ToolError(
      "[linkRequirementToTestCase] Missing or invalid required parameter: 'tcVersionId'.",
    );
  }
  if (typeof body.rqVersionIds !== "string") {
    throw new ToolError(
      "[linkRequirementToTestCase] Missing or invalid required parameter: 'rqVersionIds'.",
    );
  }

  return qmetryRequest<unknown>({
    method: "PUT",
    path: QMETRY_PATHS.TESTCASE.LINKED_RQ_TO_TC,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
}

export async function linkTestcaseToIssues(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: LinkTestcaseToIssuesPayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const body: LinkTestcaseToIssuesPayload = { ...payload };

  if (typeof body.tcID !== "string" || body.tcID.trim() === "") {
    throw new ToolError(
      "[linkTestcaseToIssues] Missing or invalid required parameter: 'tcID'.",
    );
  }
  if (!Array.isArray(body.dfIDs) || body.dfIDs.length === 0) {
    throw new ToolError(
      "[linkTestcaseToIssues] Missing or invalid required parameter: 'dfIDs'.",
    );
  }

  return qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.TESTCASE.LINK_ISSUES_TO_TC,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
}

/**
 * Links one or more releases (each with one or more of its cycles) to one or
 * more existing test case versions. Every release/cycle in the mapping is
 * linked to every test case. QMetry treats a cycle as a build, so cycle
 * errors come back as CO.INVALID_BUILD_ID.
 * @throws If a required ID is missing/invalid, a list is empty, or a
 * releaseId / tcID is repeated.
 */
export async function linkReleaseCycleWithTestCase(
  token: string,
  baseUrl: string,
  project: string | undefined,
  payload: LinkReleaseCycleWithTestCasePayload,
) {
  const { resolvedBaseUrl, resolvedProject } = resolveDefaults(
    baseUrl,
    project,
  );

  const body = buildReleaseCycleScopeBody(
    "linkReleaseCycleWithTestCase",
    "TC",
    payload,
    {
      field: "testCases",
      idField: "tcID",
      versionField: "tcVersionID",
      label: "Test case",
    },
  );

  return qmetryRequest<unknown>({
    method: "POST",
    path: QMETRY_PATHS.TESTCASE.LINK_RELEASE_CYCLE,
    token,
    project: resolvedProject,
    baseUrl: resolvedBaseUrl,
    body,
  });
}
