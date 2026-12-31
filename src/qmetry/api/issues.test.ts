import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchIssueExecutions,
  fetchIssues,
  fetchIssuesLinkedToExecution,
  fetchIssuesLinkedToTestCase,
} from "../client/issues.js";
import {
  authHeaders,
  baseUrl,
  jsonHeaders,
  mockFetchFail,
  mockFetchOk,
  projectKey,
  sentRequest,
  token,
  UDF_JSON_FORMS,
} from "../test-helpers.js";
import { IssuesListArgsSchema } from "../types/common.js";
import { DEFAULT_ISSUE_FIELDS } from "../types/issues.js";

describe("issues API clients", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe("fetchIssues", () => {
    const projectId = 150;
    const search = (payload: Record<string, unknown>) =>
      fetchIssues(token, baseUrl, projectKey, { projectId, ...payload });
    const sentBody = async (payload: Record<string, unknown>) => {
      mockFetchOk({ data: [], pagination: { hasMore: false } });
      await search(payload);
      return sentRequest().body;
    };

    it("searches the project's issues with a short field list by default", async () => {
      const response = {
        data: [{ id: 1, entityKey: "MAC-IS-1" }],
        pagination: { hasMore: true, next: "abc" },
      };
      mockFetchOk(response);

      await expect(search({})).resolves.toEqual(response);

      const { url, method, headers, body } = sentRequest();
      expect(url).toBe(`${baseUrl}/rest/api/1/issue/search`);
      expect(method).toBe("POST");
      expect(headers).toMatchObject({
        ...jsonHeaders,
        "User-Agent": expect.stringContaining("SmartBear MCP Server"),
      });
      expect(body).toEqual({
        projectId,
        limit: 10,
        fields: DEFAULT_ISSUE_FIELDS,
        filters: {},
      });
    });

    it("uses the same single request for internal and Jira/Azure projects", async () => {
      await sentBody({});
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it("sends the given filters and fields", async () => {
      const filter = {
        entityKey: ["MAC-IS-1"],
        dfIds: [118150],
        issuePriority: ["Major"],
        issueOwner: "admin",
        associatedReleases: "R1",
        linkedTcrCount: 0,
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

    // Without quotes QMetry finds every issue whose key has "ZPS" in it.
    it("searches a Jira/Azure key as an exact phrase", async () => {
      expect(
        (await sentBody({ filter: { externalKey: "ZPS-1" } })).filters,
      ).toEqual({ externalKey: '"ZPS-1"' });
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
              issueOwner: "admin",
              customFields: { ...customFields, issueOwner: "x" },
            },
          })
        ).filters,
      ).toEqual({ issueOwner: "admin", ...customFields });
    });

    it("asks for a later page with the project ID, cursor, limit and fields only", async () => {
      expect(
        await sentBody({
          next: "abc",
          limit: 25,
          fields: ["entityKey"],
          filter: { issueOwner: "admin" },
        }),
      ).toEqual({ projectId, next: "abc", limit: 25, fields: ["entityKey"] });
      expect((await sentBody({ next: "abc" })).fields).toEqual(
        DEFAULT_ISSUE_FIELDS,
      );
    });

    it("reports a QMetry error", async () => {
      mockFetchFail(403, "Access denied");
      await expect(search({})).rejects.toThrow(/QMetry API error 403/);
    });

    describe("input schema", () => {
      const parse = (args: Record<string, unknown>) =>
        IssuesListArgsSchema.safeParse({ projectKey: "MAC", ...args });

      it("defaults to 10 issues per page", () => {
        expect(parse({}).data).toEqual({ projectKey: "MAC", limit: 10 });
      });

      it.each<[string, Record<string, unknown>]>([
        ["an old JSON string filter", { filter: "[]" }],
        ["an unknown filter field", { filter: { release: [1] } }],
        ["an archived filter", { filter: { isArchived: true } }],
        ["a single key that is not a list", { filter: { entityKey: "I-1" } }],
        ["one priority that is not a list", { filter: { issuePriority: "x" } }],
        ["a list of releases", { filter: { associatedReleases: ["R1"] } }],
        ["a quoted external key", { filter: { externalKey: '"ZPS-1"' } }],
        ["a date that is not ISO", { filter: { createdDate: "12-14-2026" } }],
        [
          "a custom date as ISO text",
          { filter: { customFields: { d: "2026-12-01" } } },
        ],
        // QMetry returns every issue for limit 0.
        ["a limit of 0", { limit: 0 }],
        ["a limit above 500", { limit: 501 }],
        ["an empty field list", { fields: [] }],
      ])("rejects %s", (_label, args) => {
        expect(parse(args).success).toBe(false);
      });
    });
  });

  // UI-metadata stripping is covered in linked-lists.test.ts.
  describe("fetchIssuesLinkedToTestCase", () => {
    const fetchLinked = (payload: unknown) =>
      fetchIssuesLinkedToTestCase(token, baseUrl, projectKey, payload as any);

    it.each([
      { tcID: 3878816 },
      {
        tcID: 3878816,
        filter:
          '[{"value":"authentication","type":"string","field":"summary"}]',
        limit: 20,
        page: 2,
        start: 20,
        getLinked: false,
      },
    ])("should POST %j", async (payload) => {
      const response = {
        data: [
          { id: 1001, summary: "Login button not working" },
          { id: 1002, summary: "UI alignment issue" },
        ],
        totalCount: 2,
      };
      mockFetchOk(response);

      await expect(fetchLinked(payload)).resolves.toEqual(response);

      const { url, method, headers, body } = sentRequest();
      expect(url).toBe(`${baseUrl}/rest/issues/list/ForTC`);
      expect(method).toBe("POST");
      expect(headers).toMatchObject(jsonHeaders);
      expect(body).toMatchObject(payload);
    });

    it("should surface API errors", async () => {
      mockFetchFail(404, "Test case not found");
      await expect(fetchLinked({ tcID: 99999 })).rejects.toThrow(
        /QMetry API error 404/,
      );
    });

    it.each([
      {},
      { tcID: "invalid" },
      { tcID: null },
    ])("should reject a missing or invalid tcID: %j", async (payload) => {
      await expect(fetchLinked(payload)).rejects.toThrow(
        "Missing or invalid required parameter: 'tcID'",
      );
    });
  });

  describe("fetchIssueExecutions", () => {
    const fetchExecutions = (payload: unknown) =>
      fetchIssueExecutions(token, baseUrl, projectKey, payload as any);
    const linkedAsset = { type: "DF", id: 9598240 };

    it.each([
      ["linkedAssetId", { linkedAssetId: 9598240 }, {}],
      ["linkedAsset", { linkedAsset }, {}],
      [
        "filter and pagination",
        {
          linkedAsset,
          filter:
            '[{"type":"list","field":"runStatusName","value":["failed","passed"]}]',
          page: 1,
          start: 0,
          limit: 20,
          platformID: "100145",
        },
        {
          filter:
            '[{"type":"list","field":"runStatusName","value":["failed","passed"]}]',
          page: 1,
          start: 0,
          limit: 20,
          platformID: "100145",
        },
      ],
    ])("should POST the linked asset given %s", async (_label, payload, sent) => {
      mockFetchOk({
        data: [
          {
            tcRunID: 39605534,
            runStatusName: "failed",
            udfjson: '{"notes":"<p>a &amp; b</p>","build":"42"}',
          },
        ],
        hasTcRunUdf: true,
        total: 1,
      });

      const result = await fetchExecutions(payload);

      const { url, method, headers, body } = sentRequest();
      expect(url).toBe(`${baseUrl}/rest/execution/getExecutionsForIssue`);
      expect(method).toBe("POST");
      expect(headers).toMatchObject(authHeaders);
      expect(body).toMatchObject({ linkedAsset, ...sent });
      // No UDF metadata here, so udfjson is parsed directly, HTML stripped.
      expect(result).toEqual({
        data: [
          {
            tcRunID: 39605534,
            runStatusName: "failed",
            testRunUdfs: { notes: "a & b", build: "42" },
          },
        ],
        hasTcRunUdf: true,
        total: 1,
      });
    });

    it.each(
      UDF_JSON_FORMS,
    )("should read Test Run UDF values from udfjson sent as %s", async (_form, encode) => {
      mockFetchOk({ data: [{ tcRunID: 1, udfjson: encode({ build: "42" }) }] });

      const result: any = await fetchExecutions({ linkedAsset });

      expect(result.data).toEqual([
        { tcRunID: 1, testRunUdfs: { build: "42" } },
      ]);
    });

    it.each([
      {},
      { linkedAssetId: "invalid" },
    ])("should reject a missing or invalid linkedAssetId: %j", async (payload) => {
      await expect(fetchExecutions(payload)).rejects.toThrow(
        "Missing or invalid required parameter: 'linkedAssetId'",
      );
    });
  });

  describe("fetchIssuesLinkedToExecution", () => {
    const fetchLinked = (payload: unknown) =>
      fetchIssuesLinkedToExecution(token, baseUrl, projectKey, payload as any);

    it.each([
      [
        "default pagination and empty filter/sort",
        {},
        { page: 1, start: 0, limit: 10 },
      ],
      [
        "custom pagination, ignoring filter/sort/extra fields",
        {
          page: 2,
          start: 10,
          limit: 10,
          filter: '[{"field":"x"}]',
          sort: '[{"property":"x"}]',
          projectKey: "SHOULD_NOT_BE_SENT",
        },
        { page: 2, start: 10, limit: 10 },
      ],
    ])("should POST to forTsRun with %s", async (_label, args, pagination) => {
      const response = {
        header: { testSuiteKey: "PT-TS-1", platform: "No Platform" },
        total: 1,
        data: [{ dfId: 9719420, entityKey: "PT-IS-1" }],
        filter: [],
        sort: [],
      };
      mockFetchOk(response);

      await expect(fetchLinked({ tsRunID: 819218, ...args })).resolves.toEqual(
        response,
      );

      const { url, method, headers, body } = sentRequest();
      expect(url).toBe(`${baseUrl}/rest/execution/issue/list/forTsRun`);
      expect(method).toBe("POST");
      expect(headers).toMatchObject(authHeaders);
      expect(body).toEqual({
        tsRunID: 819218,
        ...pagination,
        filter: "[]",
        sort: "[]",
      });
    });

    it.each([
      {},
      { tsRunID: "abc" },
    ])("should reject a missing or invalid tsRunID: %j", async (payload) => {
      globalThis.fetch = vi.fn();
      await expect(fetchLinked(payload)).rejects.toThrow(
        "Missing or invalid required parameter: 'tsRunID'",
      );
      expect(globalThis.fetch).not.toHaveBeenCalled();
    });
  });
});
