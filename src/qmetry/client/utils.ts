import { QMETRY_DEFAULTS } from "../config/constants";

/**
 * Shared utility functions for QMetry client modules
 */

/**
 * Resolves default values for baseUrl and project parameters
 * @param baseUrl - Optional base URL, defaults to QMETRY_DEFAULTS.BASE_URL
 * @param project - Optional project key, defaults to QMETRY_DEFAULTS.PROJECT_KEY
 * @returns Object with resolved baseUrl and project values
 */
export function resolveDefaults(baseUrl?: string, project?: string) {
  return {
    resolvedBaseUrl: baseUrl || QMETRY_DEFAULTS.BASE_URL,
    resolvedProject: project || QMETRY_DEFAULTS.PROJECT_KEY,
  };
}

/**
 * Reads a run row's `udfjson` as UDF name → value. QMetry sends it as JSON text
 * or as an already parsed object. Anything unreadable gives no values.
 */
export function parseUdfJson(udfjson: unknown): Record<string, unknown> {
  let parsed = udfjson;
  if (typeof udfjson === "string") {
    try {
      parsed = JSON.parse(udfjson);
    } catch {
      return {};
    }
  }
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

/** The `<name>From` / `<name>To` filters QMetry takes for a system date. */
export function systemDateFilter(
  name: "createdDate" | "updatedDate" | "dateLastExecuted",
  date: string | { from?: string; to?: string } | undefined,
) {
  const { from, to } =
    typeof date === "string" ? { from: date, to: date } : (date ?? {});
  return {
    ...(from ? { [`${name}From`]: from } : {}),
    ...(to ? { [`${name}To`]: to } : {}),
  };
}

/**
 * Top-level keys QMetry list endpoints return for the web grid only: column
 * layout, filter-menu definitions, saved-view info, and echoes of request
 * flags. None of them carry result data.
 */
const LIST_UI_METADATA_KEYS = [
  "columns",
  "filterTemplate",
  "viewId",
  "viewName",
  "savedFilter",
  "udfFilter",
  "showRootOnly",
  "getSubEntities",
  "tcFolderPath",
  "rqFolderPath",
] as const;

/** Per-row keys that only style the web grid (e.g. a status cell's background colour). */
const LIST_ROW_UI_KEYS = ["latestExecutionStatusBGColor"] as const;

/**
 * Removes web-grid metadata from a QMetry list response. Keeps `data`, `total`,
 * the `filter` echo, and every other field, including all IDs in each row.
 * Non-object results are returned unchanged.
 */
export function omitListUiMetadata<T>(result: T): T {
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    return result;
  }
  const shaped: Record<string, unknown> = { ...(result as object) };
  for (const key of LIST_UI_METADATA_KEYS) delete shaped[key];
  if (Array.isArray(shaped.data)) {
    shaped.data = shaped.data.map((row) => {
      if (!row || typeof row !== "object") return row;
      const cleanRow: Record<string, unknown> = { ...row };
      for (const key of LIST_ROW_UI_KEYS) delete cleanRow[key];
      return cleanRow;
    });
  }
  return shaped as T;
}
