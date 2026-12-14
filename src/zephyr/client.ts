import z from "zod";
import { getRequestHeader } from "../common/request-context";
import type {
  Client,
  GetInputFunction,
  RegisterToolsFunction,
} from "../common/types";
import { ApiClient } from "./common/api-client";

import { GetEnvironments } from "./tool/environment/get-environments";
import { CreateFolder } from "./tool/folder/create-folder";
import { GetFolders } from "./tool/folder/get-folders";
import { GetTestCases as GetIssueLinkTestCases } from "./tool/issue-link/get-test-cases";
import { GetTestCycles as GetIssueLinkTestCycles } from "./tool/issue-link/get-test-cycles";
import { GetTestExecutions as GetIssueLinkTestExecutions } from "./tool/issue-link/get-test-executions.ts";
import { GetPriorities } from "./tool/priority/get-priorities";
import { GetProject } from "./tool/project/get-project";
import { GetProjects } from "./tool/project/get-projects";
import { GetStatuses } from "./tool/status/get-statuses";
import { CreateTestCaseIssueLink } from "./tool/test-case/create-issue-link";
import { CreateTestCase } from "./tool/test-case/create-test-case";
import { CreateTestScript } from "./tool/test-case/create-test-script";
import { CreateTestSteps } from "./tool/test-case/create-test-steps.ts";
import { CreateTestCaseWebLink } from "./tool/test-case/create-web-link.ts";
import { GetTestCaseLinks } from "./tool/test-case/get-links";
import { GetTestCase } from "./tool/test-case/get-test-case";
import { GetTestCases } from "./tool/test-case/get-test-cases";
import { GetTestScript } from "./tool/test-case/get-test-script";
import { GetTestCaseSteps } from "./tool/test-case/get-test-steps.ts";
import { UpdateTestCase } from "./tool/test-case/update-test-case.ts";
import { CreateTestCycleIssueLink } from "./tool/test-cycle/create-issue-link";
import { CreateTestCycle } from "./tool/test-cycle/create-test-cycle";
import { CreateTestCycleWebLink } from "./tool/test-cycle/create-web-link.ts";
import { GetTestCycleLinks } from "./tool/test-cycle/get-links";
import { GetTestCycle } from "./tool/test-cycle/get-test-cycle";
import { GetTestCycles } from "./tool/test-cycle/get-test-cycles";
import { UpdateTestCycle } from "./tool/test-cycle/update-test-cycle.ts";
import { CreateTestExecutionIssueLink } from "./tool/test-execution/create-issue-link";
import { CreateTestExecution } from "./tool/test-execution/create-test-execution";
import { GetTestExecution } from "./tool/test-execution/get-test-execution";
import { GetTestExecutionLinks } from "./tool/test-execution/get-test-execution-links";
import { GetTestExecutions } from "./tool/test-execution/get-test-executions";
import { GetTestExecutionSteps } from "./tool/test-execution/get-test-steps.ts";
import { UpdateTestExecution } from "./tool/test-execution/update-test-execution";
import { UpdateTestExecutionSteps } from "./tool/test-execution/update-test-steps.ts";
import { GetTestPlans } from "./tool/test-plan/get-test-plans";

const BASE_URL_DEFAULT = "https://api.zephyrscale.smartbear.com/v2";

const ConfigurationSchema = z.object({
  api_token: z.string().describe("Zephyr Scale API token for authentication"),
  base_url: z
    .string()
    .url()
    .optional()
    .describe("Zephyr Scale API base URL")
    .default(BASE_URL_DEFAULT),
});

export class ZephyrClient implements Client {
  private apiClient: ApiClient | undefined;
  private _apiToken: string | undefined;

  name = "Zephyr";
  capabilityPrefix = "zephyr";
  configPrefix = "Zephyr";
  config = ConfigurationSchema;
  operatorUrlEnvVars = ["ZEPHYR_CUSTOM_BASE_URL"];

  async configure(
    _server: any,
    config: z.infer<typeof ConfigurationSchema>,
    _cache?: any,
  ): Promise<void> {
    this._apiToken = config.api_token;
    this.apiClient = new ApiClient(
      () => this.getAuthToken(),
      config.base_url || process.env.ZEPHYR_CUSTOM_BASE_URL || BASE_URL_DEFAULT,
    );
  }

  getAuthToken(): string | null {
    // 1. Try request context
    const contextHeader =
      getRequestHeader("Zephyr-Api-Token") || getRequestHeader("Authorization");

    if (contextHeader) {
      let token = Array.isArray(contextHeader)
        ? contextHeader[0]
        : contextHeader;

      // Handle Bearer or token prefix if present
      if (token.startsWith("Bearer ")) {
        token = token.substring(7);
      }
      return token;
    }

    // 2. Fallback to configured token
    return this._apiToken || null;
  }

  isConfigured(): boolean {
    return this.apiClient !== undefined;
  }

  getApiClient() {
    if (!this.apiClient) throw new Error("Client not configured");
    return this.apiClient;
  }

  async registerTools(
    register: RegisterToolsFunction,
    _getInput: GetInputFunction,
  ): Promise<void> {
    const tools = [
      new GetProjects(this),
      new GetProject(this),
      new GetTestCycles(this),
      new GetTestCycle(this),
      new GetTestCycleLinks(this),
      new GetPriorities(this),
      new GetStatuses(this),
      new GetTestCases(this),
      new GetEnvironments(this),
      new GetTestCase(this),
      new GetTestCaseLinks(this),
      new GetTestExecution(this),
      new GetTestExecutions(this),
      new CreateTestCase(this),
      new CreateTestCycle(this),
      new UpdateTestCase(this),
      new UpdateTestCycle(this),
      new CreateTestExecution(this),
      new CreateTestCaseWebLink(this),
      new CreateTestSteps(this),
      new CreateTestCaseIssueLink(this),
      new CreateTestCycleIssueLink(this),
      new GetFolders(this),
      new CreateFolder(this),
      new CreateTestScript(this),
      new UpdateTestExecution(this),
      new CreateTestExecutionIssueLink(this),
      new GetTestCaseSteps(this),
      new GetIssueLinkTestCases(this),
      new GetIssueLinkTestCycles(this),
      new GetTestScript(this),
      new CreateTestCycleWebLink(this),
      new UpdateTestExecutionSteps(this),
      new GetTestExecutionSteps(this),
      new GetTestExecutionLinks(this),
      new GetIssueLinkTestExecutions(this),
      new GetTestPlans(this),
    ];

    for (const tool of tools) {
      register(tool.specification, tool.handle);
    }
  }
}
