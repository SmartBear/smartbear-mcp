import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchTestSuites } from "../client/testsuite.js";
import {
  baseUrl,
  jsonHeaders,
  mockFetchFail,
  mockFetchOk,
  projectKey,
  sentRequest,
  token,
} from "../test-helpers.js";
import { TestSuiteListArgsSchema } from "../types/common.js";
import { DEFAULT_TESTSUITE_FIELDS } from "../types/testsuite.js";

describe("testsuite API clients", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe("fetchTestSuites", () => {
    const projectId = 150;
    const search = (payload: Record<string, unknown>) =>
      fetchTestSuites(token, baseUrl, projectKey, { projectId, ...payload });
    const sentBody = async (payload: Record<string, unknown>) => {
      mockFetchOk({ data: [], pagination: { hasMore: false } });
      await search(payload);
      return sentRequest().body;
    };

    it("searches the project's active test suites with a short field list by default", async () => {
      const response = {
        data: [{ tsID: 1, entityKey: "MAC-TS-1" }],
        pagination: { hasMore: true, next: "abc" },
      };
      mockFetchOk(response);

      await expect(search({})).resolves.toEqual(response);

      const { url, method, headers, body } = sentRequest();
      expect(url).toBe(`${baseUrl}/rest/api/1/testsuite/search`);
      expect(method).toBe("POST");
      expect(headers).toMatchObject({
        ...jsonHeaders,
        "User-Agent": expect.stringContaining("SmartBear MCP Server"),
      });
      expect(body).toEqual({
        projectId,
        limit: 10,
        fields: DEFAULT_TESTSUITE_FIELDS,
        filters: { isArchived: false },
      });
    });

    it("sends the given filters, fields and archived choice", async () => {
      const filter = {
        entityKey: ["MAC-TS-1"],
        tsIds: [4592],
        name: '"tcrun A5"',
        platform: ["Chrome", "Edge"],
        releaseNameList: ["R1"],
        cycleNameList: ["C1"],
        testsuiteStatus: "uncovered",
        reflectCreated: "Yes",
        linkedTcCount: 0,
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

    it("converts dates to QMetry's From/To filters", async () => {
      expect(
        (
          await sentBody({
            filter: {
              createdDate: "2026-12-14",
              updatedDate: { from: "2026-12-01" },
              dateLastExecuted: { from: "2026-12-01", to: "2026-12-14" },
            },
          })
        ).filters,
      ).toEqual({
        isArchived: false,
        createdDateFrom: "2026-12-14",
        createdDateTo: "2026-12-14",
        updatedDateFrom: "2026-12-01",
        dateLastExecutedFrom: "2026-12-01",
        dateLastExecutedTo: "2026-12-14",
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
              testsuiteOwner: "admin",
              customFields: {
                ...customFields,
                testsuiteOwner: "x",
                isArchived: "x",
              },
            },
          })
        ).filters,
      ).toEqual({
        isArchived: false,
        testsuiteOwner: "admin",
        ...customFields,
      });
    });

    it.each([
      [{ folderId: 46 }, { folderId: 46, includeSubFolders: true }],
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
          filter: { testsuiteOwner: "admin" },
        }),
      ).toEqual({ projectId, next: "abc", limit: 25, fields: ["entityKey"] });
      expect((await sentBody({ next: "abc" })).fields).toEqual(
        DEFAULT_TESTSUITE_FIELDS,
      );
    });

    // Seen when release, cycle and platform filters are combined.
    it("returns a test suite once when QMetry repeats its row", async () => {
      const row = { tsID: 4570, entityKey: "MAC-TS-501" };
      const other = { tsID: 4571, entityKey: "MAC-TS-502" };
      const pagination = { hasMore: true, next: "abc" };
      mockFetchOk({ data: [row, row, other], pagination });
      await expect(search({})).resolves.toEqual({
        data: [row, other],
        pagination,
      });
    });

    it("reports a QMetry error", async () => {
      mockFetchFail(400, "Unknown folder");
      await expect(search({})).rejects.toThrow(
        "QMetry API error 400: Unknown folder",
      );
    });

    describe("input schema", () => {
      const parse = (args: Record<string, unknown>) =>
        TestSuiteListArgsSchema.safeParse({ projectKey: "MAC", ...args });

      it("defaults to 10 test suites per page", () => {
        expect(parse({}).data).toEqual({ projectKey: "MAC", limit: 10 });
      });

      it.each<[string, Record<string, unknown>]>([
        ["an old JSON string filter", { filter: "[]" }],
        ["an old release ID filter", { filter: { release: [55178] } }],
        ["a filter QMetry refuses", { filter: { totalExecutionTime: 10 } }],
        ["a single key that is not a list", { filter: { entityKey: "S-1" } }],
        ["one platform that is not a list", { filter: { platform: "x" } }],
        [
          "one release that is not a list",
          { filter: { releaseNameList: "x" } },
        ],
        ["a list of statuses", { filter: { testsuiteStatus: ["uncovered"] } }],
        [
          "a reflectCreated that is not Yes or No",
          { filter: { reflectCreated: true } },
        ],
        ["a date that is not ISO", { filter: { createdDate: "12-14-2026" } }],
        ["two folders", { filter: { folderId: 1, folderPath: "/P" } }],
        [
          "a custom date as ISO text",
          { filter: { customFields: { d: "2026-12-01" } } },
        ],
        ["a limit of 0", { limit: 0 }],
        ["a limit above 500", { limit: 501 }],
        ["an empty field list", { fields: [] }],
      ])("rejects %s", (_label, args) => {
        expect(parse(args).success).toBe(false);
      });
    });
  });
});
