import { describe, expect, it } from "vitest";
import { z } from "zod";
import { TOOLS } from "./client/tools/index";

const titles = new Set(TOOLS.map((t) => t.title));

const toolByTitle = (title: string) => {
  const tool = TOOLS.find((t) => t.title === title);
  if (!tool) throw new Error(`Tool not found: ${title}`);
  return tool;
};
const schemaOf = (title: string) => toolByTitle(title).inputSchema as any;
const hintText = (title: string) => JSON.stringify(toolByTitle(title).hints);

const CREATE_TOOLS = [
  "Create Test Case",
  "Create Test Suite",
  "Create Requirement",
  "Create Defect or Issue",
];
const UPDATE_TOOLS = [
  "Update Test Case",
  "Update Test Suite",
  "Update Requirement",
  "Update Issue",
];
const LINKED_LIST_TOOLS = [
  "Fetch Test Cases Linked to Requirement",
  "Fetch Requirements Linked to Test Case",
  "Fetch Test Cases Linked to Test Suite",
  "Fetch Linked Issues of Test Case Run",
  "Fetch Issues Linked to Test Case",
];

describe("QMetry tool descriptors", () => {
  it.each([
    ...CREATE_TOOLS,
    ...UPDATE_TOOLS,
    ...LINKED_LIST_TOOLS,
    "Fetch Releases",
    "Fetch Cycles",
    "Fetch Builds",
    "Fetch Platforms",
    "Fetch Test Cases",
    "Fetch Defects or Issues",
    "Fetch Test Suites",
    "Fetch Requirements",
    "Fetch Requirement Details",
    "Link Platforms to Test Suite",
  ])("every example of '%s' passes its input schema", (title) => {
    const { examples } = toolByTitle(title);
    expect(examples?.length).toBeGreaterThan(0);
    for (const example of examples ?? []) {
      const { error } = schemaOf(title).safeParse(example.parameters);
      expect(error, example.description).toBeUndefined();
    }
  });

  it.each(
    CREATE_TOOLS,
  )("'%s' only names tools that exist in hints", (title) => {
    const named = (toolByTitle(title).hints ?? [])
      .join(" ")
      .match(/'((?:Fetch|Update|Create|Link) [^']+)'/g);
    expect(named?.length).toBeGreaterThan(0);
    for (const quoted of named ?? []) {
      expect(titles, quoted).toContain(quoted.slice(1, -1));
    }
  });

  // Hints render on one line, so blank or banner-only entries are noise.
  it.each([
    ...UPDATE_TOOLS,
    ...LINKED_LIST_TOOLS,
    "Fetch Releases",
    "Fetch Cycles",
    "Fetch Builds",
    "Fetch Platforms",
    "Fetch Test Cases",
    "Fetch Defects or Issues",
    "Fetch Test Suites",
    "Fetch Requirements",
  ])("'%s' has no blank, banner-only or guessed-ID hints", (title) => {
    const hints = toolByTitle(title).hints ?? [];
    expect(hints.length).toBeGreaterThan(0);
    for (const hint of hints) {
      expect(hint.trim().length).toBeGreaterThan(10);
      expect(hint).not.toMatch(/^===|^[╔║╚]|Typically 1=/);
    }
  });

  it.each(
    UPDATE_TOOLS,
  )("'%s' never tells the model to fill in defaults for unset fields", (title) => {
    const text = hintText(title);
    expect(text).not.toContain("APPLY FOR ANY UNSET FIELD");
    expect(text).not.toContain("Omitting them = data loss");
    expect(text).toContain("never fill in default values");
    expect(text).toContain("cannot be updated without it");
  });

  it.each([
    ["Update Issue", "INTERNAL ISSUES ONLY"],
    ["Create Defect or Issue", "INTERNAL ISSUES ONLY"],
    ["Update Requirement", "INTERNAL REQUIREMENTS ONLY"],
    ["Create Requirement", "INTERNAL REQUIREMENTS ONLY"],
  ])("'%s' states the internal-only rule in its summary and hints", (title, hint) => {
    expect(toolByTitle(title).summary).toContain("INTERNAL");
    expect(hintText(title)).toContain(hint);
  });

  it("Update Test Case is destructive (removeSteps deletes steps) and keeps the step-ID and version-sync rules", () => {
    expect(toolByTitle("Update Test Case").destructive).toBe(true);
    const text = hintText("Update Test Case");
    expect(text).toContain("tcStepID");
    expect(text).toContain("DUPLICATES");
    expect(text).toContain("TC.VERSION_NOT_SYNCED");
    expect(text).toContain("withVersion: true");
    expect(text).toContain("never invent extra");
  });
});

// requirement/search does not return the version ID yet, so every tool that
// needs one has to send the model to a tool that does.
describe("requirement version IDs", () => {
  const textOf = (title: string) =>
    hintText(title) + JSON.stringify(z.toJSONSchema(schemaOf(title)));

  it.each([
    "Fetch Requirements",
    "Update Requirement",
    "Link Release Cycle with Requirement",
  ])("'%s' says to read them from 'Fetch Requirement Details'", (title) => {
    expect(textOf(title)).toMatch(
      /'Fetch Requirement Details' with id=rqID and version=associatedVersion/,
    );
  });

  it("'Link Requirements to Testcase' says how to get several in one call", () => {
    const text = textOf("Link Requirements to Testcase");
    expect(text).toContain("'Fetch Requirements Linked to Test Case'");
    expect(text).toContain("getLinked: false");
    expect(text).toContain("rqVersionID");
  });

  it("'Fetch Requirement Details' does not call version 1 the latest", () => {
    const text = textOf("Fetch Requirement Details");
    expect(text).not.toContain("use 1 for the latest");
    expect(text).toContain("associatedVersion");
  });
});

it("no tool still describes the old 'Fetch Requirements' filter or fields", () => {
  for (const tool of TOOLS) {
    const text = JSON.stringify([
      tool.purpose,
      tool.hints,
      z.toJSONSchema(tool.inputSchema as any),
    ]);
    expect(text, tool.title).not.toMatch(
      /FETCH_REQUIREMENTS|requirements list with|List Versions API|'Fetch Requirements'[^.]{0,20}(filter on entityKeyId|entityKeyId filter)/,
    );
  }
});

describe("Fetch Releases", () => {
  const parse = (args: Record<string, unknown>) =>
    schemaOf("Fetch Releases").safeParse({ projectKey: "MAC", ...args });

  it("defaults to 10 releases per page", () => {
    expect(parse({}).data).toEqual({ projectKey: "MAC", limit: 10 });
  });

  it("accepts release IDs as numbers and as numeric strings", () => {
    expect(parse({ filter: { releaseId: [512, "511"] } }).data.filter).toEqual({
      releaseId: [512, 511],
    });
  });

  it.each([
    [
      "every filter field",
      {
        filter: {
          releaseId: [512],
          name: "release",
          description: "first",
          cycleCount: 0,
          isArchived: false,
          isDefault: true,
          createdDate: "2026-03-16",
          startDate: { from: "2026-10-01" },
          completionDate: { from: "2026-10-01", to: "2026-12-31" },
        },
      },
    ],
    ["a sort by ID", { sort: { releaseId: "ASC" } }],
    ["the largest page", { limit: 500 }],
    ["a cursor", { next: "cursor-2" }],
  ])("accepts %s", (_label, args) => {
    expect(parse(args).error).toBeUndefined();
  });

  // A silently dropped filter would return every release as if it matched.
  it.each([
    ["the old response field as a filter", { filter: { relID: [512] } }],
    ["a release ID that is not in a list", { filter: { releaseId: 512 } }],
    ["an empty release ID list", { filter: { releaseId: [] } }],
    ["a date that is not yyyy-MM-dd", { filter: { startDate: "01-10-2026" } }],
    ["the write tools' name for the end date", { filter: { targetDate: "x" } }],
    ["two sort fields", { sort: { name: "ASC", releaseId: "DESC" } }],
    ["an empty sort", { sort: {} }],
    ["an unknown response field", { fields: ["relID"] }],
    ["a limit above 500", { limit: 501 }],
  ])("rejects %s", (_label, args) => {
    expect(parse(args).success).toBe(false);
  });
});

describe("Fetch Cycles", () => {
  const parse = (args: Record<string, unknown>) =>
    schemaOf("Fetch Cycles").safeParse({ projectKey: "MAC", ...args });

  it("needs no release and defaults to 10 cycles per page", () => {
    expect(parse({}).data).toEqual({ projectKey: "MAC", limit: 10 });
  });

  it.each([
    ["one ID", 512, 512],
    ["one ID as text", "512", 512],
    ["several IDs", [512, "511"], [512, 511]],
    // Number([512]) is 512, so the wrong union order would unwrap the list.
    ["a list of one", [512], [512]],
  ])("accepts releaseId as %s", (_label, releaseId, parsed) => {
    expect(parse({ releaseId }).data?.releaseId).toEqual(parsed);
  });

  it.each([
    [
      "every filter field",
      {
        releaseName: "Release 1.0",
        filter: {
          cycleId: [901],
          name: "sprint",
          description: "first",
          isArchived: true,
          isDefault: false,
          createdDate: { to: "2026-03-25" },
          startDate: "2026-10-01",
          completionDate: "2026-10-18",
        },
      },
    ],
    ["a cursor alone", { next: "cursor-2" }],
  ])("accepts %s", (_label, args) => {
    expect(parse(args).error).toBeUndefined();
  });

  it.each([
    ["a blank release name", { releaseName: "  " }],
    ["an empty release ID list", { releaseId: [] }],
    ["a null release ID", { releaseId: null }],
    ["a release ID inside the filter", { filter: { releaseId: [512] } }],
    ["a cycle ID that is not in a list", { filter: { cycleId: 901 } }],
    ["an unsortable field", { sort: { startDate: "ASC" } }],
    ["two sort fields", { sort: { name: "ASC", cycleId: "DESC" } }],
    ["an unknown response field", { fields: ["cyclID"] }],
  ])("rejects %s", (_label, args) => {
    expect(parse(args).success).toBe(false);
  });
});

// Unlike builds and platforms, these dates follow the user's own format, and
// the end date has another name than in the create and update tools.
it.each([
  "Fetch Releases",
  "Fetch Cycles",
])("'%s' explains its date fields", (title) => {
  expect(toolByTitle(title).outputDescription).toContain(
    "in the API key user's own date format",
  );
  expect(hintText(title)).toMatch(/completionDate.*targetDate/);
});

it.each(
  TOOLS.map((tool) => [tool.title, tool] as const),
)("'%s' does not mention the removed releases/cycles tool or its fields", (_title, tool) => {
  const { inputSchema, formatResponse: _format, ...text } = tool;
  const schema = z.toJSONSchema(inputSchema as z.ZodType, {
    io: "input",
    unrepresentable: "any",
  });
  expect(JSON.stringify([text, schema])).not.toMatch(
    /Fetch Releases and Cycles|FETCH_RELEASES_CYCLES|fetch_releases_and_cycles|\brelID\b|\bcyclID\b/i,
  );
});

/** Everything that tells the model which inputs a tool takes: schema and hints. */
const inputText = (tool: (typeof TOOLS)[number]) =>
  JSON.stringify([
    z.toJSONSchema(tool.inputSchema as z.ZodType, {
      io: "input",
      unrepresentable: "any",
    }),
    tool.hints,
  ]);
const RELEASE_ID_INPUT = /\b(releaseIds?|affectedRelease)\b/i;
const CYCLE_ID_INPUT = /\b(cycleIds?|affectedCycles)\b/i;

describe("tools that take release or cycle IDs say where to get them", () => {
  const otherTools = TOOLS.filter(
    ({ title }) => title !== "Fetch Releases" && title !== "Fetch Cycles",
  ).map((tool) => [tool.title, inputText(tool)] as const);

  // Each 'Fetch Cycles' row also has its releaseId, so either tool will do.
  it.each(
    otherTools.filter(([, text]) => RELEASE_ID_INPUT.test(text)),
  )("'%s' names a source for its release ID", (_title, text) => {
    expect(text).toMatch(/'Fetch (Releases|Cycles)'/);
  });

  it.each(
    otherTools.filter(([, text]) => CYCLE_ID_INPUT.test(text)),
  )("'%s' names a source for its cycle IDs", (_title, text) => {
    expect(text).toContain("'Fetch Cycles'");
  });

  it("'Update Issue' takes one release ID, where 'Create Defect or Issue' takes a list", () => {
    expect(hintText("Create Defect or Issue")).toContain(
      "affectedRelease: [<releaseId>]",
    );
    expect(hintText("Update Issue")).toContain("affectedRelease: <releaseId>");
    const { affectedRelease } = schemaOf("Update Issue").shape;
    expect(affectedRelease.safeParse(3730).success).toBe(true);
    expect(affectedRelease.safeParse([3730]).success).toBe(false);
  });
});

describe("Fetch Builds", () => {
  const parse = (args: Record<string, unknown>) =>
    schemaOf("Fetch Builds").safeParse({ projectKey: "MAC", ...args });

  it("defaults to 10 builds per page", () => {
    expect(parse({}).data).toEqual({ projectKey: "MAC", limit: 10 });
  });

  it.each([
    [
      "every filter field",
      {
        filter: {
          name: "build",
          isArchived: false,
          cycleCount: 0,
          releaseCount: 2,
          associatedReleaseNames: "Release 1.0",
          defaultCycleNames: "Sprint 1",
          defaultReleaseNames: "Release 1.0",
          defaultReleaseCycles: "Release 1.0 : Sprint 1",
        },
      },
    ],
    ["the largest page", { limit: 500 }],
    ["a cursor", { next: "cursor-2" }],
  ])("accepts %s", (_label, args) => {
    expect(parse(args).error).toBeUndefined();
  });

  // A silently dropped filter would return every build as if it matched.
  it.each([
    ["a filter by build ID, which the API lacks", { filter: { buildId: 77 } }],
    ["the old JSON-string filter", { filter: "[]" }],
    ["a count that is not a whole number", { filter: { cycleCount: 1.5 } }],
    ["a null count", { filter: { cycleCount: null } }],
    ["a blank count", { filter: { releaseCount: "" } }],
    ["an unsortable field", { sort: { buildId: "DESC" } }],
    ["an empty sort", { sort: {} }],
    ["an unknown response field", { fields: ["dropID"] }],
    ["a limit above 500", { limit: 501 }],
    ["a limit below 1", { limit: 0 }],
  ])("rejects %s", (_label, args) => {
    expect(parse(args).success).toBe(false);
  });

  it("tools that take a build read the ID from 'buildId', as the API returns it", () => {
    const bulkUpdate = "Bulk Update Test Case Execution Status";
    const guidance = [
      hintText(bulkUpdate),
      schemaOf(bulkUpdate).shape.dropID.description,
      hintText("Import Automation Test Results"),
      schemaOf("Import Automation Test Results").shape.buildID.description,
    ];
    for (const text of guidance) {
      expect(text).toMatch(/buildId.*'Fetch Builds'|'Fetch Builds'.*buildId/);
      expect(text).not.toContain("data[<index>].dropID");
    }
  });

  it("warns that buildID in the cycle tools is a cycle ID, not a buildId", () => {
    const text = hintText("Fetch Builds");
    expect(text).toContain("'Update Cycle'");
    expect(text).toContain("'Create Test Suite'");
    expect(text).toContain("CYCLE ID");
  });
});

describe("Fetch Platforms", () => {
  const parse = (args: Record<string, unknown>) =>
    schemaOf("Fetch Platforms").safeParse({ projectKey: "MAC", ...args });

  it("defaults to 10 platforms per page", () => {
    expect(parse({}).data).toEqual({ projectKey: "MAC", limit: 10 });
  });

  it.each([
    [
      "every filter field",
      {
        filter: {
          platformId: "15",
          name: "chrome",
          createdBy: "jdoe",
          platformAttributes: "OS : Windows",
          isArchived: false,
          createdDate: "2026-03-16",
        },
      },
    ],
    [
      "an open-ended date range",
      { filter: { createdDate: { from: "2026-03-16" } } },
    ],
    ["the largest page", { limit: 500 }],
    ["a cursor", { next: "cursor-2" }],
  ])("accepts %s", (_label, args) => {
    expect(parse(args).error).toBeUndefined();
  });

  // A silently dropped filter would return every platform as if it matched.
  it.each([
    ["an unknown filter field", { filter: { platformID: 15 } }],
    ["the old JSON-string filter", { filter: "[]" }],
    [
      "an unknown date range key",
      { filter: { createdDate: { after: "2026-03-16" } } },
    ],
    [
      "a date that is not yyyy-MM-dd",
      { filter: { createdDate: "16-03-2026" } },
    ],
    ["an unsortable field", { sort: { createdDate: "ASC" } }],
    ["two sort fields", { sort: { name: "ASC", platformId: "DESC" } }],
    ["an empty sort", { sort: {} }],
    ["an unknown response field", { fields: ["platformID"] }],
    ["a limit above 500", { limit: 501 }],
    ["a limit below 1", { limit: 0 }],
  ])("rejects %s", (_label, args) => {
    expect(parse(args).success).toBe(false);
  });

  it("tools that link platforms read the ID from 'platformId', as the API returns it", () => {
    const linkTool = "Link Platforms to Test Suite";
    const guidance = [
      hintText("Create Test Suite"),
      hintText(linkTool),
      schemaOf(linkTool).shape.qmPlatformId.description,
    ];
    for (const text of guidance) {
      expect(text).toMatch(/data\[<index>\]\.platformId|<platformId>/);
      expect(text).not.toMatch(/data\[<index>\]\.platformID|<platformID>/);
    }
  });
});

it.each([
  "Fetch Builds",
  "Fetch Platforms",
])("'%s' says createdDate is in UTC", (title) => {
  expect(toolByTitle(title).outputDescription).toContain(
    "createdDate is in UTC, as yyyy-MM-dd HH:mm:ss",
  );
});

describe("Create/Update tool schemas", () => {
  // `text` holds non-ID fields; every value in `ids` must be accepted both as a
  // number and as a numeric string.
  it.each([
    [
      "Create Test Case",
      { name: "x", skipSteps: true },
      {
        priority: 2025268,
        testcaseOwner: 1467,
        testCaseState: 2025271,
        testCaseType: 2025282,
        testingType: 2025275,
      },
    ],
    [
      "Create Test Suite",
      { name: "x" },
      { testsuiteOwner: 6963, testSuiteState: 505035 },
    ],
    [
      "Create Requirement",
      { name: "x" },
      { priority: 688864, requirementOwner: 8, requirementState: 688912 },
    ],
    [
      "Create Defect or Issue",
      { summary: "Login Issue" },
      {
        issueType: 2231983,
        issuePriority: 2231988,
        issueOwner: 15112,
        tcRunID: 567890,
      },
    ],
    [
      "Update Test Case",
      { name: "x" },
      { tcID: 1, tcVersionID: 2, tcVersion: 3 },
    ],
    ["Update Requirement", {}, { rqId: 10, rqVersionId: 20 }],
    ["Update Test Suite", { entityKey: "MAC-TS-7" }, { id: 7 }],
  ])("'%s' accepts IDs as numbers and as numeric strings", (title, text, ids) => {
    const input = { projectKey: "MAC", ...text };
    const stringIds = Object.fromEntries(
      Object.entries(ids).map(([key, id]) => [key, String(id)]),
    );
    expect(schemaOf(title).parse({ ...input, ...ids })).toMatchObject(ids);
    expect(schemaOf(title).parse({ ...input, ...stringIds })).toMatchObject(
      ids,
    );
  });

  it("leaves optional fields the caller omitted unset", () => {
    expect(
      schemaOf("Create Test Case").parse({
        projectKey: "MAC",
        name: "x",
        skipSteps: true,
      }),
    ).not.toHaveProperty("component");
    expect(
      schemaOf("Update Test Case").parse({
        projectKey: "MAC",
        tcID: 1,
        tcVersionID: 2,
      }).tcVersion,
    ).toBeUndefined();
  });

  it.each([
    ["Create Test Suite", "name", {}],
    ["Create Defect or Issue", "issueType", { summary: "x", issuePriority: 1 }],
  ])("'%s' still requires %s", (title, field, args) => {
    const { error } = schemaOf(title).safeParse({ projectKey: "MAC", ...args });
    expect(error?.issues.map((i: any) => i.path.join("."))).toEqual([field]);
  });
});
