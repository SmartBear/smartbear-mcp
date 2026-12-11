import { ToolError } from "../../common/tools";
import { QMetryToolsHandlers } from "../config/constants";
import { getExternalTrackerInfo, getProjectContext } from "./project";
import type { QMetryHandlerContext } from "./udf";

/**
 * Per-call context the orchestrator (`client.ts`) hands to a domain client
 * function as its optional 5th argument. Only `projectInfo` is used here.
 */
export type QMetryCallContext = QMetryHandlerContext;

/** Modules whose create/update tools work on internal (QMetry-native) entities only. */
export type IntegrationGatedModule = "IS" | "RQ";

export type IntegrationAction = "created" | "updated";

/** Error code carried by every integration-gate refusal. */
export const INTEGRATION_BLOCKED_CODE = "INTEGRATION.MODULE_SYNCED";

// extTrackerType values used by QMetry's `integrationsystems` list.
const EXT_TRACKER_TYPE_JIRA = 1;
const EXT_TRACKER_TYPE_AZURE = 3;

const TRACKER_NAMES: Record<number, "Jira" | "Azure"> = {
  [EXT_TRACKER_TYPE_JIRA]: "Jira",
  [EXT_TRACKER_TYPE_AZURE]: "Azure",
};

interface IntegrationFlags {
  isExtTrackerConfigured?: unknown;
  extTrackerType?: unknown;
  isRQConfigured?: unknown;
}

/**
 * Pure check on the project's integration flags (`isExtTrackerConfigured` and
 * `extTrackerType` from externalTrackerInfo, `isRQConfigured` from the
 * application context's projectInfo). Returns the external tracker's name when
 * the module is synced with it (so create/update must be refused), else null.
 *
 * - Issues (IS): a project's issues are either internal or external, never
 *   both. `isExtTrackerConfigured === true` means the Issue module is linked
 *   with Jira or Azure. `extTrackerType` only names the tracker.
 * - Requirements (RQ): synced only when an external tracker is configured,
 *   `isRQConfigured === true`, and the tracker is Jira (1) or Azure (3).
 */
export function findIntegrationBlock(
  projectInfo: unknown,
  module: IntegrationGatedModule,
): string | null {
  if (!projectInfo || typeof projectInfo !== "object") return null;
  const info = projectInfo as IntegrationFlags;
  if (info.isExtTrackerConfigured !== true) return null;

  const trackerName =
    typeof info.extTrackerType === "number"
      ? TRACKER_NAMES[info.extTrackerType]
      : undefined;

  if (module === "IS") return trackerName ?? "an external tracker";

  // RQ
  if (info.isRQConfigured !== true) return null;
  return trackerName ?? null;
}

/** Builds the refusal message. Requirement wording is kept as it was before the gate moved here. */
export function integrationBlockMessage(
  functionName: string,
  module: IntegrationGatedModule,
  action: IntegrationAction,
  tracker: string,
): string {
  if (module === "RQ") {
    const syncTarget = tracker === "Jira" ? "Jira issue types" : tracker;
    return (
      `[${functionName}] Blocked: This project is ${tracker}-integrated and the Requirement module is ` +
      `configured to sync with ${syncTarget}. Requirements must be ${action} in ${tracker}, not QMetry, ` +
      "for this project."
    );
  }
  const where =
    tracker === "an external tracker" ? "the external tracker" : tracker;
  const label =
    tracker === "an external tracker" ? "an external tracker" : tracker;
  return (
    `[${functionName}] Blocked: The Issue module of this project is integrated with ${label}. ` +
    `Issues must be ${action} in ${where}, not QMetry, for this project. ` +
    "This tool works on internal QMetry issues only."
  );
}

/** Throws a ToolError (code INTEGRATION.MODULE_SYNCED) if the integration flags block the module. */
export function assertModuleNotIntegratedSync(
  projectInfo: unknown,
  module: IntegrationGatedModule,
  functionName: string,
  action: IntegrationAction,
): void {
  const tracker = findIntegrationBlock(projectInfo, module);
  if (tracker) {
    throw new ToolError(
      `${integrationBlockMessage(functionName, module, action, tracker)} ` +
        `Do not retry or work around this. Code: ${INTEGRATION_BLOCKED_CODE}.`,
      undefined,
      new Map([["code", INTEGRATION_BLOCKED_CODE]]),
    );
  }
}

/**
 * Hard gate used by the Issue/Requirement create and update client functions.
 * Reuses `context.projectInfo` when the orchestrator already fetched it;
 * otherwise fetches the flags. A failure propagates, so the write is
 * refused when integration status cannot be verified.
 * @throws If the module is synced with an external tracker.
 */
export async function assertModuleNotIntegrated(
  token: string,
  baseUrl: string,
  project: string | undefined,
  module: IntegrationGatedModule,
  functionName: string,
  action: IntegrationAction,
  context?: QMetryCallContext,
): Promise<void> {
  const projectInfo =
    context?.projectInfo ??
    (await loadIntegrationInfo(token, baseUrl, project, module));
  assertModuleNotIntegratedSync(projectInfo, module, functionName, action);
}

/**
 * Fetches what the gate needs for a module: the tracker flags, plus the
 * project context's `isRQConfigured` for requirements. Failures propagate.
 */
async function loadIntegrationInfo(
  token: string,
  baseUrl: string,
  project: string | undefined,
  module: IntegrationGatedModule,
): Promise<Record<string, unknown>> {
  if (module === "IS") {
    return { ...(await getExternalTrackerInfo(token, baseUrl, project)) };
  }
  const [context, tracker] = await Promise.all([
    getProjectContext(token, baseUrl, project),
    getExternalTrackerInfo(token, baseUrl, project),
  ]);
  return { ...context, ...tracker };
}

/** Handlers gated by module integration, with the module and the action they perform. */
export const INTEGRATION_GATED_HANDLERS: Readonly<
  Record<
    string,
    {
      module: IntegrationGatedModule;
      action: IntegrationAction;
      functionName: string;
    }
  >
> = {
  [QMetryToolsHandlers.CREATE_REQUIREMENT]: {
    module: "RQ",
    action: "created",
    functionName: "createRequirement",
  },
  [QMetryToolsHandlers.UPDATE_REQUIREMENT]: {
    module: "RQ",
    action: "updated",
    functionName: "updateRequirement",
  },
  [QMetryToolsHandlers.CREATE_ISSUE]: {
    module: "IS",
    action: "created",
    functionName: "createIssue",
  },
  [QMetryToolsHandlers.UPDATE_ISSUE]: {
    module: "IS",
    action: "updated",
    functionName: "updateIssue",
  },
};
