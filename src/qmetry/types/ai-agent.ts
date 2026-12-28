import { z } from "zod";
import { CommonFields } from "./common";

export const GetGateConfigurationArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  projectId: z.coerce
    .number()
    .describe(
      "Numeric project ID for which to fetch the quality gate configuration. " +
        "This is the internal numeric identifier, not the project key.",
    ),
  agentIdentifier: z
    .string()
    .describe(
      "Unique identifier of the AI agent whose gate configuration should be retrieved.",
    ),
});

export interface GetGateConfigurationPayload {
  projectId: number;
  agentIdentifier: string;
}

export const ExecuteGateReportArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  reportName: z
    .string()
    .describe("Report name identifier (e.g. 'RR' for Release Readiness)."),
  gateIdentifier: z
    .string()
    .describe("Gate identifier to execute the report against (e.g. 'GATE1')."),
  projectId: z.coerce
    .number()
    .describe("Numeric project ID for the report scope."),
  releaseId: z.coerce
    .number()
    .optional()
    .describe(
      "Optional release ID to scope the report to a specific release. Get it from 'Fetch Releases'.",
    ),
  cycleIds: z
    .array(z.coerce.number())
    .optional()
    .describe(
      "Optional array of cycle IDs to scope the report to specific cycles. Get them from 'Fetch Cycles'.",
    ),
  extKeys: z
    .array(z.string())
    .optional()
    .describe(
      "Optional array of external issue keys (e.g. Jira keys like 'PROJ-123') to scope the report to specific external requirements.",
    ),
  page: z.coerce
    .number()
    .optional()
    .describe("Optional page number for paginated report results."),
  limit: z.coerce
    .number()
    .optional()
    .default(100)
    .describe(
      "Maximum number of records to return per page. Defaults to 100 if not specified.",
    ),
});

export interface ExecuteGateReportPayload {
  reportName: string;
  gateIdentifier: string;
  projectId: number;
  releaseId?: number;
  cycleIds?: number[];
  extKeys?: string[];
  page?: number;
  limit?: number;
}

export const ExportHtmlReportArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  htmlContent: z.string().describe("HTML content to be exported as a report."),
  fileName: z
    .string()
    .max(255)
    .regex(
      /^[a-zA-Z0-9._-]+$/,
      "fileName may only contain letters, digits, '.', '_' and '-' - path separators are not allowed.",
    )
    .refine((value) => !value.includes(".."), {
      message: "fileName must not contain '..' sequences.",
    })
    .describe(
      "Name for the exported report file (without extension). " +
        "Letters, digits, '.', '_' and '-' only - no path separators or '..' sequences.",
    ),
});

export interface ExportHtmlReportPayload {
  htmlContent: string;
  fileName: string;
}
