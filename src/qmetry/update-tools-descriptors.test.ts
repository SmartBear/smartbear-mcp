import { describe, expect, it } from "vitest";
import { TOOLS } from "./client/tools/index";

const toolByTitle = (title: string) => {
  const tool = TOOLS.find((t) => t.title === title);
  if (!tool) throw new Error(`Tool not found: ${title}`);
  return tool;
};

const UPDATE_TOOLS = [
  "Update Test Case",
  "Update Test Suite",
  "Update Requirement",
  "Update Issue",
];
const TOUCHED_TOOLS = [
  ...UPDATE_TOOLS,
  "Create Requirement",
  "Create Defect or Issue",
];

describe("Update tool descriptors", () => {
  it.each(
    TOUCHED_TOOLS,
  )("every example of '%s' passes its input schema", (title) => {
    const tool = toolByTitle(title);
    const failures = (tool.examples ?? []).flatMap((ex) => {
      const r = (tool.inputSchema as any).safeParse(ex.parameters);
      return r.success
        ? []
        : [
            `${ex.description}: ${r.error.issues.map((i: any) => i.path.join(".")).join(", ")}`,
          ];
    });
    expect(failures).toEqual([]);
  });

  it.each(
    UPDATE_TOOLS,
  )("'%s' has no blank or banner-only hints (hints render on one line)", (title) => {
    const hints = toolByTitle(title).hints ?? [];
    expect(hints.length).toBeGreaterThan(0);
    for (const hint of hints) {
      expect(hint.trim()).not.toBe("");
      expect(hint).not.toMatch(/^===|^[╔║╚]/);
    }
  });

  it.each(
    UPDATE_TOOLS,
  )("'%s' never tells the model to fill in defaults for unset fields", (title) => {
    const text = JSON.stringify(toolByTitle(title).hints);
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
    const tool = toolByTitle(title);
    expect(tool.summary).toContain("INTERNAL");
    expect(JSON.stringify(tool.hints)).toContain(hint);
  });

  it("Update Test Case is marked destructive (removeSteps deletes steps)", () => {
    expect(toolByTitle("Update Test Case").destructive).toBe(true);
  });

  it("Update Test Case keeps the step-ID and version-sync rules", () => {
    const text = JSON.stringify(toolByTitle("Update Test Case").hints);
    expect(text).toContain("tcStepID");
    expect(text).toContain("DUPLICATES");
    expect(text).toContain("TC.VERSION_NOT_SYNCED");
    expect(text).toContain("withVersion: true");
    expect(text).toContain("never invent extra");
  });
});

describe("Update tool schemas: backward compatibility", () => {
  it("still accepts the old numeric inputs", () => {
    expect(
      (toolByTitle("Update Test Case").inputSchema as any).safeParse({
        projectKey: "MAC",
        tcID: 1,
        tcVersionID: 2,
        tcVersion: 1,
        name: "x",
      }).success,
    ).toBe(true);
    expect(
      (toolByTitle("Update Requirement").inputSchema as any).safeParse({
        projectKey: "MAC",
        rqId: 1,
        rqVersionId: 2,
      }).success,
    ).toBe(true);
    expect(
      (toolByTitle("Update Test Suite").inputSchema as any).safeParse({
        projectKey: "MAC",
        id: 1,
        entityKey: "MAC-TS-1",
      }).success,
    ).toBe(true);
  });

  it("now also accepts numeric IDs sent as strings", () => {
    const tc = (toolByTitle("Update Test Case").inputSchema as any).parse({
      projectKey: "MAC",
      tcID: "1",
      tcVersionID: "2",
      tcVersion: "3",
    });
    expect([tc.tcID, tc.tcVersionID, tc.tcVersion]).toEqual([1, 2, 3]);

    const rq = (toolByTitle("Update Requirement").inputSchema as any).parse({
      projectKey: "MAC",
      rqId: "10",
      rqVersionId: "20",
    });
    expect([rq.rqId, rq.rqVersionId]).toEqual([10, 20]);

    const ts = (toolByTitle("Update Test Suite").inputSchema as any).parse({
      projectKey: "MAC",
      id: "7",
      entityKey: "MAC-TS-7",
    });
    expect(ts.id).toBe(7);
  });

  it("keeps tcVersion optional", () => {
    const tc = (toolByTitle("Update Test Case").inputSchema as any).parse({
      projectKey: "MAC",
      tcID: 1,
      tcVersionID: 2,
    });
    expect(tc.tcVersion).toBeUndefined();
  });
});
