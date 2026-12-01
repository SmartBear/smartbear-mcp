import { QMetryToolsHandlers } from "../config/constants";

/** Code returned when an update would leave a mandatory field empty. */
export const MANDATORY_FIELD_EMPTY_ON_UPDATE_CODE =
  "PREFLIGHT.MANDATORY_FIELDS_EMPTY_ON_UPDATE";

/** Update handlers guarded against blanking mandatory fields, with the entity they update. */
export const UPDATE_MANDATORY_GUARD_ENTITIES: Readonly<
  Record<string, { entityType: "TC" | "TS" | "IS" | "RQ"; label: string }>
> = {
  [QMetryToolsHandlers.UPDATE_TEST_CASE]: {
    entityType: "TC",
    label: "test case",
  },
  [QMetryToolsHandlers.UPDATE_TEST_SUITE]: {
    entityType: "TS",
    label: "test suite",
  },
  [QMetryToolsHandlers.UPDATE_ISSUE]: { entityType: "IS", label: "issue" },
  [QMetryToolsHandlers.UPDATE_REQUIREMENT]: {
    entityType: "RQ",
    label: "requirement",
  },
};

export interface EmptyMandatoryField {
  name: string;
  label: string;
  fieldType: string;
}

interface LayoutField {
  name?: string;
  label?: string;
  fieldTypeName?: string;
  isMandatory?: boolean;
}

function isEmptyValue(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "") ||
    (Array.isArray(value) && value.length === 0)
  );
}

/**
 * Finds mandatory fields (system + UDF, from a Fetch UDF Layout result) that
 * this update explicitly sets to an empty value — top-level argument,
 * `udfFields` entry, or `UDF` wrapper value. Fields the update leaves out are
 * not reported: an update only changes the fields it sends, so they keep
 * their current value.
 */
export function findMandatoryFieldsEmptiedByUpdate(
  args: Record<string, any>,
  layout: { systemFields?: LayoutField[]; fields?: LayoutField[] } | undefined,
): EmptyMandatoryField[] {
  const mandatory = [
    ...(layout?.systemFields ?? []),
    ...(layout?.fields ?? []),
  ].filter((f) => f?.isMandatory === true && typeof f.name === "string");

  const emptied: EmptyMandatoryField[] = [];
  for (const field of mandatory) {
    const name = field.name as string;
    const supplied: unknown[] = [];
    if (Object.hasOwn(args, name)) supplied.push(args[name]);
    if (args.udfFields && Object.hasOwn(args.udfFields, name)) {
      supplied.push(args.udfFields[name]);
    }
    if (args.UDF && Object.hasOwn(args.UDF, name)) {
      supplied.push(args.UDF[name]?.value);
    }
    if (supplied.length > 0 && supplied.some(isEmptyValue)) {
      emptied.push({
        name,
        label: field.label ?? name,
        fieldType: field.fieldTypeName ?? "UNKNOWN",
      });
    }
  }
  return emptied;
}

/** Builds the structured refusal returned to the model. */
export function mandatoryFieldsEmptyResult(
  entityLabel: string,
  fields: EmptyMandatoryField[],
) {
  const list = fields.map((f) => `${f.label} (${f.fieldType})`).join(", ");
  return {
    success: false,
    code: MANDATORY_FIELD_EMPTY_ON_UPDATE_CODE,
    message:
      `Cannot update the ${entityLabel}: these fields are mandatory and cannot be left empty: ${list}. ` +
      `Ask the user for a value for each, telling them the field is mandatory and the ${entityLabel} ` +
      "cannot be updated without it, then retry with those values. Nothing was updated.",
    missingFields: fields,
  };
}
