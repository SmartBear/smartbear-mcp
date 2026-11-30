import { describe, expect, it } from "vitest";
import { TOOLS } from "./client/tools/index.js";
import {
  CreateTestCaseArgsSchema,
  CreateTestSuiteArgsSchema,
} from "./types/common.js";

const titles = new Set(TOOLS.map((t) => t.title));

describe.each([
  ["Create Test Case", CreateTestCaseArgsSchema],
  ["Create Test Suite", CreateTestSuiteArgsSchema],
])("%s descriptor", (title, schema) => {
  const tool = TOOLS.find((t) => t.title === title);
  if (!tool) throw new Error(`${title} tool not registered`);

  it("has examples that all validate against the input schema", () => {
    expect(tool.examples?.length).toBeGreaterThan(0);
    for (const example of tool.examples ?? []) {
      const parsed = schema.safeParse(example.parameters);
      expect(parsed.success, example.description).toBe(true);
    }
  });

  it("only names tools that exist in hints", () => {
    const named = (tool.hints ?? [])
      .join(" ")
      .match(/'((?:Fetch|Update|Create|Link) [^']+)'/g);
    expect(named?.length).toBeGreaterThan(0);
    for (const quoted of named ?? []) {
      expect(titles, quoted).toContain(quoted.slice(1, -1));
    }
  });
});

describe("Create Test Case / Create Test Suite ID coercion", () => {
  it("Create Test Case accepts system field IDs sent as strings", () => {
    const parsed = CreateTestCaseArgsSchema.parse({
      projectKey: "MAC",
      name: "x",
      skipSteps: true,
      priority: "2025268",
      testcaseOwner: "1467",
      testCaseState: "2025271",
      testCaseType: "2025282",
      testingType: "2025275",
    });
    expect(parsed).toMatchObject({
      priority: 2025268,
      testcaseOwner: 1467,
      testCaseState: 2025271,
      testCaseType: 2025282,
      testingType: 2025275,
    });
    expect(parsed).not.toHaveProperty("component");
  });

  it("Create Test Suite accepts owner/state IDs sent as strings and still requires name", () => {
    const parsed = CreateTestSuiteArgsSchema.parse({
      projectKey: "MAC",
      name: "x",
      testsuiteOwner: "6963",
      testSuiteState: "505035",
    });
    expect(parsed).toMatchObject({
      testsuiteOwner: 6963,
      testSuiteState: 505035,
    });
    expect(
      CreateTestSuiteArgsSchema.safeParse({ projectKey: "MAC" }).success,
    ).toBe(false);
  });
});
