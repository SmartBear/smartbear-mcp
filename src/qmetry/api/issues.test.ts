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
  mockOk,
  projectKey,
  sentRequest,
  token,
  UDF_JSON_FORMS,
} from "../test-helpers.js";

describe("issues API clients", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe("fetchIssues", () => {
    const internalList = {
      data: [{ id: 1, entityKey: "MAC-IS-1", name: "Internal issue" }],
      total: 1,
      filterTemplate: [{ field: "x" }],
      columns: { visibleColumns: [] },
    };

    const externalList = {
      data: [
        {
          id: 9746487,
          ext_entityKey: "TEP-IS-3",
          ext_name: "hb",
          ext_externalKey: "ZPS-1",
          ext_status: "To Do",
        },
      ],
      total: 1,
      viewId: 90986,
      jiraFilter: "[]",
      sort: null,
      viewName: "Custom",
      columns: { visibleColumns: [], hiddenColumns: [] },
      JQLFilterValue: ["Yes", "No"],
    };

    const mockProjectInfoThen = (
      isExtTrackerConfigured: boolean,
      list: any,
    ) => {
      global.fetch = vi
        .fn()
        .mockResolvedValueOnce(mockOk({ isExtTrackerConfigured }))
        .mockResolvedValueOnce(mockOk(list));
    };

    it("should use the internal endpoint with filter and sort when no external tracker is configured", async () => {
      mockProjectInfoThen(false, internalList);

      const result = await fetchIssues(token, baseUrl, projectKey, {
        filter: '[{"type":"string","value":"MAC-IS-1","field":"entityKeyId"}]',
      } as any);

      expect(global.fetch).toHaveBeenCalledTimes(2);
      const [infoUrl, infoInit] = (global.fetch as any).mock.calls[0];
      expect(infoInit.method).toBe("GET");
      expect(infoUrl).toContain("/rest/api/1/project/externaltracker");

      const [url, init] = (global.fetch as any).mock.calls[1];
      expect(url).toBe(`${baseUrl}/rest/issues/list/viewColumns`);
      expect(init.method).toBe("POST");
      expect(init.headers.project).toBe(projectKey);
      const body = JSON.parse(init.body);
      expect(body).toMatchObject({
        start: 0,
        page: 1,
        limit: 10,
        filter: '[{"type":"string","value":"MAC-IS-1","field":"entityKeyId"}]',
        sort: '[{"property":"name","direction":"ASC"}]',
        udfFilter: "[]",
        isFilterSaveRequired: false,
      });

      expect(result).toEqual({ data: internalList.data, total: 1 });
    });

    it("should use the external v1 endpoint with pagination only when an external tracker is configured", async () => {
      mockProjectInfoThen(true, externalList);

      const result = await fetchIssues(token, baseUrl, projectKey, {
        start: 100,
        page: 2,
        limit: 100,
        filter: '[{"type":"string","value":"X","field":"entityKeyId"}]',
        sort: '[{"property":"name","direction":"DESC"}]',
        udfFilter: '[{"field":"y"}]',
      } as any);

      expect(global.fetch).toHaveBeenCalledTimes(2);
      const [url, init] = (global.fetch as any).mock.calls[1];
      expect(url).toBe(`${baseUrl}/rest/issues/list/viewColumns/v1`);
      expect(init.method).toBe("POST");
      expect(init.headers.project).toBe(projectKey);
      expect(JSON.parse(init.body)).toEqual({
        start: 100,
        limit: 100,
        page: 2,
      });

      expect(result).toEqual({
        data: externalList.data,
        total: 1,
        viewId: 90986,
        sort: null,
      });
    });

    it("should apply default pagination on the external endpoint", async () => {
      mockProjectInfoThen(true, externalList);

      await fetchIssues(token, baseUrl, projectKey, {} as any);

      const [, init] = (global.fetch as any).mock.calls[1];
      expect(JSON.parse(init.body)).toEqual({ start: 0, limit: 10, page: 1 });
    });

    it("should not fetch the issue list when the project info lookup fails", async () => {
      mockFetchFail(403, "Access denied");

      await expect(
        fetchIssues(token, baseUrl, projectKey, {} as any),
      ).rejects.toThrow(/QMetry API error 403/);
      expect(global.fetch).toHaveBeenCalledTimes(1);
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
