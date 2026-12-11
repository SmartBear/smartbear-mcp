import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertModuleNotIntegrated,
  findIntegrationBlock,
  INTEGRATION_BLOCKED_CODE,
} from "../client/integration-gate";
import { createIssue, updateIssue } from "../client/issues";
import { updateRequirement } from "../client/requirement";
import {
  findMandatoryFieldsEmptiedByUpdate,
  MANDATORY_FIELD_EMPTY_ON_UPDATE_CODE,
  mandatoryFieldsEmptyResult,
} from "../client/update-preflight";

const token = "test-token";
const baseUrl = "https://testqmetry.qmetry.com";
const projectKey = "MAC";

const mockOk = (data: unknown) => ({
  ok: true,
  status: 200,
  headers: new Map([["content-type", "application/json"]]),
  json: async () => data,
  text: async () => JSON.stringify(data),
});

const notIntegrated = { isExtTrackerConfigured: false, extTrackerType: 0 };
const jira = { isExtTrackerConfigured: true, extTrackerType: 1 };
const azure = { isExtTrackerConfigured: true, extTrackerType: 3 };
const otherTracker = { isExtTrackerConfigured: true, extTrackerType: 7 };

const requestUrls = () =>
  (global.fetch as any).mock.calls.map((c: any[]) => String(c[0]));

describe("findIntegrationBlock", () => {
  it.each([
    ["Jira", jira, "Jira"],
    ["Azure", azure, "Azure"],
    ["an unknown tracker type", otherTracker, "an external tracker"],
  ])("blocks issues when the project uses %s", (_name, info, expected) => {
    expect(findIntegrationBlock(info, "IS")).toBe(expected);
  });

  it("blocks issues on isExtTrackerConfigured alone, whatever isRQConfigured says", () => {
    expect(findIntegrationBlock({ ...jira, isRQConfigured: false }, "IS")).toBe(
      "Jira",
    );
  });

  it("allows issues when no external tracker is configured", () => {
    expect(findIntegrationBlock(notIntegrated, "IS")).toBeNull();
    expect(findIntegrationBlock({}, "IS")).toBeNull();
    expect(findIntegrationBlock(undefined, "IS")).toBeNull();
  });

  it("blocks requirements only when the Requirement module is synced too", () => {
    expect(findIntegrationBlock({ ...jira, isRQConfigured: true }, "RQ")).toBe(
      "Jira",
    );
    expect(findIntegrationBlock({ ...azure, isRQConfigured: true }, "RQ")).toBe(
      "Azure",
    );
    expect(
      findIntegrationBlock({ ...jira, isRQConfigured: false }, "RQ"),
    ).toBeNull();
    // Requirement gate keeps its Jira/Azure-only behaviour.
    expect(
      findIntegrationBlock({ ...otherTracker, isRQConfigured: true }, "RQ"),
    ).toBeNull();
  });
});

describe("assertModuleNotIntegrated", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reuses context.projectInfo without a request", async () => {
    global.fetch = vi.fn();
    await expect(
      assertModuleNotIntegrated(
        token,
        baseUrl,
        projectKey,
        "IS",
        "updateIssue",
        "updated",
        { projectInfo: jira },
      ),
    ).rejects.toThrow(INTEGRATION_BLOCKED_CODE);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("fetches only the tracker flags for issues when no context is given", async () => {
    global.fetch = vi.fn().mockResolvedValue(mockOk(notIntegrated));
    await assertModuleNotIntegrated(
      token,
      baseUrl,
      projectKey,
      "IS",
      "updateIssue",
      "updated",
    );
    expect(requestUrls()).toEqual([
      `${baseUrl}/rest/admin/project/externalTrackerInfo`,
    ]);
  });

  /** Answers applicationContext with `projectInfo` and externalTrackerInfo with `tracker`. */
  const routeGateFetch = (
    projectInfo: Record<string, unknown>,
    tracker: Record<string, unknown> | Error,
  ) =>
    vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith("/rest/admin/v1/applicationContext")) {
        return mockOk({ projectInfo });
      }
      if (tracker instanceof Error) {
        return {
          ok: false,
          status: 500,
          headers: new Map([["content-type", "text/plain"]]),
          text: async () => tracker.message,
        };
      }
      return mockOk(tracker);
    });

  it("fetches the project context and tracker flags for requirements", async () => {
    global.fetch = routeGateFetch({ isRQConfigured: true }, jira);
    await expect(
      assertModuleNotIntegrated(
        token,
        baseUrl,
        projectKey,
        "RQ",
        "updateRequirement",
        "updated",
      ),
    ).rejects.toThrow(INTEGRATION_BLOCKED_CODE);
    expect(requestUrls().sort()).toEqual([
      `${baseUrl}/rest/admin/project/externalTrackerInfo`,
      `${baseUrl}/rest/admin/v1/applicationContext`,
    ]);
  });

  it("allows requirements when the Requirement module isn't synced", async () => {
    global.fetch = routeGateFetch({ isRQConfigured: false }, jira);
    await expect(
      assertModuleNotIntegrated(
        token,
        baseUrl,
        projectKey,
        "RQ",
        "updateRequirement",
        "updated",
      ),
    ).resolves.toBeUndefined();
  });

  it("fails closed for requirements when the tracker lookup fails", async () => {
    global.fetch = routeGateFetch({ isRQConfigured: false }, new Error("boom"));
    await expect(
      assertModuleNotIntegrated(
        token,
        baseUrl,
        projectKey,
        "RQ",
        "updateRequirement",
        "updated",
      ),
    ).rejects.toThrow();
  });
});

describe("issue create/update integration gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["Jira", jira],
    ["Azure", azure],
  ])("refuses Update Issue for a %s-integrated project without sending the update", async (tracker, info) => {
    global.fetch = vi.fn().mockResolvedValue(mockOk(info));

    await expect(
      updateIssue(token, baseUrl, projectKey, {
        DefectId: 118150,
        summary: "x",
      } as any),
    ).rejects.toThrow(
      `[updateIssue] Blocked: The Issue module of this project is integrated with ${tracker}.`,
    );
    // Only the externalTrackerInfo request — no PUT.
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("refuses Create Defect or Issue for an integrated project before the UDF layout fetch", async () => {
    global.fetch = vi.fn();

    await expect(
      createIssue(
        token,
        baseUrl,
        projectKey,
        { issueType: 1, issuePriority: 2, summary: "Login Issue" } as any,
        { projectInfo: jira },
      ),
    ).rejects.toThrow(
      "[createIssue] Blocked: The Issue module of this project is integrated with Jira.",
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("updates an internal issue: externalTrackerInfo then PUT", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(mockOk(notIntegrated))
      .mockResolvedValueOnce(mockOk({ success: true }));

    await updateIssue(token, baseUrl, projectKey, {
      DefectId: 118150,
      summary: "Updated",
    } as any);

    expect(global.fetch).toHaveBeenCalledTimes(2);
    const [, putInit] = (global.fetch as any).mock.calls[1];
    expect(putInit.method).toBe("PUT");
    expect(JSON.parse(putInit.body)).toMatchObject({
      DefectId: 118150,
      summary: "Updated",
    });
  });

  it("updates an internal issue with only the PUT when the orchestrator passes project info", async () => {
    global.fetch = vi.fn().mockResolvedValue(mockOk({ success: true }));

    await updateIssue(
      token,
      baseUrl,
      projectKey,
      { DefectId: 118150, summary: "Updated" } as any,
      { projectInfo: notIntegrated },
    );

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect((global.fetch as any).mock.calls[0][1].method).toBe("PUT");
  });

  it("fails closed when externalTrackerInfo fails", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      headers: new Map([["content-type", "text/plain"]]),
      text: async () => "boom",
    });

    await expect(
      updateIssue(token, baseUrl, projectKey, { DefectId: 1 } as any),
    ).rejects.toThrow();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});

describe("requirement gate reuses the orchestrator's project info", () => {
  it("sends only the PUT when context.projectInfo is passed", async () => {
    global.fetch = vi.fn().mockResolvedValue(mockOk({ success: true }));

    await updateRequirement(
      token,
      baseUrl,
      projectKey,
      { rqId: 1, rqVersionId: 2, name: "Renamed" } as any,
      { projectInfo: { ...notIntegrated, isRQConfigured: false } },
    );

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect((global.fetch as any).mock.calls[0][1].method).toBe("PUT");
  });

  it("lets explicit top-level fields win over same-named udfFields keys", async () => {
    global.fetch = vi.fn().mockResolvedValue(mockOk({ success: true }));

    await updateRequirement(
      token,
      baseUrl,
      projectKey,
      {
        rqId: 1,
        rqVersionId: 2,
        name: "Explicit",
        udfFields: { name: "From UDF", rq_text: "v" },
      } as any,
      { projectInfo: notIntegrated },
    );

    const body = JSON.parse((global.fetch as any).mock.calls[0][1].body);
    expect(body.name).toBe("Explicit");
    expect(body.rq_text).toBe("v");
  });
});

describe("findMandatoryFieldsEmptiedByUpdate", () => {
  const layout = {
    systemFields: [
      {
        name: "priority",
        label: "Priority",
        fieldTypeName: "LOOKUPLIST",
        isMandatory: true,
      },
      { name: "component", label: "Labels", isMandatory: false },
    ],
    fields: [
      {
        name: "severity",
        label: "Severity",
        fieldTypeName: "LOOKUPLIST",
        isMandatory: true,
      },
    ],
  };

  it("ignores mandatory fields the update leaves out", () => {
    expect(
      findMandatoryFieldsEmptiedByUpdate({ tcID: 1, name: "x" }, layout),
    ).toEqual([]);
  });

  it("ignores optional fields sent empty", () => {
    expect(
      findMandatoryFieldsEmptiedByUpdate({ component: [] }, layout),
    ).toEqual([]);
  });

  it.each([
    ["top-level null", { priority: null }],
    ["udfFields empty string", { udfFields: { severity: "  " } }],
    [
      "UDF wrapper null value",
      { UDF: { severity: { fieldID: 9, value: null } } },
    ],
    ["empty array", { priority: [] }],
  ])("reports a mandatory field sent as %s", (_label, args) => {
    const emptied = findMandatoryFieldsEmptiedByUpdate(args, layout);
    expect(emptied).toHaveLength(1);
  });

  it("accepts mandatory fields sent with a value", () => {
    expect(
      findMandatoryFieldsEmptiedByUpdate(
        {
          priority: 5,
          udfFields: { severity: 3 },
          UDF: { severity: { fieldID: 9, value: 3 } },
        },
        layout,
      ),
    ).toEqual([]);
  });

  it("builds a refusal that tells the model to ask the user", () => {
    const result = mandatoryFieldsEmptyResult("test case", [
      { name: "severity", label: "Severity", fieldType: "LOOKUPLIST" },
    ]);
    expect(result.success).toBe(false);
    expect(result.code).toBe(MANDATORY_FIELD_EMPTY_ON_UPDATE_CODE);
    expect(result.message).toContain("Severity (LOOKUPLIST)");
    expect(result.message).toContain(
      "the test case cannot be updated without it",
    );
  });
});
