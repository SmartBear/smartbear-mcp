import { beforeEach, describe, expect, it, vi } from "vitest";
import { linkReleaseCycleWithRequirement } from "../client/requirement.js";
import { linkReleaseCycleWithTestCase } from "../client/testcase.js";
import {
  baseUrl,
  jsonHeaders,
  mockFetchFail,
  mockFetchOk,
  projectKey,
  sentRequest,
  token,
} from "../test-helpers.js";
import {
  LinkReleaseCycleWithRequirementArgsSchema,
  LinkReleaseCycleWithTestCaseArgsSchema,
} from "../types/common.js";

// Both tools share one request-body builder (release-cycle-scope.ts) and differ
// only in endpoint, entity type and the names of the entity fields.
describe.each([
  {
    fn: "linkReleaseCycleWithTestCase",
    link: linkReleaseCycleWithTestCase,
    schema: LinkReleaseCycleWithTestCaseArgsSchema,
    path: "/rest/testcases/scope/add",
    entityType: "TC",
    listField: "testCases",
    idField: "tcID",
    versionField: "tcVersionID",
    label: "Test case",
  },
  {
    fn: "linkReleaseCycleWithRequirement",
    link: linkReleaseCycleWithRequirement,
    schema: LinkReleaseCycleWithRequirementArgsSchema,
    path: "/rest/requirements/scope/add",
    entityType: "RQ",
    listField: "requirements",
    idField: "rqId",
    versionField: "rqVersionId",
    label: "Requirement",
  },
])("$fn", ({
  fn,
  link,
  schema,
  path,
  entityType,
  listField,
  idField,
  versionField,
  label,
}) => {
  const entity = (id: unknown, version: unknown) => ({
    [idField]: id,
    [versionField]: version,
  });
  const validPayload = {
    destinationProjectId: 46893,
    releaseCycleMapping: [{ releaseId: 92340, cycleIds: [131142] }],
    [listField]: [entity(4611391, 4705299)],
  };
  const call = (overrides: Record<string, unknown> = {}) =>
    link(token, baseUrl, projectKey, { ...validPayload, ...overrides } as any);

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("POSTs the scope/add body for one release and one entity", async () => {
    const response = {
      success: true,
      code: "CO.REL_CYCLE_LINK_SUCCESS",
      message: "Release(s) and Cycle(s) associated successfully.",
      data: [{}],
    };
    mockFetchOk(response);

    await expect(call()).resolves.toEqual(response);

    const { url, method, headers, body } = sentRequest();
    expect(url).toBe(`${baseUrl}${path}`);
    expect(method).toBe("POST");
    expect(headers).toMatchObject(jsonHeaders);
    expect(body).toEqual({
      sourceScope: "project",
      entityType,
      releaseCycleMapping: [{ release: 92340, cycle: [131142], version: 1 }],
      destinationProjectId: 46893,
      entityData: [{ entityId: 4611391, version: 4705299 }],
    });
  });

  it("maps several releases and entities in order, without tool-level or extra fields", async () => {
    mockFetchOk({ success: true });

    await call({
      projectKey: "SHOULD_NOT_BE_SENT",
      releaseCycleMapping: [
        { releaseId: 92340, cycleIds: [131142] },
        { releaseId: 92341, cycleIds: [131143, 133715] },
      ],
      [listField]: [
        entity(4611391, 4705299),
        entity(4611393, 4705304),
        entity(4611394, 4705305),
      ],
    });

    expect(sentRequest().body).toEqual({
      sourceScope: "project",
      entityType,
      releaseCycleMapping: [
        { release: 92340, cycle: [131142], version: 1 },
        { release: 92341, cycle: [131143, 133715], version: 1 },
      ],
      destinationProjectId: 46893,
      entityData: [
        { entityId: 4611391, version: 4705299 },
        { entityId: 4611393, version: 4705304 },
        { entityId: 4611394, version: 4705305 },
      ],
    });
  });

  it.each([
    ["all pairs", `${entityType}.REL_CYC_EXIST`],
    ["some pairs", "CO.REL_CYCLE_LINK_SUCCESS"],
  ])("returns the response as-is when %s were already linked", async (_label, code) => {
    const response = {
      duplicate_rel_cycle: [
        { release: "Releases :- A", cycle: "ABC" },
        { release: "Releases :- A", cycle: "AC" },
      ],
      success: true,
      code,
      message: "The selected Release(s)/Cycle(s) is already linked.",
    };
    mockFetchOk(response);

    await expect(call()).resolves.toEqual(response);
  });

  const missingParam = (field: string) =>
    `[${fn}] Missing or invalid required parameter: '${field}'`;

  it.each<[label: string, overrides: Record<string, unknown>, message: string]>(
    [
      ...[undefined, "abc", Number.NaN].map(
        (value): [string, Record<string, unknown>, string] => [
          `destinationProjectId is ${value}`,
          { destinationProjectId: value },
          missingParam("destinationProjectId"),
        ],
      ),
      ...["releaseCycleMapping", listField].flatMap((field) =>
        [undefined, []].map(
          (value): [string, Record<string, unknown>, string] => [
            `${field} is ${value ? "empty" : "missing"}`,
            { [field]: value },
            missingParam(field),
          ],
        ),
      ),
      [
        "a releaseId is invalid",
        {
          releaseCycleMapping: [
            { releaseId: 92340, cycleIds: [131142] },
            { releaseId: "abc", cycleIds: [131143] },
          ],
        },
        missingParam("releaseCycleMapping[1].releaseId"),
      ],
      ...[undefined, [], [131142, "abc"]].map(
        (cycleIds): [string, Record<string, unknown>, string] => [
          `a release's cycleIds is ${JSON.stringify(cycleIds)}`,
          { releaseCycleMapping: [{ releaseId: 92340, cycleIds }] },
          missingParam("releaseCycleMapping[0].cycleIds"),
        ],
      ),
      [
        "a release is repeated",
        {
          releaseCycleMapping: [
            { releaseId: 92340, cycleIds: [131142] },
            { releaseId: 92340, cycleIds: [131145] },
          ],
        },
        "Release 92340 appears more than once",
      ],
      [
        `an entity's ${idField} is missing`,
        { [listField]: [entity(1, 2), { [versionField]: 4705304 }] },
        missingParam(`${listField}[1].${idField}`),
      ],
      [
        `an entity's ${versionField} is missing`,
        { [listField]: [entity(1, 2), { [idField]: 4611393 }] },
        missingParam(`${listField}[1].${versionField}`),
      ],
      [
        "an entity is repeated",
        { [listField]: [entity(4611391, 4705299), entity(4611391, 4705300)] },
        `${label} 4611391 appears more than once in '${listField}'`,
      ],
    ],
  )("throws without calling QMetry when %s", async (_label, overrides, message) => {
    globalThis.fetch = vi.fn();
    await expect(call(overrides)).rejects.toThrow(message);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it.each([
    [
      "Invalid Build ID.",
      { code: "CO.INVALID_BUILD_ID", message: "Invalid Build ID." },
    ],
    ["CO.INVALID_RELEASE_ID", { code: "CO.INVALID_RELEASE_ID" }],
    ["RQ.ENTITY_NOT_FOUND_ERROR", { code: "RQ.ENTITY_NOT_FOUND_ERROR" }],
  ])("surfaces QMetry's error %s", async (expected, error) => {
    mockFetchFail(400, { success: false, ...error });
    await expect(call()).rejects.toThrow(expected);
  });

  describe("input schema", () => {
    const parse = (overrides: Record<string, unknown> = {}) =>
      schema.safeParse({ projectKey: "MAC", ...validPayload, ...overrides });

    it("coerces string IDs to numbers", () => {
      const parsed = parse({
        destinationProjectId: "46893",
        releaseCycleMapping: [{ releaseId: "92340", cycleIds: ["131142"] }],
        [listField]: [entity("4611391", "4705299")],
      });
      expect(parsed.data).toMatchObject(validPayload);
    });

    it.each([
      ["a missing destinationProjectId", { destinationProjectId: undefined }],
      ["an empty releaseCycleMapping", { releaseCycleMapping: [] }],
      [
        "a release with no cycles",
        { releaseCycleMapping: [{ releaseId: 92340, cycleIds: [] }] },
      ],
      [`an empty ${listField}`, { [listField]: [] }],
      [
        `an entity without ${versionField}`,
        { [listField]: [{ [idField]: 1 }] },
      ],
    ])("rejects %s", (_label, overrides) => {
      expect(parse(overrides).success).toBe(false);
    });
  });
});
