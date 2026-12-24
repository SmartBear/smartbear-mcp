import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  executeGateReport,
  exportHtmlReport,
  getGateConfiguration,
} from "../../qmetry/client/ai-agent.js";
import { ExportHtmlReportArgsSchema } from "../../qmetry/types/ai-agent.js";
import {
  authHeaders,
  baseUrl,
  jsonHeaders,
  mockFetchOk,
  projectKey,
  sentRequest,
  token,
} from "../test-helpers.js";

type Overrides = Record<string, unknown>;

const getConfig = (overrides: Overrides = {}) =>
  getGateConfiguration(token, baseUrl, projectKey, {
    projectId: 45851,
    agentIdentifier: "RR",
    ...overrides,
  });
const executeReport = (overrides: Overrides = {}) =>
  executeGateReport(token, baseUrl, projectKey, {
    reportName: "RR",
    gateIdentifier: "GATE1",
    projectId: 45851,
    ...overrides,
  });
const exportReport = (overrides: Overrides = {}) =>
  exportHtmlReport(token, baseUrl, projectKey, {
    htmlContent: "<h1>Report</h1><p>Content here.</p>",
    fileName: "release-readiness-report",
    ...overrides,
  });

describe("AI Agent API clients", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("MCP_TRANSPORT", undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("getGateConfiguration GETs the gate config with the agent as query param", async () => {
    const response = { gates: [{ id: "GATE1", name: "Release Readiness" }] };
    mockFetchOk(response);

    await expect(getConfig()).resolves.toEqual(response);

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const { url, method, headers } = sentRequest();
    expect(url).toBe(
      `${baseUrl}/rest/aiagent/project/45851/gate-config?agentIdentifier=RR`,
    );
    expect(method).toBe("GET");
    expect(headers).toMatchObject(authHeaders);
  });

  it("getGateConfiguration encodes agentIdentifier", async () => {
    mockFetchOk();
    await getConfig({ agentIdentifier: "agent with spaces" });
    expect(sentRequest().url).toContain(
      "agentIdentifier=agent%20with%20spaces",
    );
  });

  it.each<[label: string, optional: Overrides, sent: Overrides]>([
    ["only required fields, limit defaulting to 100", {}, { limit: 100 }],
    [
      "releaseId and cycleIds",
      { releaseId: 90698, cycleIds: [129140, 129141] },
      { releaseId: 90698, cycleIds: [129140, 129141], limit: 100 },
    ],
    [
      "extKeys",
      { extKeys: ["PROJ-101", "PROJ-102"] },
      { extKeys: ["PROJ-101", "PROJ-102"], limit: 100 },
    ],
    ["page", { page: 2 }, { page: 2, limit: 100 }],
    ["the caller's limit", { limit: 50 }, { limit: 50 }],
  ])("executeGateReport POSTs %s", async (_label, optional, sent) => {
    const response = { data: [], total: 0, success: true };
    mockFetchOk(response);

    await expect(executeReport(optional)).resolves.toEqual(response);

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const { url, method, body } = sentRequest();
    expect(url).toBe(`${baseUrl}/rest/aiagent/report`);
    expect(method).toBe("POST");
    expect(body).toEqual({
      reportName: "RR",
      gateIdentifier: "GATE1",
      projectId: 45851,
      ...sent,
    });
  });

  it("exportHtmlReport POSTs the html content and file name", async () => {
    mockFetchOk({ success: true });

    await expect(exportReport()).resolves.toEqual({ success: true });

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const { url, method, headers, body } = sentRequest();
    expect(url).toBe(`${baseUrl}/rest/aiagent/htmlreport`);
    expect(method).toBe("POST");
    expect(headers).toMatchObject(jsonHeaders);
    expect(body).toEqual({
      htmlContent: "<h1>Report</h1><p>Content here.</p>",
      fileName: "release-readiness-report",
    });
  });

  it.each([
    ["getGateConfiguration", "projectId", 0, getConfig],
    ["getGateConfiguration", "projectId", Number.NaN, getConfig],
    ["getGateConfiguration", "agentIdentifier", "", getConfig],
    ["executeGateReport", "reportName", "", executeReport],
    ["executeGateReport", "gateIdentifier", "", executeReport],
    ["executeGateReport", "projectId", 0, executeReport],
    ["executeGateReport", "projectId", Number.NaN, executeReport],
    ["exportHtmlReport", "htmlContent", "", exportReport],
    ["exportHtmlReport", "fileName", "", exportReport],
  ])("%s throws when %s is %j", async (_name, field, value, call) => {
    await expect(call({ [field]: value })).rejects.toThrow(
      new RegExp(`Missing (or invalid )?required parameter: '${field}'`),
    );
  });

  // MCP_TRANSPORT is matched case-insensitively.
  it.each([
    ["getGateConfiguration", "http", getConfig],
    ["executeGateReport", "http", executeReport],
    ["exportHtmlReport", "http", exportReport],
    ["exportHtmlReport", "HTTP", exportReport],
  ])("%s sends a Bearer token when MCP_TRANSPORT=%s", async (_name, transport, call) => {
    vi.stubEnv("MCP_TRANSPORT", transport);
    mockFetchOk();

    await call();

    const { headers } = sentRequest();
    expect(headers.Authorization).toBe(`Bearer ${token}`);
    expect(headers.apikey).toBeUndefined();
  });

  it("sends the apikey header on other transports (stdio)", async () => {
    mockFetchOk();

    await getConfig();

    const { headers } = sentRequest();
    expect(headers.apikey).toBe(token);
    expect(headers.Authorization).toBeUndefined();
  });

  describe("ExportHtmlReportArgsSchema fileName validation", () => {
    const accepts = (fileName: string) =>
      ExportHtmlReportArgsSchema.safeParse({
        projectKey: "MAC",
        htmlContent: "<h1>Report</h1>",
        fileName,
      }).success;

    it.each([
      "release-readiness-report",
      "report_2026.08",
      "RR-GATE1",
      "a",
      "a".repeat(255),
    ])("should accept valid fileName %s", (fileName) => {
      expect(accepts(fileName)).toBe(true);
    });

    it.each([
      "../../../etc/passwd",
      "../report",
      "reports/rr",
      "reports\\rr",
      "..",
      "report..name",
      "report name",
      "report$(whoami)",
      "",
      "a".repeat(256),
    ])("should reject traversal, unsafe or too long fileName %s", (fileName) => {
      expect(accepts(fileName)).toBe(false);
    });
  });
});
