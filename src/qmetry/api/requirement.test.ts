import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createRequirement,
  fetchRequirementDetails,
  fetchRequirements,
  updateRequirement,
} from "../client/requirement.js";
import {
  baseUrl,
  jsonHeaders,
  mockFail,
  mockFetchFail,
  mockFetchOk,
  mockOk,
  projectKey,
  sentRequest,
  token,
} from "../test-helpers.js";
import { RequirementListArgsSchema } from "../types/common.js";
import { DEFAULT_REQUIREMENT_FIELDS } from "../types/requirements.js";

// linkReleaseCycleWithRequirement is covered in release-cycle-scope.test.ts and
// createRequirement's UDF-layout preflight in create-requirement.test.ts. The
// preflight is stubbed here (returns nothing → skipped) so these tests keep
// their gate-then-write fetch sequence.
vi.mock("../client/udf.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../client/udf.js")>()),
  fetchUdfLayout: vi.fn(),
}));

const fetchDetails = (payload: unknown) =>
  fetchRequirementDetails(token, baseUrl, projectKey, payload as any);

describe("requirement API clients", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe("fetchRequirements", () => {
    const projectId = 150;
    const search = (payload: Record<string, unknown>) =>
      fetchRequirements(token, baseUrl, projectKey, { projectId, ...payload });
    const sentBody = async (payload: Record<string, unknown>) => {
      mockFetchOk({ data: [], pagination: { hasMore: false } });
      await search(payload);
      return sentRequest().body;
    };

    it("searches the project's active requirements with a short field list by default", async () => {
      const response = {
        data: [{ rqID: 1, entityKey: "MAC-RQ-1", associatedVersion: 2 }],
        pagination: { hasMore: true, next: "abc" },
      };
      mockFetchOk(response);

      await expect(search({})).resolves.toEqual(response);

      const { url, method, headers, body } = sentRequest();
      expect(url).toBe(`${baseUrl}/rest/api/1/requirement/search`);
      expect(method).toBe("POST");
      expect(headers).toMatchObject({
        ...jsonHeaders,
        "User-Agent": expect.stringContaining("SmartBear MCP Server"),
      });
      expect(body).toEqual({
        projectId,
        limit: 10,
        fields: DEFAULT_REQUIREMENT_FIELDS,
        filters: { isArchived: false },
      });
    });

    it("sends the given filters, fields and archived choice", async () => {
      const filter = {
        entityKey: ["MAC-RQ-1"],
        rqIds: [19910],
        name: "+login -draft",
        priority: ["Critical", "Major"],
        requirementState: ["New"],
        requirementOwner: "admin",
        reviewStatus: "In Review",
        linkedTcCount: 0,
        version: 1,
        isArchived: true,
      };
      expect(
        await sentBody({ filter, fields: ["entityKey", "plannedDate"] }),
      ).toEqual({
        projectId,
        limit: 10,
        fields: ["entityKey", "plannedDate"],
        filters: filter,
      });
    });

    // Without quotes QMetry finds every requirement whose key has "TQM" in it.
    it("searches a Jira/Azure key as an exact phrase", async () => {
      expect(
        (await sentBody({ filter: { externalKey: "TQM-21" } })).filters,
      ).toEqual({ isArchived: false, externalKey: '"TQM-21"' });
    });

    it("converts dates to QMetry's From/To filters", async () => {
      expect(
        (
          await sentBody({
            filter: {
              createdDate: "2026-12-14",
              updatedDate: { from: "2026-12-01" },
            },
          })
        ).filters,
      ).toEqual({
        isArchived: false,
        createdDateFrom: "2026-12-14",
        createdDateTo: "2026-12-14",
        updatedDateFrom: "2026-12-01",
      });
    });

    it("sends custom field filters without replacing a standard one", async () => {
      const customFields = {
        Browser: ["Chrome", "Edge"],
        plannedDate: { from: "2026-12-01", to: "2026-12-14" },
      };
      expect(
        (
          await sentBody({
            filter: {
              requirementOwner: "admin",
              customFields: {
                ...customFields,
                requirementOwner: "x",
                isArchived: "x",
              },
            },
          })
        ).filters,
      ).toEqual({
        isArchived: false,
        requirementOwner: "admin",
        ...customFields,
      });
    });

    it.each([
      [{ folderId: 869 }, { folderId: 869, includeSubFolders: true }],
      [
        { folderPath: "/P/A", includeSubFolders: false },
        { folderPath: "/P/A", includeSubFolders: false },
      ],
    ])("searches a folder with its subfolders unless told not to: %j", async (filter, sent) => {
      expect((await sentBody({ filter })).filters).toEqual({
        isArchived: false,
        ...sent,
      });
    });

    it("asks for a later page with the project ID, cursor, limit and fields only", async () => {
      expect(
        await sentBody({
          next: "abc",
          limit: 25,
          fields: ["entityKey"],
          filter: { requirementOwner: "admin" },
        }),
      ).toEqual({ projectId, next: "abc", limit: 25, fields: ["entityKey"] });
      expect((await sentBody({ next: "abc" })).fields).toEqual(
        DEFAULT_REQUIREMENT_FIELDS,
      );
    });

    it("reports a QMetry error", async () => {
      mockFetchFail(403, "Access denied");
      await expect(search({})).rejects.toThrow(/QMetry API error 403/);
    });

    describe("input schema", () => {
      const parse = (args: Record<string, unknown>) =>
        RequirementListArgsSchema.safeParse({ projectKey: "MAC", ...args });

      it("defaults to 10 requirements per page", () => {
        expect(parse({}).data).toEqual({ projectKey: "MAC", limit: 10 });
      });

      it.each<[string, Record<string, unknown>]>([
        ["an old JSON string filter", { filter: "[]" }],
        ["an old release ID filter", { filter: { release: [55178] } }],
        ["a filter QMetry refuses", { filter: { reviewedBy: "admin" } }],
        ["a single key that is not a list", { filter: { entityKey: "R-1" } }],
        ["one priority that is not a list", { filter: { priority: "x" } }],
        ["a list of owners", { filter: { requirementOwner: ["admin"] } }],
        ["a quoted external key", { filter: { externalKey: '"TQM-21"' } }],
        ["a date that is not ISO", { filter: { createdDate: "12-14-2026" } }],
        ["two folders", { filter: { folderId: 1, folderPath: "/P" } }],
        // QMetry answers this with a 500, or finds nothing for an ISO date.
        [
          "a custom date as text",
          { filter: { customFields: { d: "12-04-2026" } } },
        ],
        // QMetry returns every requirement for limit 0.
        ["a limit of 0", { limit: 0 }],
        ["a limit above 500", { limit: 501 }],
        ["an empty field list", { fields: [] }],
      ])("rejects %s", (_label, args) => {
        expect(parse(args).success).toBe(false);
      });
    });
  });

  // Both read the integration flags first (isRQConfigured from
  // applicationContext, the tracker flags from externaltracker, in parallel),
  // then send the actual create/update request.
  describe.each([
    {
      fn: "createRequirement",
      write: createRequirement,
      method: "POST",
      action: "created",
      required: { name: "New login requirement" },
    },
    {
      fn: "updateRequirement",
      write: updateRequirement,
      method: "PUT",
      action: "updated",
      required: { rqId: 2073, rqVersionId: 2087 },
    },
  ])("$fn", ({ fn, write, method, action, required }) => {
    const notIntegrated = {
      isExtTrackerConfigured: false,
      extTrackerType: 0,
      isRQConfigured: false,
    };

    /** Answers the two gate GETs from `flags`, and the write with `response`. */
    const mockGate = (flags = notIntegrated, response: any = mockOk({})) => {
      const { isRQConfigured, ...tracker } = flags;
      globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith("/rest/api/1/client/data")) {
          return mockOk({ projectInfo: { isRQConfigured } });
        }
        if (url.endsWith("/rest/api/1/project/externaltracker")) {
          return mockOk(tracker);
        }
        return response;
      });
    };
    const send = (payload: unknown = required) =>
      write(token, baseUrl, projectKey, payload as any);

    it(`${method}s every field, with udfFields spread flat onto the body`, async () => {
      const response = { id: 2073, entityKey: "MAC-RQ-730" };
      mockGate(notIntegrated, mockOk(response));
      const fields = {
        ...required,
        name: "Updated login requirement",
        description: "Users must be able to log in with SSO.",
        priority: 688864,
        component: [689030],
        requirementOwner: 8,
        requirementState: 688912,
        releaseCycleMapping: [
          { release: 1628, cycle: [1839, 1840], version: 1 },
        ],
      };

      await expect(
        send({ ...fields, udfFields: { custom_text: "value" } }),
      ).resolves.toEqual(response);

      const sent = sentRequest(2); // after the two gate GETs
      expect(sent.url).toBe(`${baseUrl}/rest/requirements`);
      expect(sent.method).toBe(method);
      expect(sent.headers).toMatchObject(jsonHeaders);
      expect(sent.body).toMatchObject({ ...fields, custom_text: "value" });
      expect(sent.body).not.toHaveProperty("udfFields");
    });

    it.each(
      Object.keys(required),
    )("throws when %s is missing", async (field) => {
      await expect(send({ ...required, [field]: undefined })).rejects.toThrow(
        `[${fn}] Missing or invalid required parameter: '${field}'.`,
      );
    });

    it("surfaces API errors", async () => {
      mockGate(notIntegrated, mockFail(403, "Access denied"));
      await expect(send()).rejects.toThrow(/QMetry API error 403/);
    });

    it.each([
      ["Jira", 1, "Jira issue types"],
      ["Azure", 3, "Azure"],
    ])("is blocked when the Requirement module is synced with %s", async (tracker, extTrackerType, syncedWith) => {
      mockGate({
        isExtTrackerConfigured: true,
        extTrackerType,
        isRQConfigured: true,
      });

      await expect(send()).rejects.toThrow(
        `[${fn}] Blocked: This project is ${tracker}-integrated and the Requirement module is ` +
          `configured to sync with ${syncedWith}. Requirements must be ${action} in ${tracker}, not QMetry, ` +
          "for this project.",
      );
      // Only the two gate GETs: the write must never be sent.
      expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    });

    it.each([
      [
        "the tracker is neither Jira nor Azure (e.g. Rally)",
        {
          isExtTrackerConfigured: true,
          extTrackerType: 2,
          isRQConfigured: true,
        },
      ],
      [
        "Jira is configured but not synced with the Requirement module",
        {
          isExtTrackerConfigured: true,
          extTrackerType: 1,
          isRQConfigured: false,
        },
      ],
      ["no external tracker is configured", notIntegrated],
    ])("is NOT blocked when %s", async (_label, flags) => {
      mockGate(flags, mockOk({ id: 2073 }));
      await expect(send()).resolves.toHaveProperty("id", 2073);
    });
  });

  describe("fetchRequirementDetails", () => {
    it("should POST with correct URL and headers", async () => {
      const response = {
        id: 2499315,
        entityKey: "MAC-RQ-748",
        name: "Accessories & OS",
      };
      mockFetchOk(response);

      await expect(fetchDetails({ id: 2499315, version: 1 })).resolves.toEqual(
        response,
      );

      const { url, method, headers, body } = sentRequest();
      expect(url).toBe(`${baseUrl}/rest/requirements/detail/data`);
      expect(method).toBe("POST");
      expect(headers).toMatchObject(jsonHeaders);
      expect(body).toMatchObject({ id: 2499315, version: 1 });
    });

    it.each([
      ["id", { version: 1 }],
      ["id", { id: "invalid-id", version: 1 }],
      ["version", { id: 2499315 }],
    ])("should reject a missing or invalid %s: %j", async (field, payload) => {
      await expect(fetchDetails(payload)).rejects.toThrow(
        `[fetchRequirementDetails] Missing or invalid required parameter: '${field}'.`,
      );
    });

    it("should surface API errors", async () => {
      mockFetchFail(404, "Requirement not found");
      await expect(fetchDetails({ id: 99999, version: 1 })).rejects.toThrow(
        /QMetry API error 404/,
      );
    });
  });
});
