import { beforeEach, describe, expect, it, vi } from "vitest";
import { createIssue } from "../client/issues.js";
import { TOOLS } from "../client/tools/index.js";
import { fetchUdfLayout } from "../client/udf.js";
import { CreateIssueArgsSchema } from "../types/common.js";

vi.mock("../client/udf.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../client/udf.js")>();
  return { ...actual, fetchUdfLayout: vi.fn() };
});

const token = "fake-token";
const baseUrl = "https://qmetry.example";
const projectKey = "TEST_PROJECT";

const mockOk = (data: any) => ({
  ok: true,
  json: async () => data,
  text: async () => JSON.stringify(data),
});

const required = { issueType: 11, issuePriority: 22, summary: "Login Issue" };

// Project info for an internal (not Jira/Azure-integrated) Issue module, passed
// as context so the integration gate needs no getinfo request in these tests.
const internal = { projectInfo: { isExtTrackerConfigured: false } };

const layout = (overrides: Record<string, any> = {}) => ({
  systemFields: [],
  fields: [],
  defaultValues: {},
  ...overrides,
});

const sentBody = () =>
  JSON.parse((global.fetch as any).mock.calls[0][1].body as string);

describe("createIssue", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    global.fetch = vi.fn().mockResolvedValue(mockOk({ id: 1, dfid: 101 }));
    (fetchUdfLayout as any).mockResolvedValue(layout());
  });

  it.each([
    ["issueType", { issuePriority: 22, summary: "x" }],
    ["issuePriority", { issueType: 11, summary: "x" }],
    ["summary", { issueType: 11, issuePriority: 22 }],
  ])("throws when required '%s' is missing, without calling QMetry", async (field, payload) => {
    await expect(
      createIssue(token, baseUrl, projectKey, payload as any),
    ).rejects.toThrow(
      `[createIssue] Missing or invalid required parameter: '${field}'`,
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("POSTs to the issue endpoint with udfFields flattened onto the body root", async () => {
    await createIssue(
      token,
      baseUrl,
      projectKey,
      {
        ...required,
        udfFields: { str1: "hello", lookup19: 5 },
      } as any,
      internal,
    );

    expect(fetchUdfLayout).toHaveBeenCalledWith(token, baseUrl, projectKey, {
      entityType: "IS",
      pageName: "ADD",
    });
    const [url, init] = (global.fetch as any).mock.calls[0];
    expect(url).toBe(`${baseUrl}/rest/issues`);
    expect(init.method).toBe("POST");
    expect(init.headers.project).toBe(projectKey);
    const body = sentBody();
    expect(body).toEqual({ ...required, str1: "hello", lookup19: 5 });
    expect(body).not.toHaveProperty("udfFields");
    expect(body).not.toHaveProperty("projectKey");
    expect(body).not.toHaveProperty("baseUrl");
  });

  it("applies layout defaults only to fields the caller left empty, wrapping system MULTILOOKUPLIST defaults in an array", async () => {
    (fetchUdfLayout as any).mockResolvedValue(
      layout({
        systemFields: [
          {
            name: "component",
            label: "Labels",
            fieldTypeName: "MULTILOOKUPLIST",
          },
          { name: "issueOwner", label: "Owner", fieldTypeName: "LOOKUPLIST" },
        ],
        defaultValues: {
          component: 5232632,
          issueOwner: 999,
          str1: "Tony Stark",
          lookup19: 5232630,
        },
      }),
    );

    await createIssue(
      token,
      baseUrl,
      projectKey,
      {
        ...required,
        issueOwner: 15112,
        udfFields: { lookup19: 7 },
      } as any,
      internal,
    );

    expect(sentBody()).toEqual({
      ...required,
      issueOwner: 15112, // caller value wins over default
      lookup19: 7, // caller UDF value wins over default
      component: [5232632], // system MULTILOOKUPLIST default wrapped
      str1: "Tony Stark", // non-mandatory UDF default still applied
    });
  });

  it("throws a mandatory-fields error naming the labels and does not create the issue", async () => {
    (fetchUdfLayout as any).mockResolvedValue(
      layout({
        systemFields: [
          { name: "environment", label: "Environment", isMandatory: true },
        ],
        fields: [
          { name: "str1", label: "Root Cause", isMandatory: true },
          { name: "str2", label: "Optional Note", isMandatory: false },
        ],
      }),
    );

    await expect(
      createIssue(token, baseUrl, projectKey, required as any, internal),
    ).rejects.toThrow(
      "[createIssue] Missing mandatory fields: Environment, Root Cause.",
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("treats a mandatory field as satisfied when a default fills it", async () => {
    (fetchUdfLayout as any).mockResolvedValue(
      layout({
        fields: [{ name: "str1", label: "Root Cause", isMandatory: true }],
        defaultValues: { str1: "Unknown" },
      }),
    );

    await createIssue(token, baseUrl, projectKey, required as any, internal);

    expect(sentBody()).toEqual({ ...required, str1: "Unknown" });
  });

  it("uses a layout passed in the context instead of fetching it again", async () => {
    await createIssue(token, baseUrl, projectKey, required as any, {
      ...internal,
      udfLayout: layout({ defaultValues: { str1: "From context" } }) as any,
    });

    expect(fetchUdfLayout).not.toHaveBeenCalled();
    expect(sentBody()).toEqual({ ...required, str1: "From context" });
  });

  it("still creates the issue when the layout fetch fails (best-effort preflight)", async () => {
    (fetchUdfLayout as any).mockRejectedValue(new Error("layout down"));

    const result = await createIssue(
      token,
      baseUrl,
      projectKey,
      {
        ...required,
        tcRunID: 567890,
      } as any,
      internal,
    );

    expect(result).toEqual({ id: 1, dfid: 101 });
    expect(sentBody()).toEqual({ ...required, tcRunID: 567890 });
  });
});

describe("Create Defect or Issue descriptor", () => {
  const tool = TOOLS.find((t) => t.title === "Create Defect or Issue");
  if (!tool) throw new Error("Create Defect or Issue tool not registered");

  it("has examples that all validate against the input schema", () => {
    expect(tool.examples?.length).toBeGreaterThan(0);
    for (const example of tool.examples ?? []) {
      const parsed = CreateIssueArgsSchema.safeParse(example.parameters);
      expect(parsed.success, example.description).toBe(true);
    }
  });

  it("only names tools that exist in hints", () => {
    const titles = new Set(TOOLS.map((t) => t.title));
    const named = (tool.hints ?? [])
      .join(" ")
      .match(/'((?:Fetch|Update|Create|Link) [^']+)'/g);
    expect(named?.length).toBeGreaterThan(0);
    for (const quoted of named ?? []) {
      expect(titles, quoted).toContain(quoted.slice(1, -1));
    }
  });

  it("accepts numeric IDs sent as strings and still rejects missing required fields", () => {
    const parsed = CreateIssueArgsSchema.parse({
      projectKey: "MAC",
      summary: "Login Issue",
      issueType: "2231983",
      issuePriority: "2231988",
      issueOwner: "15112",
      tcRunID: "567890",
    });
    expect(parsed).toMatchObject({
      issueType: 2231983,
      issuePriority: 2231988,
      issueOwner: 15112,
      tcRunID: 567890,
    });
    expect(
      CreateIssueArgsSchema.safeParse({
        projectKey: "MAC",
        summary: "x",
        issuePriority: 1,
      }).success,
    ).toBe(false);
  });
});
