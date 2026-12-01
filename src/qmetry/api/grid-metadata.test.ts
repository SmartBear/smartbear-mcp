import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchTestCases } from "../client/testcase.js";
import { fetchTestCaseRunsByTestSuiteRun } from "../client/testsuite.js";
import { TOOLS } from "../client/tools/index.js";

const token = "fake-token";
const baseUrl = "https://qmetry.example";
const projectKey = "TEST_PROJECT";

const mockOk = (data: unknown) => ({
  ok: true,
  json: async () => data,
  text: async () => JSON.stringify(data),
});

/** Grid-only blocks QMetry adds to list responses (shape taken from a real instance, values anonymised). */
const gridBlocks = {
  filterTemplate: [
    {
      field: "TC_Type",
      isUDF: true,
      fieldType: "list",
      displayName: "Type",
    },
  ],
  columns: {
    visibleColumns: [
      { field: "entityKey", order: 1, width: "150", displayName: "Entity Key" },
    ],
    hiddenColumns: [{ field: "TC_Type", order: 2, width: "100" }],
  },
};

describe("Fetch Test Cases / Fetch Test Case Runs drop filterTemplate and columns", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("fetchTestCases removes filterTemplate and columns and keeps everything else", async () => {
    const row = { tcID: 101, tcVersionID: 201, entityKey: "TP-TC-1" };
    const rest = { data: [row], total: 1, viewId: 89911, filter: "[]" };
    global.fetch = vi
      .fn()
      .mockResolvedValue(mockOk({ ...rest, ...gridBlocks }));

    const result = await fetchTestCases(token, baseUrl, projectKey, {
      folderPath: "",
    } as any);

    expect((global.fetch as any).mock.calls[0][0]).toBe(
      `${baseUrl}/rest/testcases/list/viewColumns`,
    );
    expect(result).toEqual(rest);
  });

  it("fetchTestCaseRunsByTestSuiteRun removes filterTemplate and columns and keeps run IDs and flags", async () => {
    const row = {
      tcRunID: 42837565,
      tsRunID: 9001,
      tcID: 101,
      tcVersionID: 201,
      entityKey: "TP-TC-1",
      runStatus: "Passed",
      udfjson: '{"TRString":"<p>note</p>"}',
    };
    const rest = { data: [row], total: 1, hasTcRunUdf: true, viewId: 90186 };
    global.fetch = vi
      .fn()
      .mockResolvedValue(mockOk({ ...rest, ...gridBlocks }));

    const result = await fetchTestCaseRunsByTestSuiteRun(
      token,
      baseUrl,
      projectKey,
      { tsrunID: "9001" } as any,
    );

    expect(result).toEqual(rest);
  });

  it("the Test Case Runs formatResponse still builds testRunUdfs from the trimmed response", async () => {
    const tool = TOOLS.find(
      (t) => t.title === "Fetch Test Case Runs by Test Suite Run",
    );
    global.fetch = vi.fn().mockResolvedValue(
      mockOk({
        data: [{ tcRunID: 1, udfjson: '{"TRString":"<p>note</p>"}' }],
        total: 1,
        hasTcRunUdf: true,
        ...gridBlocks,
      }),
    );

    const raw = await fetchTestCaseRunsByTestSuiteRun(
      token,
      baseUrl,
      projectKey,
      { tsrunID: "9001" } as any,
    );
    const formatted = tool?.formatResponse?.(raw);

    expect(formatted).not.toHaveProperty("filterTemplate");
    expect(formatted).not.toHaveProperty("columns");
    expect(formatted.data[0]).toEqual({
      tcRunID: 1,
      testRunUdfs: { TRString: "note" },
    });
  });

  it("the Test Case Runs hints say where UDF field keys come from now that filterTemplate is gone", () => {
    const tool = TOOLS.find(
      (t) => t.title === "Fetch Test Case Runs by Test Suite Run",
    );
    const hints = (tool?.hints ?? []).join("\n");

    expect(hints).toContain("Fetch Test Run UDF Metadata");
    expect(hints).not.toContain("FETCH_CUSTOM_LIST_ITEMS");
  });
});
