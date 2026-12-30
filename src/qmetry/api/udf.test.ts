import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  bulkUpdateTestRunUdfs,
  fetchTestRunUdfMetadata,
  fetchTestRunUdfValues,
  fetchUdfLayout,
} from "../client/udf.js";
import {
  authHeaders,
  baseUrl,
  mockFetchOk,
  mockOk,
  projectKey,
  sentRequest,
  token,
  UDF_JSON_FORMS,
} from "../test-helpers.js";

describe("UDF API clients", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe("bulkUpdateTestRunUdfs", () => {
    const tcRunIDs = [41572006, 41572009, 41572013];
    const bulkUpdate = (payload: unknown) =>
      bulkUpdateTestRunUdfs(token, baseUrl, projectKey, payload as any);

    it("PUTs every UDF type unchanged, defaulting multiSelectAction to 'append' for array values only", async () => {
      const response = {
        success: true,
        code: "CO.BULK_TC_EXECUTION_UDF_UPDATE_STARTED",
      };
      mockFetchOk(response);
      const UDF = {
        "8190_String": { fieldID: 229241, value: "test" },
        "8260LUP": { fieldID: 228563, value: 5108697 },
        cascade_mcp: {
          fieldID: 229426,
          value: { parent: 5126498, child: 5126499 },
        },
        defaultNum: { fieldID: 229003, value: 3 },
        KN_DATE: { fieldID: 229255, value: "06-20-2026" },
        explicit_append: {
          fieldID: 229224,
          value: [5158524],
          multiSelectAction: "append",
        },
        explicit_replace: {
          fieldID: 229425,
          value: [5108697, 5108698],
          multiSelectAction: "replace",
        },
      };
      const m_selections = { fieldID: 229223, value: [5158524, 5158525] };

      await expect(
        bulkUpdate({ tcRunIDs, UDF: { ...UDF, m_selections } }),
      ).resolves.toEqual(response);

      const { url, method, headers, body } = sentRequest();
      expect(url).toBe(`${baseUrl}/rest/execution/udf/bulkupdate`);
      expect(method).toBe("PUT");
      expect(headers).toMatchObject(authHeaders);
      expect(body.tcRunIDs).toEqual(tcRunIDs);
      expect(body.UDF).toEqual({
        ...UDF,
        m_selections: { ...m_selections, multiSelectAction: "append" },
      });
    });

    it.each([
      [
        "tcRunIDs is empty",
        { tcRunIDs: [], UDF: { a: { fieldID: 1, value: "x" } } },
        /tcRunIDs.*non-empty array/,
      ],
      ["UDF is empty", { tcRunIDs, UDF: {} }, /UDF.*at least one/],
    ])("should throw when %s", async (_label, payload, message) => {
      await expect(bulkUpdate(payload)).rejects.toThrow(message);
    });
  });

  describe("fetchTestRunUdfMetadata", () => {
    const mockMetaResponse = {
      qmUDF: {
        TCR: {
          "FLD.planned_execution_date": {
            projectUserFieldID: 229460,
            name: "planned_execution_date",
            fieldLabel: "Planned Execution Date",
            fieldTypeName: "DATETIMEPICKER",
            allowBlank: true,
          },
          "FLD.test_env": {
            projectUserFieldID: 229461,
            name: "test_env",
            fieldLabel: "Test Environment",
            fieldTypeName: "STRING",
            allowBlank: false,
          },
        },
      },
      qmUDFList: {},
    };

    it("should POST entityType=TCR without scope headers and return normalized fields with fieldID instructions", async () => {
      mockFetchOk(mockMetaResponse);

      const result = (await fetchTestRunUdfMetadata(
        token,
        baseUrl,
        projectKey,
      )) as any;

      expect(global.fetch).toHaveBeenCalledOnce();
      const { url, method, headers, body } = sentRequest();
      expect(url).toBe(`${baseUrl}/rest/admin/udf/metadata`);
      expect(method).toBe("POST");
      expect(body).toMatchObject({ entityType: "TCR" });
      for (const header of ["action", "screenname", "scope"]) {
        expect(headers).not.toHaveProperty(header);
      }

      expect(result.fields).toMatchObject([
        {
          name: "planned_execution_date",
          label: "Planned Execution Date",
          fieldID: 229460,
          fieldType: "DATETIMEPICKER",
        },
        {
          name: "test_env",
          label: "Test Environment",
          fieldID: 229461,
          fieldType: "STRING",
        },
      ]);
      expect(result._note).toContain("fieldID");
    });

    it("should return empty fields array when no TCR UDFs exist", async () => {
      mockFetchOk({ qmUDF: { TCR: {} }, qmUDFList: {} });

      const result = (await fetchTestRunUdfMetadata(
        token,
        baseUrl,
        projectKey,
        {},
      )) as any;

      expect(result.fields).toEqual([]);
    });
  });

  describe("fetchUdfLayout", () => {
    const mockTcLayoutResponse = {
      qmUDF: {
        TC: {
          "FLD.custom_text": {
            name: "custom_text",
            label: "Custom Text",
            fieldTypeName: "STRING",
            projectUserFieldID: 1001,
            isMandatory: false,
          },
          "FLD.dropdown_field": {
            name: "dropdown_field",
            label: "Dropdown Field",
            fieldTypeName: "LOOKUPLIST",
            projectUserFieldID: 1002,
            allowBlank: false,
            qmListName: "myList",
          },
        },
      },
      qmTCSUDF: {
        TCS: {
          "FLD.step_text": {
            name: "step_text",
            label: "Step Text",
            fieldTypeName: "STRING",
            projectUserFieldID: null,
            isMandatory: false,
          },
        },
      },
      gis: {
        customList: {
          myList: [
            { id: 101, name: "Option A", isArchived: false },
            { id: 102, name: "Option B", isArchived: false },
          ],
        },
      },
    };

    const fetchLayout = async (args: Record<string, unknown>) =>
      (await fetchUdfLayout(token, baseUrl, projectKey, args as any)) as any;

    it("should POST entityType with pageName defaulting to 'ADD'", async () => {
      mockFetchOk(mockTcLayoutResponse);

      const result = await fetchLayout({ entityType: "TC" });

      expect(result.pageName).toBe("ADD");
      expect(global.fetch).toHaveBeenCalledOnce();
      const { url, method, body } = sentRequest();
      expect(url).toBe(`${baseUrl}/rest/admin/newlayout`);
      expect(method).toBe("POST");
      expect(body).toMatchObject({ entityType: "TC", pageName: "ADD" });
    });

    it("should normalize TC fields, step fields and list options", async () => {
      mockFetchOk(mockTcLayoutResponse);

      const result = await fetchLayout({ entityType: "TC", pageName: "ADD" });

      expect(sentRequest().body.pageName).toBe("ADD");
      expect(result.fields).toMatchObject([
        {
          name: "custom_text",
          label: "Custom Text",
          fieldTypeName: "STRING",
          fieldID: 1001,
          isMandatory: false,
        },
        // allowBlank: false makes a field mandatory
        { name: "dropdown_field", listName: "myList", isMandatory: true },
      ]);
      expect(result.stepFields).toMatchObject([
        { name: "step_text", fieldTypeName: "STRING" },
      ]);
      expect(result.listOptions).toEqual({
        myList: [
          { id: 101, name: "Option A", isArchived: false },
          { id: 102, name: "Option B", isArchived: false },
        ],
      });
    });

    it.each([
      "TS",
      "RQ",
      "IS",
    ])("should normalize %s fields without stepFields", async (entityType) => {
      const field = {
        name: "text_field",
        label: "Text",
        fieldTypeName: "STRING",
        projectUserFieldID: 3001,
        isMandatory: false,
      };
      mockFetchOk({
        qmUDF: { [entityType]: { "FLD.text_field": field } },
        gis: { customList: {} },
      });

      const result = await fetchLayout({ entityType, pageName: "ADD" });

      expect(result.entityType).toBe(entityType);
      expect(result.fields).toMatchObject([{ name: "text_field" }]);
      expect(result.stepFields).toBeUndefined();
    });

    it("should describe how to send UDFs for each page in _note", async () => {
      mockFetchOk(mockTcLayoutResponse);

      const add = await fetchLayout({ entityType: "TC", pageName: "ADD" });
      expect(add._note).toContain("udfFields");
      expect(add._note).not.toContain("UDF wrapper");

      const detail = await fetchLayout({
        entityType: "TC",
        pageName: "DETAIL",
      });
      expect(sentRequest(1).body.pageName).toBe("DETAIL");
      expect(detail._note).toContain("fieldID");
      expect(detail._note).toContain("UDF");
    });

    it.each([
      undefined,
      "TCR",
    ])("should throw when entityType is %s", async (entityType) => {
      await expect(fetchLayout({ entityType })).rejects.toThrow("entityType");
    });

    it("should return empty fields and listOptions when API returns empty maps", async () => {
      mockFetchOk({ qmUDF: { TC: {} }, gis: { customList: {} } });

      const result = await fetchLayout({ entityType: "TC", pageName: "ADD" });

      expect(result.fields).toEqual([]);
      expect(result.listOptions).toEqual({});
      expect(result.stepFields).toEqual([]);
    });
  });

  describe("fetchTestRunUdfValues", () => {
    const mockRunsResponse = {
      hasTcRunUdf: true,
      total: 1,
      data: [
        {
          tcRunID: 41667465,
          entityKey: "TC-001",
          summary: "Test Case 1",
          runStatus: "Not Run",
          udfjson: JSON.stringify({ planned_execution_date: "06-23-2026" }),
        },
      ],
    };

    const mockMetaResponse = {
      qmUDF: {
        TCR: {
          "FLD.planned_execution_date": {
            projectUserFieldID: 229460,
            name: "planned_execution_date",
            fieldLabel: "Planned Execution Date",
            fieldTypeName: "DATETIMEPICKER",
            allowBlank: true,
          },
        },
      },
      qmUDFList: {},
    };

    const mockRunsAndMetadata = (runs: unknown = mockRunsResponse) => {
      global.fetch = vi
        .fn()
        .mockResolvedValueOnce(mockOk(runs))
        .mockResolvedValueOnce(mockOk(mockMetaResponse));
    };
    const fetchValues = async (tsrunID = "731600") =>
      (await fetchTestRunUdfValues(token, baseUrl, projectKey, {
        tsrunID,
      })) as any;

    it.each(
      UDF_JSON_FORMS,
    )("should enrich UDF values with label and fieldID from the metadata API when udfjson is %s", async (_form, encode) => {
      mockRunsAndMetadata({
        ...mockRunsResponse,
        data: [
          {
            ...mockRunsResponse.data[0],
            udfjson: encode({ planned_execution_date: "06-23-2026" }),
          },
        ],
      });

      const result = await fetchValues();

      expect(global.fetch).toHaveBeenCalledTimes(2);
      expect(result.runs).toHaveLength(1);
      expect(result.runs[0].testRunUdfs[0]).toMatchObject({
        name: "planned_execution_date",
        label: "Planned Execution Date",
        fieldID: 229460,
        value: "06-23-2026",
      });
      expect(result.availableUdfFields).toHaveLength(1);
      expect(result.availableUdfFields[0].fieldID).toBe(229460);
    });

    it("should return hasTcRunUdf=false immediately when project has no UDFs", async () => {
      mockFetchOk({ hasTcRunUdf: false, total: 2, data: [] });

      const result = await fetchValues();

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(result.hasTcRunUdf).toBe(false);
      expect(result.runs).toEqual([]);
      expect(result._note).toContain("No Test Run UDFs");
    });

    it("should throw when tsrunID is missing", async () => {
      await expect(fetchValues("")).rejects.toThrow("tsrunID");
    });

    it("should include both linked defect counts in unifiedTableRows, defaulting to 0", async () => {
      const [run] = mockRunsResponse.data;
      mockRunsAndMetadata({
        ...mockRunsResponse,
        total: 2,
        data: [
          { ...run, linkedDfCount: 2, linkedStepDfCount: 1 },
          { ...run, tcRunID: 41667466 },
        ],
      });

      const result = await fetchValues();

      expect(result.defaultColumns).toEqual([
        "Test Case Key",
        "Test Case Summary",
        "Executed Version",
        "Execution Status",
        "Linked Defects (Execution)",
        "Linked Defects (Steps)",
        "Tested By",
      ]);
      expect(result.unifiedTableRows[0]).toMatchObject({
        "Linked Defects (Execution)": "2",
        "Linked Defects (Steps)": "1",
      });
      expect(result.unifiedTableRows[1]).toMatchObject({
        "Linked Defects (Execution)": "0",
        "Linked Defects (Steps)": "0",
      });
    });
  });
});
