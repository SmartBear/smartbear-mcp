import type { UdfLayout } from "./udf";

/**
 * Shared default-filling for the Create Test Case / Create Test Suite server
 * preflight (client.ts). Both mutate the tool arguments in place.
 */

/**
 * Fills the layout's `defaultValues` into `args` for every field the caller
 * did not provide:
 * - system fields (listed in `layout.systemFields`) go to the top level of
 *   `args`; a single default for a MULTILOOKUPLIST system field (e.g.
 *   component) is wrapped in an array, since those fields expect number[];
 * - every other default is a UDF and goes to `args.udfFields`.
 * A value the caller already set (top level or in udfFields) is never replaced.
 * Ensures `args.udfFields` exists.
 * @returns the layout's defaultValues (empty object when none), for later
 *   mandatory-field checks.
 */
export function applyLayoutDefaults(
  args: Record<string, any>,
  layout: Pick<UdfLayout, "defaultValues" | "systemFields">,
): Record<string, unknown> {
  const defaults: Record<string, unknown> = layout.defaultValues ?? {};
  if (!args.udfFields) args.udfFields = {};

  const systemFieldTypes = new Map<string, string>(
    (layout.systemFields ?? []).map((f: any) => [f.name, f.fieldTypeName]),
  );

  for (const [fieldName, defVal] of Object.entries(defaults)) {
    if (systemFieldTypes.has(fieldName)) {
      if (!(fieldName in args)) {
        args[fieldName] =
          systemFieldTypes.get(fieldName) === "MULTILOOKUPLIST" &&
          !Array.isArray(defVal)
            ? [defVal]
            : defVal;
      }
    } else if (!(fieldName in args.udfFields) && !(fieldName in args)) {
      args.udfFields[fieldName] = defVal;
    }
  }

  return defaults;
}

/**
 * When the caller left `stateField` empty, sets it to the first non-archived
 * option in `layout.listOptions[stateField]`. Does nothing when there is no
 * such option.
 */
export function applyFirstActiveState(
  args: Record<string, any>,
  layout: Pick<UdfLayout, "listOptions">,
  stateField: "testCaseState" | "testSuiteState",
): void {
  if (args[stateField]) return;
  const options =
    (layout.listOptions as Record<string, any[]> | undefined)?.[stateField] ??
    [];
  const firstActive = options.find((s: any) => !s.isArchived);
  if (firstActive) args[stateField] = firstActive.id;
}
