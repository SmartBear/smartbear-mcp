import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchIssueExecutions,
  fetchIssues,
  fetchIssuesLinkedToExecution,
  fetchIssuesLinkedToTestCase,
} from "../client/issues.js";

const token = "fake-token";
const baseUrl = "https://qmetry.example";
const projectKey = "TEST_PROJECT";

describe("issues API clients", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  const mockOk = (data: any) => ({
    ok: true,
    json: async () => data,
    text: async () => JSON.stringify(data),
  });

  const mockFail = (status = 400, errorText = "Bad Request") => ({
    ok: false,
    status,
    text: async () => errorText,
    headers: new Map([["content-type", "text/plain"]]),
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
      expect(infoUrl).toContain("/rest/admin/project/externalTrackerInfo");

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
      global.fetch = vi
        .fn()
        .mockResolvedValueOnce(mockFail(403, "Access denied"));

      await expect(
        fetchIssues(token, baseUrl, projectKey, {} as any),
      ).rejects.toThrow(/QMetry API error 403/);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });
  });

  describe("fetchIssuesLinkedToTestCase", () => {
    it("should POST with correct URL and required tcID parameter", async () => {
      const payload = {
        tcID: 3878816,
      };
      const mockResponse = {
        data: [
          {
            id: 1001,
            summary: "Login button not working",
            issueType: "Bug",
            issuePriority: "High",
            issueState: "Open",
            linkageLevel: "Test Case",
            executedVersion: "1",
            owner: "john.doe",
          },
          {
            id: 1002,
            summary: "UI alignment issue",
            issueType: "Enhancement",
            issuePriority: "Medium",
            issueState: "In Progress",
            linkageLevel: "Test Step",
            executedVersion: "2",
            owner: "jane.smith",
          },
        ],
        totalCount: 2,
      };

      global.fetch = vi.fn().mockResolvedValue(mockOk(mockResponse));

      const result = await fetchIssuesLinkedToTestCase(
        token,
        baseUrl,
        projectKey,
        payload,
      );

      expect(global.fetch).toHaveBeenCalledWith(
        `${baseUrl}/rest/issues/list/ForTC`,
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            "Content-Type": "application/json",
            apikey: token,
            project: projectKey,
          }),
          body: expect.stringContaining('"tcID":3878816'),
        }),
      );

      expect(result).toHaveProperty("data");
      expect((result as any).data).toHaveLength(2);
      expect((result as any).data[0]).toHaveProperty(
        "summary",
        "Login button not working",
      );
      expect((result as any).data[1]).toHaveProperty(
        "summary",
        "UI alignment issue",
      );
    });

    it("should include optional parameters in the request", async () => {
      const payload = {
        tcID: 3878816,
        filter:
          '[{"value":"authentication","type":"string","field":"summary"}]',
        limit: 20,
        page: 2,
        start: 20,
        getLinked: false,
      };
      const mockResponse = {
        data: [
          {
            id: 1003,
            summary: "Authentication timeout",
            issueType: "Bug",
            issuePriority: "High",
            issueState: "Open",
            linkageLevel: "Test Case",
            executedVersion: "3",
            owner: "test.user",
          },
        ],
        totalCount: 1,
      };

      global.fetch = vi.fn().mockResolvedValue(mockOk(mockResponse));

      const result = await fetchIssuesLinkedToTestCase(
        token,
        baseUrl,
        projectKey,
        payload,
      );

      expect(global.fetch).toHaveBeenCalledWith(
        `${baseUrl}/rest/issues/list/ForTC`,
        expect.objectContaining({
          method: "POST",
          body: expect.stringContaining(
            '"filter":"[{\\"value\\":\\"authentication\\",\\"type\\":\\"string\\",\\"field\\":\\"summary\\"}]"',
          ),
        }),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        `${baseUrl}/rest/issues/list/ForTC`,
        expect.objectContaining({
          method: "POST",
          body: expect.stringContaining('"limit":20'),
        }),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        `${baseUrl}/rest/issues/list/ForTC`,
        expect.objectContaining({
          method: "POST",
          body: expect.stringContaining('"page":2'),
        }),
      );
      expect(global.fetch).toHaveBeenCalledWith(
        `${baseUrl}/rest/issues/list/ForTC`,
        expect.objectContaining({
          method: "POST",
          body: expect.stringContaining('"getLinked":false'),
        }),
      );

      expect(result).toHaveProperty("data");
      expect((result as any).data).toHaveLength(1);
      expect((result as any).data[0]).toHaveProperty(
        "summary",
        "Authentication timeout",
      );
    });

    it("should handle API errors gracefully with enhanced URL error detection", async () => {
      global.fetch = vi
        .fn()
        .mockResolvedValue(mockFail(404, "Test case not found"));

      const payload = {
        tcID: 99999,
      };

      await expect(
        fetchIssuesLinkedToTestCase(token, baseUrl, projectKey, payload),
      ).rejects.toThrow(/QMetry API error 404/);
    });

    it("should throw error when tcID is missing", async () => {
      const payload = {} as any; // Missing required tcID

      await expect(
        fetchIssuesLinkedToTestCase(token, baseUrl, projectKey, payload),
      ).rejects.toThrow(/Missing or invalid required parameter: 'tcID'/);
    });

    it("should throw error when tcID is invalid", async () => {
      const payload = {
        tcID: "invalid" as any,
      };

      await expect(
        fetchIssuesLinkedToTestCase(token, baseUrl, projectKey, payload),
      ).rejects.toThrow(/Missing or invalid required parameter: 'tcID'/);
    });

    it("should throw error when tcID is not a number", async () => {
      const payload = {
        tcID: null as any,
      };

      await expect(
        fetchIssuesLinkedToTestCase(token, baseUrl, projectKey, payload),
      ).rejects.toThrow(/Missing or invalid required parameter: 'tcID'/);
    });
  });

  describe("fetchIssueExecutions", () => {
    const mockExecutionResponse = {
      data: [
        {
          tcRunID: 39605534,
          tcID: 4551203,
          dfID: 9598240,
          linkageLevel: "Test Case",
          executedVersion: 1,
          tcEntityKey: "VKT-TC-17",
          tcName: "test story - updated from vk",
          runStatusName: "failed",
          platformID: 95443,
          platformName: "Chrome",
          tsName: "test story - updated from vk",
          cycleName: "My_Cycle1.2",
          releaseName: "My_Relase1.2",
          executedAt: "03-18-2026 10:47:52",
          executionCreatedByLoginAlias: "ronak",
          isArchived: false,
          isTestSuiteArchived: false,
          udfjson: '{"TRString":"tesr","dateTimePicker1010":"05-22-2026"}',
        },
      ],
      hasTcRunUdf: true,
      total: 1,
    };

    it("should POST with correct URL when using linkedAssetId", async () => {
      global.fetch = vi.fn().mockResolvedValue(mockOk(mockExecutionResponse));

      const result = await fetchIssueExecutions(token, baseUrl, projectKey, {
        linkedAssetId: 9598240,
      } as any);

      expect(global.fetch).toHaveBeenCalledWith(
        `${baseUrl}/rest/execution/getExecutionsForIssue`,
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            apikey: token,
            project: projectKey,
          }),
          body: expect.stringContaining('"id":9598240'),
        }),
      );

      const body = JSON.parse(
        (global.fetch as any).mock.calls[0][1].body as string,
      );
      expect(body.linkedAsset).toEqual({ type: "DF", id: 9598240 });
      expect(result).toHaveProperty("data");
      expect((result as any).hasTcRunUdf).toBe(true);
      expect((result as any).total).toBe(1);
    });

    it("should POST with correct URL when using linkedAsset directly", async () => {
      global.fetch = vi.fn().mockResolvedValue(mockOk(mockExecutionResponse));

      await fetchIssueExecutions(token, baseUrl, projectKey, {
        linkedAsset: { type: "DF", id: 9598240 },
      });

      const body = JSON.parse(
        (global.fetch as any).mock.calls[0][1].body as string,
      );
      expect(body.linkedAsset).toEqual({ type: "DF", id: 9598240 });
    });

    it("should include filter and pagination in request body", async () => {
      global.fetch = vi.fn().mockResolvedValue(mockOk(mockExecutionResponse));

      await fetchIssueExecutions(token, baseUrl, projectKey, {
        linkedAsset: { type: "DF", id: 9509016 },
        filter:
          '[{"type":"list","field":"runStatusName","value":["failed","passed"]}]',
        page: 1,
        start: 0,
        limit: 20,
        platformID: "100145",
      });

      const body = JSON.parse(
        (global.fetch as any).mock.calls[0][1].body as string,
      );
      expect(body.filter).toContain("runStatusName");
      expect(body.limit).toBe(20);
      expect(body.platformID).toBe("100145");
    });

    it("should throw when linkedAssetId is missing", async () => {
      await expect(
        fetchIssueExecutions(token, baseUrl, projectKey, {} as any),
      ).rejects.toThrow(
        /Missing or invalid required parameter: 'linkedAssetId'/,
      );
    });

    it("should throw when linkedAssetId is not a number", async () => {
      await expect(
        fetchIssueExecutions(token, baseUrl, projectKey, {
          linkedAssetId: "invalid",
        } as any),
      ).rejects.toThrow(
        /Missing or invalid required parameter: 'linkedAssetId'/,
      );
    });
  });
  describe("fetchIssuesLinkedToExecution", () => {
    const mockResponse = {
      header: {
        testSuiteKey: "PT-TS-1",
        testSuiteSummary: "All Test Cases Suite",
        release: "Default Release",
        cycle: "Default Cycle",
        platform: "No Platform",
      },
      total: 1,
      data: [
        {
          dfId: 9719420,
          entityKey: "PT-IS-1",
          summary: "Login fails on submit",
          issuePriority: "Blocker",
          issueState: "Open",
          issueType: "Bug",
          associatedCycle: "",
          attachmentCount: 0,
          linkedExecutionCount: 1,
        },
      ],
      filter: [],
      sort: [],
    };

    it("should POST to forTsRun with default pagination and empty filter/sort", async () => {
      global.fetch = vi.fn().mockResolvedValue(mockOk(mockResponse));

      const result = await fetchIssuesLinkedToExecution(
        token,
        baseUrl,
        projectKey,
        { tsRunID: 819218 } as any,
      );

      expect(global.fetch).toHaveBeenCalledWith(
        `${baseUrl}/rest/execution/issue/list/forTsRun`,
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            apikey: token,
            project: projectKey,
          }),
        }),
      );
      const body = JSON.parse(
        (global.fetch as any).mock.calls[0][1].body as string,
      );
      expect(body).toEqual({
        tsRunID: 819218,
        page: 1,
        start: 0,
        limit: 10,
        filter: "[]",
        sort: "[]",
      });
      expect(result).toEqual(mockResponse);
    });

    it("should pass custom pagination and ignore filter/sort/extra fields", async () => {
      global.fetch = vi.fn().mockResolvedValue(mockOk(mockResponse));

      await fetchIssuesLinkedToExecution(token, baseUrl, projectKey, {
        tsRunID: 819218,
        page: 2,
        start: 10,
        limit: 10,
        filter: '[{"field":"x"}]',
        sort: '[{"property":"x"}]',
        projectKey: "SHOULD_NOT_BE_SENT",
      } as any);

      const body = JSON.parse(
        (global.fetch as any).mock.calls[0][1].body as string,
      );
      expect(body).toEqual({
        tsRunID: 819218,
        page: 2,
        start: 10,
        limit: 10,
        filter: "[]",
        sort: "[]",
      });
    });

    it("should throw when tsRunID is missing", async () => {
      global.fetch = vi.fn();
      await expect(
        fetchIssuesLinkedToExecution(token, baseUrl, projectKey, {} as any),
      ).rejects.toThrow(/Missing or invalid required parameter: 'tsRunID'/);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it("should throw when tsRunID is not a number", async () => {
      await expect(
        fetchIssuesLinkedToExecution(token, baseUrl, projectKey, {
          tsRunID: "abc",
        } as any),
      ).rejects.toThrow(/Missing or invalid required parameter: 'tsRunID'/);
    });
  });
});
