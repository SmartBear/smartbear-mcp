import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRequirement } from "../client/requirement.js";
import { TOOLS } from "../client/tools/index.js";
import { fetchUdfLayout } from "../client/udf.js";
import { CreateRequirementArgsSchema } from "../types/common.js";

vi.mock("../client/udf.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../client/udf.js")>()),
  fetchUdfLayout: vi.fn(),
}));

const token = "fake-token";
const baseUrl = "https://qmetry.example";
const projectKey = "TEST_PROJECT";

const mockOk = (data: any) => ({
  ok: true,
  json: async () => data,
  text: async () => JSON.stringify(data),
});

const notSynced = {
  isExtTrackerConfigured: false,
  extTrackerType: 0,
  isRQConfigured: false,
};

const layout = (overrides: Record<string, any> = {}) => ({
  systemFields: [],
  fields: [],
  defaultValues: {},
  ...overrides,
});

/**
 * Answers the gate's applicationContext (isRQConfigured) and
 * externalTrackerInfo (tracker flags) GETs from `flags`; every other request
 * gets `{ id: 2073 }`.
 */
const routeFetch = (flags: typeof notSynced) => {
  global.fetch = vi.fn().mockImplementation(async (url: string) => {
    if (url.endsWith("/rest/admin/v1/applicationContext")) {
      return mockOk({ projectInfo: { isRQConfigured: flags.isRQConfigured } });
    }
    if (url.endsWith("/rest/admin/project/externalTrackerInfo")) {
      return mockOk({
        isExtTrackerConfigured: flags.isExtTrackerConfigured,
        extTrackerType: flags.extTrackerType,
      });
    }
    return mockOk({ id: 2073 });
  });
};

const createCall = () =>
  (global.fetch as any).mock.calls.find(
    ([url, init]: [string, any]) =>
      url === `${baseUrl}/rest/requirements` && init.method === "POST",
  );
const sentBody = () => JSON.parse(createCall()[1].body as string);

describe("createRequirement UDF preflight", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    routeFetch(notSynced);
    (fetchUdfLayout as any).mockResolvedValue(layout());
  });

  it("fetches the RQ ADD layout and fills UDF defaults the caller left empty, but not system-field defaults", async () => {
    (fetchUdfLayout as any).mockResolvedValue(
      layout({
        systemFields: [{ name: "priority", fieldTypeName: "LOOKUPLIST" }],
        fields: [{ name: "str1", label: "Area", isMandatory: false }],
        defaultValues: { str1: "Payments", lookup2: 77, priority: 5 },
      }),
    );

    await createRequirement(token, baseUrl, projectKey, {
      name: "Login",
      udfFields: { lookup2: 9 },
    } as any);

    expect(fetchUdfLayout).toHaveBeenCalledWith(token, baseUrl, projectKey, {
      entityType: "RQ",
      pageName: "ADD",
    });
    const body = sentBody();
    expect(body.str1).toBe("Payments"); // UDF default applied
    expect(body.lookup2).toBe(9); // caller value wins
    expect(body).not.toHaveProperty("priority"); // system default untouched
  });

  it("stops without creating and names the mandatory UDFs that have no value or default", async () => {
    (fetchUdfLayout as any).mockResolvedValue(
      layout({
        fields: [
          { name: "str1", label: "Area", isMandatory: true },
          { name: "str2", label: "Risk", isMandatory: true },
          { name: "str3", label: "Note", isMandatory: false },
        ],
        defaultValues: { str2: "Low" },
      }),
    );

    await expect(
      createRequirement(token, baseUrl, projectKey, { name: "Login" } as any),
    ).rejects.toThrow(
      "[createRequirement] Missing mandatory fields: Area. No requirement was created. Ask the user",
    );
    expect(createCall()).toBeUndefined();
  });

  it("creates when the user supplied every mandatory UDF", async () => {
    (fetchUdfLayout as any).mockResolvedValue(
      layout({ fields: [{ name: "str1", label: "Area", isMandatory: true }] }),
    );

    const result = await createRequirement(token, baseUrl, projectKey, {
      name: "Login",
      udfFields: { str1: "Auth" },
    } as any);

    expect(result).toEqual({ id: 2073 });
    expect(sentBody().str1).toBe("Auth");
  });

  it("uses a layout passed in the context instead of fetching it again", async () => {
    await createRequirement(
      token,
      baseUrl,
      projectKey,
      { name: "Login" } as any,
      {
        udfLayout: layout({ defaultValues: { str1: "From context" } }) as any,
      },
    );

    expect(fetchUdfLayout).not.toHaveBeenCalled();
    expect(sentBody().str1).toBe("From context");
  });

  it("still creates the requirement when the layout fetch fails (best-effort preflight)", async () => {
    (fetchUdfLayout as any).mockRejectedValue(new Error("layout down"));

    const result = await createRequirement(token, baseUrl, projectKey, {
      name: "Login",
    } as any);

    expect(result).toEqual({ id: 2073 });
    expect(sentBody()).toMatchObject({ name: "Login" });
  });

  it("does not fetch the layout when the Jira/Azure sync gate blocks the create", async () => {
    routeFetch({
      isExtTrackerConfigured: true,
      extTrackerType: 1,
      isRQConfigured: true,
    });

    await expect(
      createRequirement(token, baseUrl, projectKey, { name: "Login" } as any),
    ).rejects.toThrow("Blocked");
    expect(fetchUdfLayout).not.toHaveBeenCalled();
    expect(createCall()).toBeUndefined();
  });
});

describe("Create Requirement descriptor", () => {
  const tool = TOOLS.find((t) => t.title === "Create Requirement");
  if (!tool) throw new Error("Create Requirement tool not registered");

  it("has examples that all validate against the input schema", () => {
    for (const example of tool.examples ?? []) {
      expect(
        CreateRequirementArgsSchema.safeParse(example.parameters).success,
        example.description,
      ).toBe(true);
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

  it("accepts owner/state/priority IDs sent as strings", () => {
    expect(
      CreateRequirementArgsSchema.parse({
        projectKey: "MAC",
        name: "x",
        priority: "688864",
        requirementOwner: "8",
        requirementState: "688912",
      }),
    ).toMatchObject({
      priority: 688864,
      requirementOwner: 8,
      requirementState: 688912,
    });
  });
});
