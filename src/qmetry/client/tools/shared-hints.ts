/**
 * Hint text shared by several QMetry tools: the Update tools (Test Case,
 * Test Suite, Requirement, Issue) and the linked-entity list tools. Kept in
 * one place so sibling descriptors stay consistent and each tool description
 * carries the rule once.
 *
 * Hints are rendered on a single line as "1. … 2. …", so each entry must be a
 * self-contained sentence: no blank entries, banners or indentation.
 */

type UpdateEntityType = "TC" | "TS" | "RQ" | "IS";

const ENTITY_LABELS: Record<UpdateEntityType, string> = {
  TC: "test case",
  TS: "test suite",
  RQ: "requirement",
  IS: "issue",
};

/**
 * Mandatory-field rule for updates: an update only changes the fields it
 * sends, so defaults are never filled in; a mandatory field with no value
 * must be asked for.
 */
export function updateMandatoryFieldHints(
  entityType: UpdateEntityType,
  detailsTool: string,
): string[] {
  const label = ENTITY_LABELS[entityType];
  return [
    `MANDATORY FIELDS: send only the fields the user asked to change — never fill in default values for other fields; fields you leave out keep their current value.`,
    `If a mandatory field (isMandatory=true in 'Fetch UDF Layout' entityType='${entityType}') has no value on the ${label} (check with '${detailsTool}') and the user did not supply one, do NOT update: ask the user for it, saying the field is mandatory and the ${label} cannot be updated without it.`,
    `Never send a mandatory field empty (null, "", []). The server refuses such an update with code PREFLIGHT.MANDATORY_FIELDS_EMPTY_ON_UPDATE and lists the fields — ask the user for those values, then retry.`,
  ];
}

/** Date handling done by the server for every UDF-enabled create/update tool. */
export const DATE_FIELD_HINTS: string[] = [
  "DATES: send DATETIMEPICKER values as ISO 'YYYY-MM-DD' (user says '25 Dec 2024' → '2024-12-25'); the server converts them to the project's date format, so do NOT call 'Fetch QMetry Project Info' just to read it.",
];

/** UDF (custom field) workflow for the update tools. */
export function udfUpdateHints(
  entityType: UpdateEntityType,
  exampleField: string,
  exampleFieldId: number,
): string[] {
  return [
    `CUSTOM FIELDS (UDF): call 'Fetch UDF Layout' with entityType='${entityType}', pageName='DETAIL' for field names, fieldIDs (projectUserFieldID) and list option IDs.`,
    "LOOKUPLIST: one ID from listOptions[field.listName][].id. MULTILOOKUPLIST: array of IDs, plus the alias flat key (e.g. fieldNameAlias: 'Option Label'). CASCADINGLIST: { parent: parentId, child: childId } with the child from 'Fetch Cascade Child Values'.",
    "If listOptions[field.listName] is still empty after 'Fetch UDF Layout' (it already tries a metadata fallback), ask the user for the option ID from the QMetry UI — never guess numeric IDs.",
    `Send BOTH 'udfFields' (flat value) AND the 'UDF' wrapper (with fieldID) for every custom field you change, e.g. udfFields: { ${exampleField}: 'value' }, UDF: { ${exampleField}: { fieldID: ${exampleFieldId}, value: 'value' } }.`,
  ];
}

/** Name → ID resolution for list-backed system fields (owner, state, priority, …). */
export function namedFieldHints(
  entityType: UpdateEntityType,
  fieldMap: string,
): string[] {
  const label = ENTITY_LABELS[entityType];
  return [
    `NAMED VALUES: when the user gives a name instead of an ID, call 'Fetch Custom Lists' and use the matching <list>[].id (${fieldMap}). If no entry matches, leave that field out and tell the user it was skipped because the value is not available in the project — do not fail the whole ${label} update.`,
  ];
}

/** Integration rule for modules that may be synced with Jira/Azure. */
export function internalOnlyHints(module: "RQ" | "IS"): string[] {
  if (module === "IS") {
    return [
      "INTERNAL ISSUES ONLY: if the project's Issue module is integrated with Jira or Azure (isExtTrackerConfigured=true in 'Fetch QMetry Project Info'; the server checks this itself), the server refuses with code INTEGRATION.MODULE_SYNCED — do NOT retry or work around it; tell the user to make the change in Jira/Azure.",
    ];
  }
  return [
    "INTERNAL REQUIREMENTS ONLY: if the project's Requirement module is synced with Jira or Azure (isExtTrackerConfigured=true and projectInfo.isRQConfigured=true in 'Fetch QMetry Project Info'; the server checks this itself), the server refuses with code INTEGRATION.MODULE_SYNCED — do NOT retry or work around it; tell the user to make the change in Jira/Azure.",
  ];
}

/**
 * Filter rules shared by the "linked entity" list tools (Fetch Test Cases
 * Linked to Requirement, Fetch Requirements Linked to Test Case, Fetch Test
 * Cases Linked to Test Suite, Fetch Linked Issues of Test Case Run, Fetch
 * Issues Linked to Test Case).
 * @param fields - The filter fields this endpoint accepts, with their types.
 */
export function linkedListFilterHints(fields: string): string[] {
  return [
    `FILTER: 'filter' is a JSON string array of {type, value, field}; conditions are ANDed. Fields: ${fields}.`,
    "List values are numeric IDs from 'Fetch Custom Lists' (e.g. priority, testCaseState) — look them up, never guess IDs like 1/2/3. Several entity keys go comma-separated in one entityKeyId string, e.g. 'MAC-TC-1,MAC-TC-2'.",
  ];
}

/**
 * How to get a requirement's version ID. `requirement/search` does not return
 * it yet; once it does, point to rqVersionID of 'Fetch Requirements' instead.
 */
export const REQUIREMENT_VERSION_ID_HINT =
  "VERSION ID: 'Fetch Requirements' does not return the requirement version ID yet. For the latest version call " +
  "'Fetch Requirement Details' with id=rqID and version=associatedVersion, both from 'Fetch Requirements', and use its rqVersionID. " +
  "If the user named a visible version N, pass version=N. Never use a visible version number (1, 2, 3) as the version ID.";
