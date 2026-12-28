import type {
  CallToolResult,
  ServerContext,
} from "@modelcontextprotocol/server";
import z from "zod";
import { getRequestHeader } from "../common/request-context";
import type { SmartBearMcpServer } from "../common/server";
import { ToolError } from "../common/tools";
import type {
  Client,
  GetInputFunction,
  RegisterToolsFunction,
} from "../common/types";
import { QMetryApiError } from "./client/api/error-handler";
import {
  autoResolveFolderIds,
  findAutoResolveConfig,
} from "./client/auto-resolve";
import {
  convertDateFields,
  extractDatetimePickerFieldNames,
  findDateFormat,
  normalizeDateFieldsInArgs,
  RELEASE_CYCLE_DATE_FIELDS,
  resolveProjectDateFormat,
} from "./client/date-utils";
import { QMETRY_HANDLER_MAP } from "./client/handlers";
import {
  assertModuleNotIntegratedSync,
  INTEGRATION_GATED_HANDLERS,
} from "./client/integration-gate";
import {
  applyFirstActiveState,
  applyLayoutDefaults,
} from "./client/layout-defaults";
import {
  type ExternalTrackerInfo,
  getExternalTrackerInfo,
  getProjectContext,
  type ResolvedProject,
  resolveProjectFromInfo,
  suggestProjects,
} from "./client/project";
import {
  findOtherProject,
  PROJECT_ID_FIELD,
  readProjectIdentity,
  recallProject,
  rememberProject,
  setProjectId,
} from "./client/project-id";
import { TOOLS } from "./client/tools/index";
import {
  fetchUdfLayout,
  type QMetryHandlerContext,
  type UdfLayout,
} from "./client/udf";
import {
  findMandatoryFieldsEmptiedByUpdate,
  mandatoryFieldsEmptyResult,
  UPDATE_MANDATORY_GUARD_ENTITIES,
} from "./client/update-preflight";
import { QMETRY_DEFAULTS, QMetryToolsHandlers } from "./config/constants";

/**
 * Handlers whose client function runs its own UDF-layout preflight (defaults +
 * mandatory check). They receive the "ADD" layout already fetched by the
 * date-normalization step as a 5th argument, so each call fetches it once.
 */
const LAYOUT_REUSING_HANDLERS: ReadonlySet<string> = new Set([
  QMetryToolsHandlers.CREATE_ISSUE,
  QMetryToolsHandlers.CREATE_REQUIREMENT,
]);

/**
 * Builds a single-text-block tool result. `isError: true` marks a failure the
 * model should act on (the common tool wrapper also records it as a failed
 * call); successful results omit the flag.
 */
function textResult(
  text: string,
  isError = false,
  project?: ResolvedProject,
): CallToolResult {
  return {
    content: [
      { type: "text", text },
      // Which project the call ran against, so the model (and the user) can
      // see it. Built from the call's projectKey, plus id/name when the call
      // fetched project info anyway; no extra request is made for it.
      ...(project
        ? [{ type: "text" as const, text: JSON.stringify({ project }) }]
        : []),
    ],
    ...(isError ? { isError: true } : {}),
  };
}

/**
 * Tools that may run without a projectKey. Every other tool acts inside one
 * project and must name it explicitly: the server never falls back to the
 * project selected in the QMetry UI ("default") for them.
 */
export const PROJECT_OPTIONAL_HANDLERS: ReadonlySet<string> = new Set([
  QMetryToolsHandlers.FETCH_PROJECTS,
  QMetryToolsHandlers.FETCH_PROJECT_INFO,
  QMetryToolsHandlers.FETCH_API_QUOTA_STATUS,
]);

export const PROJECT_KEY_REQUIRED_MESSAGE =
  "projectKey is required for this tool. If the user gave a project key, pass it. " +
  "For a project name, call 'Fetch QMetry list Projects' with a name filter and use the matching projectKey; " +
  "for a numeric project ID, page through 'Fetch QMetry list Projects' and use the projectKey of the row whose projectID matches. " +
  "If the user named no project, ask which one and offer the list from 'Fetch QMetry list Projects'. " +
  "'default' is not accepted.";

/** True when the value is a usable explicit project key. */
function isExplicitProjectKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.trim().toLowerCase() !== QMETRY_DEFAULTS.PROJECT_KEY
  );
}

/**
 * Whether calls to this tool must carry an explicit projectKey: every tool
 * outside PROJECT_OPTIONAL_HANDLERS.
 */
export function requiresProjectKey(handler: string): boolean {
  return !PROJECT_OPTIONAL_HANDLERS.has(handler);
}

/**
 * Returns the error message when a call that needs a project has no usable
 * projectKey (missing, blank or 'default'), otherwise undefined.
 */
export function missingProjectKeyMessage(
  handler: string,
  args: Record<string, unknown>,
): string | undefined {
  if (!requiresProjectKey(handler)) return undefined;
  return isExplicitProjectKey(args.projectKey)
    ? undefined
    : PROJECT_KEY_REQUIRED_MESSAGE;
}

/**
 * Handlers whose `startDate` / `targetDate` QMetry reads in the API key
 * user's date format, mapped to the body object that holds them. Callers send
 * ISO dates and the server converts them before the request.
 */
const RELEASE_CYCLE_DATE_ENTITY: Partial<Record<string, "release" | "cycle">> =
  {
    [QMetryToolsHandlers.CREATE_RELEASE]: "release",
    [QMetryToolsHandlers.UPDATE_RELEASE]: "release",
    [QMetryToolsHandlers.CREATE_CYCLE]: "cycle",
    [QMetryToolsHandlers.UPDATE_CYCLE]: "cycle",
  };

/** Inputs worth echoing in an error: keys, IDs and folder/view selectors. */
const ERROR_CONTEXT_NAMED_INPUTS = new Set([
  "projectKey",
  "resolvedProjectKey",
  "entityKey",
  "folderPath",
]);
const ERROR_CONTEXT_ID_INPUT = /(Id|ID|Ids|IDs)$/;
const SECRET_INPUT = /key|token|secret|password|auth/i;
const MAX_LISTED_VALUES = 10;
const MAX_VALUE_LENGTH = 100;

function formatInputValue(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    if (!value.every((v) => ["string", "number"].includes(typeof v))) {
      return undefined;
    }
    const shown = value.slice(0, MAX_LISTED_VALUES).join(", ");
    return `[${shown}${value.length > MAX_LISTED_VALUES ? ", …" : ""}]`;
  }
  if (typeof value === "string" || typeof value === "number") {
    const text = String(value);
    return text.length > MAX_VALUE_LENGTH
      ? `${text.slice(0, MAX_VALUE_LENGTH)}…`
      : text;
  }
  return undefined;
}

/**
 * Picks the tool inputs that identify what a failed call was about (project
 * key, entity/folder/view IDs) so the model can see which value was wrong.
 * Anything that looks like a credential is never included.
 */
export function pickErrorContextInputs(
  args: Record<string, unknown>,
): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const [name, value] of Object.entries(args)) {
    const relevant =
      ERROR_CONTEXT_NAMED_INPUTS.has(name) ||
      (ERROR_CONTEXT_ID_INPUT.test(name) && !SECRET_INPUT.test(name));
    if (!relevant) continue;
    const formatted = formatInputValue(value);
    if (formatted !== undefined) picked[name] = formatted;
  }
  return picked;
}

const ConfigurationSchema = z.object({
  api_key: z
    .string()
    .describe(
      "QMetry API key for authentication (not required when using OAuth)",
    ),
  base_url: z
    .string()
    .url()
    .optional()
    .describe(
      "Optional QMetry base URL for custom or region-specific endpoints",
    ),
});

export class QmetryClient implements Client {
  name = "QMetry";
  capabilityPrefix = "qmetry";
  configPrefix = "Qmetry";
  config = ConfigurationSchema;

  // Only `configure` writes these. Tool calls must not store state here: on the
  // 2026-07-28 HTTP transport every request gets a fresh client instance, so
  // per-call context (such as the project) always comes from the call's args.
  private token: string | undefined;
  private endpoint: string = QMETRY_DEFAULTS.BASE_URL;

  async configure(
    _server: SmartBearMcpServer,
    config: z.infer<typeof ConfigurationSchema>,
  ): Promise<void> {
    this.token = config.api_key;
    if (config.base_url) {
      this.endpoint = config.base_url;
    }
  }

  isConfigured(): boolean {
    return true;
  }

  getAuthToken(): string | null {
    try {
      return this.getToken();
    } catch {
      return null;
    }
  }

  getToken() {
    // 1. OAuth Bearer token (from authorization server)
    const contextToken = getRequestHeader("Authorization");
    if (contextToken) {
      const token = Array.isArray(contextToken)
        ? contextToken[0]
        : contextToken;
      if (token.startsWith("Bearer ")) {
        return token.substring(7);
      }
      return token;
    }

    if (!this.token) throw new ToolError("Client not configured");
    return this.token;
  }

  getBaseUrl() {
    return this.endpoint;
  }

  async registerTools(
    register: RegisterToolsFunction,
    _getInput: GetInputFunction,
  ): Promise<void> {
    const resolveContext = (args: Record<string, any>) => ({
      baseUrl: this.endpoint,
      projectKey: args.projectKey ?? QMETRY_DEFAULTS.PROJECT_KEY,
    });

    for (const tool of TOOLS) {
      const handlerFn = QMETRY_HANDLER_MAP[tool.handler];
      if (!handlerFn) {
        console.error(`⚠️ No handler mapped for ${tool.title}`);
        continue;
      }

      const toolName = `${this.capabilityPrefix}_${tool.title.replace(/\s+/g, "_").toLowerCase()}`;

      // Errors are not caught here, except to add the tool name and inputs to
      // a failed QMetry call. The common tool wrapper turns a ToolError
      // (expected failures: bad input, QMetry API errors) into an `isError`
      // result, and reports anything else to BugSnag as a bug.
      register(
        tool,
        async (args, _ctx: ServerContext): Promise<CallToolResult> => {
          const a = args as Record<string, any>;

          // Project-scoped tools must name their project: reject before any
          // QMetry request so nothing lands on the UI-selected project.
          const projectKeyProblem = missingProjectKeyMessage(tool.handler, a);
          if (projectKeyProblem) {
            throw new ToolError(projectKeyProblem);
          }
          if (typeof a.projectKey === "string") {
            a.projectKey = a.projectKey.trim();
          }
          const { baseUrl, projectKey } = resolveContext(a);
          const projectKeyRequired = requiresProjectKey(tool.handler);

          // Per-call project context. These are locals of this call only and
          // are discarded when it returns: nothing is stored on the client, so
          // the server stays stateless and every call names its own project.
          // Only the ID of a project already looked up is reused (project-id.ts).
          let projectInfo: Record<string, any> | undefined;
          let trackerInfo: ExternalTrackerInfo | undefined;
          let resolvedProject: ResolvedProject | undefined;
          // Fetches the project context (applicationContext) at most once per
          // call. The first response also tells us which project "default"
          // resolved to.
          const loadProjectInfo = async (): Promise<Record<string, any>> => {
            if (!projectInfo) {
              const info = (await getProjectContext(
                this.getToken(),
                baseUrl,
                projectKey,
              )) as Record<string, any>;
              if (projectKeyRequired) {
                // Later requests of this call use the key found here, so never
                // carry on with a project the caller did not name.
                const other = findOtherProject(info, projectKey);
                if (other) {
                  throw new ToolError(
                    `QMetry returned project '${other}' instead of '${projectKey}', so the call was stopped. ` +
                      "Check the project key with 'Fetch QMetry list Projects' and retry.",
                  );
                }
                const project = readProjectIdentity(info, projectKey);
                if (project) {
                  rememberProject(
                    this.getToken(),
                    baseUrl,
                    projectKey,
                    project,
                  );
                }
              }
              projectInfo = info;
              resolvedProject =
                resolveProjectFromInfo(projectInfo, projectKey) ?? undefined;
            }
            return projectInfo;
          };
          // Fetches the external tracker flags at most once per call.
          const loadTrackerInfo = async (): Promise<ExternalTrackerInfo> => {
            if (!trackerInfo) {
              trackerInfo =
                (await getExternalTrackerInfo(
                  this.getToken(),
                  baseUrl,
                  projectKey,
                )) ?? {};
            }
            return trackerInfo;
          };
          // Once the project context has resolved the project, later requests
          // in this call use its key, so a project switch in the QMetry UI
          // mid-call cannot split one call across two projects.
          const effectiveKey = (): string => resolvedProject?.key || projectKey;
          // Project shown in the result: what the project context resolved,
          // or else the explicit key of a project-scoped call (no extra request).
          const reportedProject = (): ResolvedProject | undefined =>
            resolvedProject ??
            (projectKeyRequired
              ? { key: projectKey, source: "explicit" }
              : undefined);

          const withToolContext = async (
            err: QMetryApiError,
            step?: string,
          ): Promise<QMetryApiError> => {
            const key = effectiveKey();
            let suggestion: string | undefined;
            let hint: string | undefined;
            if (err.isInvalidProject) {
              const matches =
                (await suggestProjects(this.getToken(), baseUrl, key)) ?? [];
              if (
                matches.some((p) => p.key.toLowerCase() === key.toLowerCase())
              ) {
                // The user can open this project, so the key is not the problem.
                hint =
                  `Project '${key}' is valid, so an ID in this call probably does not exist or belongs to another project. ` +
                  "Look the ID up again in this project.";
              } else if (matches.length > 0) {
                suggestion = matches
                  .map((p) => (p.name ? `${p.key} (${p.name})` : p.key))
                  .join(", ");
              }
            }
            return err.withContext({
              tool: toolName,
              inputs: pickErrorContextInputs({
                ...a,
                projectKey,
                ...(key !== projectKey ? { resolvedProjectKey: key } : {}),
              }),
              ...(step ? { step } : {}),
              ...(suggestion ? { suggestion } : {}),
              ...(hint ? { hint } : {}),
            });
          };

          // Integration gate for Issue/Requirement create and update: these
          // tools work on internal (QMetry-native) entities only. Runs first,
          // so a blocked call costs only the project context and tracker
          // requests (in parallel). If either fails here, the domain client
          // fetches them again and fails closed, so a write is never sent
          // without the check.
          const integrationGate = INTEGRATION_GATED_HANDLERS[tool.handler];
          let gateProjectInfo: Record<string, any> | undefined;
          if (integrationGate) {
            try {
              const [context, tracker] = await Promise.all([
                loadProjectInfo(),
                loadTrackerInfo(),
              ]);
              gateProjectInfo = { ...context, ...tracker };
            } catch {
              gateProjectInfo = undefined;
            }
            if (gateProjectInfo) {
              assertModuleNotIntegratedSync(
                gateProjectInfo,
                integrationGate.module,
                integrationGate.functionName,
                integrationGate.action,
              );
            }
          }

          // Root folder ID auto-resolution (tcFolderID, rqFolderId, tsFolderID, ...)
          const autoResolveConfig = findAutoResolveConfig(tool.handler);
          if (autoResolveConfig && !a[autoResolveConfig.folderIdField]) {
            const field = autoResolveConfig.folderIdField;
            let autoResolveInfo: any;
            try {
              autoResolveInfo = await loadProjectInfo();
            } catch (err) {
              if (err instanceof QMetryApiError) {
                throw await withToolContext(
                  err,
                  `auto-resolving '${field}' for ${autoResolveConfig.moduleName}; pass '${field}' explicitly to skip this lookup`,
                );
              }
              throw new ToolError(
                `Failed to auto-resolve '${field}' for ${autoResolveConfig.moduleName} in project ${projectKey}. ` +
                  `Pass '${field}' explicitly or check project access. ` +
                  `Error: ${err instanceof Error ? err.message : String(err)}`,
              );
            }

            Object.assign(
              a,
              autoResolveFolderIds(a, autoResolveInfo, autoResolveConfig),
            );
          }

          // UDF preflight for CREATE_TEST_CASE:
          // Auto-apply defaultValues, auto-set testCaseState, surface missing mandatory UDF fields,
          // and normalize DATETIMEPICKER values to the project's configured date format.
          // This removes the requirement for the LLM to pre-call Fetch UDF Layout.
          if (tool.handler === QMetryToolsHandlers.CREATE_TEST_CASE) {
            try {
              const projectInfoForDate = await loadProjectInfo();
              const layout = await fetchUdfLayout(
                this.getToken(),
                baseUrl,
                effectiveKey(),
                {
                  entityType: "TC",
                  pageName: "ADD",
                },
              );

              // Apply defaults for fields the LLM did not provide
              const defaults = applyLayoutDefaults(a, layout);

              // Normalize DATETIMEPICKER fields to project's configured date format
              const targetDateFormat =
                resolveProjectDateFormat(projectInfoForDate);
              const datetimePickers = extractDatetimePickerFieldNames(layout);
              normalizeDateFieldsInArgs(a, datetimePickers, targetDateFormat);

              // Auto-apply testCaseState default (first non-archived state)
              applyFirstActiveState(a, layout, "testCaseState");

              // Identify mandatory UDF fields still missing (no value, no default)
              const missingMandatory: Array<{
                name: string;
                label: string;
                fieldType: string;
              }> = [];
              for (const field of layout.fields ?? []) {
                if (field.isMandatory) {
                  const inUdfFields = field.name in a.udfFields;
                  const inArgs = field.name in a;
                  const hasDefault = field.name in defaults;
                  if (!inUdfFields && !inArgs && !hasDefault) {
                    missingMandatory.push({
                      name: field.name,
                      label: field.label,
                      fieldType: field.fieldTypeName,
                    });
                  }
                }
              }

              if (missingMandatory.length > 0) {
                return textResult(
                  JSON.stringify(
                    {
                      success: false,
                      code: "PREFLIGHT.MANDATORY_UDF_MISSING",
                      message: `Cannot create test case. The following mandatory UDF fields have no value and no configured default: ${missingMandatory.map((f) => `${f.label} (${f.fieldType})`).join(", ")}. Ask the user to provide values for these fields, then retry.`,
                      missingFields: missingMandatory,
                    },
                    null,
                    2,
                  ),
                  true,
                  reportedProject(),
                );
              }

              // Auto-apply stepDefaultValues to each step's UDF for fields not explicitly set
              const stepDefaults = layout.stepDefaultValues ?? {};
              if (
                Array.isArray(a.steps) &&
                Object.keys(stepDefaults).length > 0
              ) {
                for (const step of a.steps) {
                  if (!step.UDF) step.UDF = {};
                  for (const [fieldName, defVal] of Object.entries(
                    stepDefaults,
                  )) {
                    if (!(fieldName in step.UDF)) {
                      step.UDF[fieldName] = defVal;
                    }
                  }
                }
              }

              // Identify mandatory step UDF fields still empty after step defaults were applied.
              // The user must supply these — never fill them with invented values.
              const mandatoryStepFields = (layout.stepFields ?? []).filter(
                (f: any) => f.isMandatory,
              );
              if (Array.isArray(a.steps) && mandatoryStepFields.length > 0) {
                const missingStepFields: Array<{
                  orderId: unknown;
                  name: string;
                  label: string;
                  fieldType: string;
                }> = [];
                for (const step of a.steps) {
                  for (const field of mandatoryStepFields) {
                    const val = step.UDF?.[field.name];
                    const absent =
                      val === undefined ||
                      val === null ||
                      val === "" ||
                      (Array.isArray(val) && val.length === 0);
                    if (absent) {
                      missingStepFields.push({
                        orderId: step.orderId,
                        name: field.name,
                        label: field.label,
                        fieldType: field.fieldTypeName,
                      });
                    }
                  }
                }
                if (missingStepFields.length > 0) {
                  const labels = [
                    ...new Set(
                      missingStepFields.map(
                        (f) => `${f.label} (${f.fieldType})`,
                      ),
                    ),
                  ];
                  return textResult(
                    JSON.stringify(
                      {
                        success: false,
                        code: "PREFLIGHT.MANDATORY_STEP_UDF_MISSING",
                        message: `Cannot create test case. These mandatory step fields have no value and no configured default: ${labels.join(", ")}. Ask the user to provide a value for each step, then retry.`,
                        missingFields: missingStepFields,
                      },
                      null,
                      2,
                    ),
                    true,
                    reportedProject(),
                  );
                }
              }
            } catch {
              // Preflight is best-effort — proceed without it if layout fetch fails
            }
          }

          // UDF preflight for CREATE_TEST_SUITE: mirrors TC logic — auto-apply defaultValues,
          // auto-set testSuiteState, surface missing mandatory UDF fields, normalize dates.
          if (tool.handler === QMetryToolsHandlers.CREATE_TEST_SUITE) {
            try {
              const projectInfoForDate = await loadProjectInfo();
              const layout = await fetchUdfLayout(
                this.getToken(),
                baseUrl,
                effectiveKey(),
                {
                  entityType: "TS",
                  pageName: "ADD",
                },
              );

              // Apply defaults for fields the LLM did not provide
              const defaults = applyLayoutDefaults(a, layout);

              // Normalize DATETIMEPICKER fields to project's configured date format
              const targetDateFormat =
                resolveProjectDateFormat(projectInfoForDate);
              const datetimePickers = extractDatetimePickerFieldNames(layout);
              normalizeDateFieldsInArgs(a, datetimePickers, targetDateFormat);

              // Auto-apply testSuiteState default (first non-archived state)
              applyFirstActiveState(a, layout, "testSuiteState");

              // Surface mandatory UDF fields that have no value and no configured default
              const missingMandatory: Array<{
                name: string;
                label: string;
                fieldType: string;
              }> = [];
              for (const field of layout.fields ?? []) {
                if (field.isMandatory) {
                  const inUdfFields = field.name in a.udfFields;
                  const inArgs = field.name in a;
                  const hasDefault = field.name in defaults;
                  if (!inUdfFields && !inArgs && !hasDefault) {
                    missingMandatory.push({
                      name: field.name,
                      label: field.label,
                      fieldType: field.fieldTypeName,
                    });
                  }
                }
              }

              // Surface mandatory system fields that have no value
              const TS_SYSTEM_FIELD_TO_ARG: Record<string, string> = {
                name: "name",
                associatedReleasesCycles: "releaseCycleMapping",
                testsuiteOwner: "testsuiteOwner",
                testSuiteState: "testSuiteState",
                description: "description",
              };
              for (const sysField of layout.systemFields ?? []) {
                if (!sysField.isMandatory) continue;
                // 'name' is required by the tool schema — always present
                if (sysField.name === "name") continue;
                // 'testSuiteState' is auto-applied from stateOptions above
                if (sysField.name === "testSuiteState" && a.testSuiteState)
                  continue;
                const argKey =
                  TS_SYSTEM_FIELD_TO_ARG[sysField.name] ?? sysField.name;
                const val = (a as any)[argKey];
                const hasVal = Array.isArray(val)
                  ? val.length > 0
                  : val != null && val !== "";
                if (!hasVal) {
                  missingMandatory.push({
                    name: sysField.name,
                    label: sysField.label,
                    fieldType: sysField.fieldTypeName,
                  });
                }
              }

              if (missingMandatory.length > 0) {
                return textResult(
                  JSON.stringify(
                    {
                      success: false,
                      code: "PREFLIGHT.MANDATORY_FIELDS_MISSING",
                      message: `Cannot create test suite. The following mandatory fields have no value and no configured default: ${missingMandatory.map((f) => `${f.label} (${f.fieldType})`).join(", ")}. Ask the user to provide values for these fields, then retry.`,
                      missingFields: missingMandatory,
                    },
                    null,
                    2,
                  ),
                  true,
                  reportedProject(),
                );
              }
            } catch {
              // Preflight is best-effort — proceed without it if layout fetch fails
            }
          }

          // Date normalization preflight for all other UDF-enabled create/update handlers.
          // Fetches project date format config + UDF layout to normalize DATETIMEPICKER fields
          // regardless of what format the user or LLM supplied.
          // Note: CREATE_TEST_SUITE is excluded — its full preflight above already handles dates.
          const UDF_DATE_PREFLIGHT_ENTITY_MAP: Partial<
            Record<string, "TC" | "TS" | "IS" | "RQ">
          > = {
            [QMetryToolsHandlers.UPDATE_TEST_CASE]: "TC",
            [QMetryToolsHandlers.UPDATE_TEST_SUITE]: "TS",
            [QMetryToolsHandlers.CREATE_ISSUE]: "IS",
            [QMetryToolsHandlers.UPDATE_ISSUE]: "IS",
            [QMetryToolsHandlers.CREATE_REQUIREMENT]: "RQ",
            [QMetryToolsHandlers.UPDATE_REQUIREMENT]: "RQ",
          };
          const entityTypeForDate = UDF_DATE_PREFLIGHT_ENTITY_MAP[tool.handler];
          // The ADD layout fetched below, kept so handlers that need it again
          // (LAYOUT_REUSING_HANDLERS) get it as their 5th argument instead of
          // requesting the same layout a second time.
          let preflightLayout: UdfLayout | undefined;
          if (entityTypeForDate) {
            try {
              const dateProjectInfo = await loadProjectInfo();
              const dateLayout = await fetchUdfLayout(
                this.getToken(),
                baseUrl,
                effectiveKey(),
                {
                  entityType: entityTypeForDate,
                  pageName: "ADD",
                },
              );
              preflightLayout = dateLayout;

              // Update tools: an update only changes the fields it sends, so
              // defaults are never filled in. But a mandatory field must not
              // be sent empty — refuse and ask the user for its value.
              const guard = UPDATE_MANDATORY_GUARD_ENTITIES[tool.handler];
              if (guard) {
                const emptied = findMandatoryFieldsEmptiedByUpdate(
                  a,
                  dateLayout,
                );
                if (emptied.length > 0) {
                  return textResult(
                    JSON.stringify(
                      mandatoryFieldsEmptyResult(guard.label, emptied),
                      null,
                      2,
                    ),
                    true,
                    reportedProject(),
                  );
                }
              }

              const targetDateFormat =
                resolveProjectDateFormat(dateProjectInfo);
              const datetimePickers =
                extractDatetimePickerFieldNames(dateLayout);
              normalizeDateFieldsInArgs(a, datetimePickers, targetDateFormat);
            } catch {
              // Best-effort — proceed without normalization if preflight fails
            }
          }

          // Some requests need the numeric project ID as well as the project
          // header. It always comes from this call's projectKey, never from the
          // caller, so the two cannot name different projects. Fails closed:
          // nothing is sent without the ID.
          const projectIdField = PROJECT_ID_FIELD[tool.handler];
          if (projectIdField) {
            let project = recallProject(this.getToken(), baseUrl, projectKey);
            if (project) {
              resolvedProject ??= { ...project, source: "explicit" };
            } else {
              try {
                project = readProjectIdentity(
                  await loadProjectInfo(),
                  projectKey,
                );
              } catch (err) {
                if (err instanceof QMetryApiError) {
                  throw await withToolContext(
                    err,
                    `looking up the numeric ID of project '${projectKey}'`,
                  );
                }
                throw err;
              }
            }
            if (!project) {
              throw new ToolError(
                `Could not find the numeric ID of project '${projectKey}', which this tool needs, so nothing was sent. ` +
                  "Check that the API key's user can open the project in QMetry and retry.",
              );
            }
            setProjectId(a, projectIdField, project.id);
          }

          // Release and cycle start/target dates go to QMetry as given, and
          // QMetry reads them in the API key user's date format. Convert them
          // here (callers send ISO 'YYYY-MM-DD'). Fails closed: a date is never
          // sent when the format is unknown or the value is not a real date.
          const dateEntityName = RELEASE_CYCLE_DATE_ENTITY[tool.handler];
          const dateEntity = dateEntityName ? a[dateEntityName] : undefined;
          if (
            dateEntityName &&
            dateEntity &&
            typeof dateEntity === "object" &&
            RELEASE_CYCLE_DATE_FIELDS.some(
              (f) =>
                typeof dateEntity[f] === "string" &&
                dateEntity[f].trim() !== "",
            )
          ) {
            let info: Record<string, any>;
            try {
              info = await loadProjectInfo();
            } catch (err) {
              if (err instanceof QMetryApiError) {
                throw await withToolContext(
                  err,
                  `reading the user's date format to convert ${dateEntityName}.startDate/targetDate`,
                );
              }
              throw err;
            }
            const format = findDateFormat(info);
            if (!format) {
              throw new ToolError(
                `Could not determine the date format of the API key's user in project '${projectKey}', ` +
                  `so the ${dateEntityName} dates were not sent. Check the date format in the user's QMetry profile and retry.`,
              );
            }
            const invalid = convertDateFields(
              dateEntity,
              RELEASE_CYCLE_DATE_FIELDS,
              format,
            );
            if (invalid.length > 0) {
              throw new ToolError(
                invalid
                  .map((f) => `'${dateEntityName}.${f}' ('${dateEntity[f]}')`)
                  .join(" and ") +
                  ` ${invalid.length > 1 ? "are not valid dates" : "is not a valid date"}. ` +
                  "Send dates as ISO 'YYYY-MM-DD', e.g. '2026-03-31'.",
              );
            }
          }

          // Extract projectKey and baseUrl from arguments to prevent them from being sent in request body
          const { projectKey: _, baseUrl: __, ...cleanArgs } = a;

          let result: unknown;
          try {
            // One optional 5th argument carries what this call already
            // fetched: the ADD layout for handlers that reuse it, and the
            // project context + tracker flags for the integration-gated handlers.
            const handlerContext: QMetryHandlerContext = {
              ...(preflightLayout && LAYOUT_REUSING_HANDLERS.has(tool.handler)
                ? { udfLayout: preflightLayout }
                : {}),
              ...(integrationGate ? { projectInfo: gateProjectInfo } : {}),
            };
            result =
              Object.keys(handlerContext).length > 0
                ? await handlerFn(
                    this.getToken(),
                    baseUrl,
                    effectiveKey(),
                    cleanArgs,
                    handlerContext,
                  )
                : await handlerFn(
                    this.getToken(),
                    baseUrl,
                    effectiveKey(),
                    cleanArgs,
                  );
          } catch (err) {
            if (err instanceof QMetryApiError) throw await withToolContext(err);
            throw err;
          }

          // Use custom formatter if available, otherwise return JSON
          const formatted = tool.formatResponse
            ? tool.formatResponse(result)
            : (result ?? {});

          // A domain client that returns `{ success: false, ... }` (e.g. the
          // mandatory Test Run UDF gate) did not do what was asked: flag it.
          const reportedFailure =
            typeof result === "object" &&
            result !== null &&
            (result as { success?: unknown }).success === false;

          return textResult(
            typeof formatted === "string"
              ? formatted
              : JSON.stringify(formatted, null, 2),
            reportedFailure,
            reportedProject(),
          );
        },
      );
    }
  }
}
