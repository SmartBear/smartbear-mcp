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
import { DEFAULT_FETCH_REQUIREMENTS_PAYLOAD } from "../types/requirements.js";

// linkReleaseCycleWithRequirement is covered in release-cycle-scope.test.ts and
// createRequirement's UDF-layout preflight in create-requirement.test.ts. The
// preflight is stubbed here (returns nothing → skipped) so these tests keep
// their gate-then-write fetch sequence.
vi.mock("../client/udf.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../client/udf.js")>()),
  fetchUdfLayout: vi.fn(),
}));

const fetchList = (payload: unknown) =>
  fetchRequirements(token, baseUrl, projectKey, payload as any);
const fetchDetails = (payload: unknown) =>
  fetchRequirementDetails(token, baseUrl, projectKey, payload as any);

describe("requirement API clients", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe("fetchRequirements", () => {
    it("should POST with correct URL and headers, without a viewId", async () => {
      const response = {
        data: [
          { id: 1, entityKey: "MAC-RQ-748", name: "Accessories & OS" },
          { id: 2, entityKey: "MAC-RQ-749", name: "Login System" },
        ],
        total: 2,
      };
      mockFetchOk(response);

      await expect(
        fetchList(DEFAULT_FETCH_REQUIREMENTS_PAYLOAD),
      ).resolves.toEqual(response);

      const { url, method, headers, body } = sentRequest();
      expect(url).toBe(`${baseUrl}/rest/requirements/list/viewColumns`);
      expect(method).toBe("POST");
      expect(headers).toMatchObject(jsonHeaders);
      expect(body).not.toHaveProperty("viewId");
    });

    it("should default folderPath to root when omitted", async () => {
      mockFetchOk({ data: [] });
      await fetchList({});
      expect(sentRequest().body.folderPath).toBe("");
    });

    it("should throw error when folderPath is invalid", async () => {
      await expect(fetchList({ folderPath: null })).rejects.toThrow(
        "[fetchRequirements] Missing or invalid required parameter: 'folderPath'.",
      );
    });

    it("should surface API errors", async () => {
      mockFetchFail(403, "Access denied");
      await expect(fetchList({ folderPath: "" })).rejects.toThrow(
        /QMetry API error 403/,
      );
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
