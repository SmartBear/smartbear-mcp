import { appendClientIdentity } from "../../common/info";
import { ToolError } from "../../common/tools";
import type {
  CancelFunctionalTestingSuiteExecutionParams,
  CreateFunctionalTestingSuiteParams,
  CreateFunctionalTestingSuiteResponse,
  CreateFunctionalTestingTestParameter,
  CreateFunctionalTestingTestParams,
  CreateFunctionalTestingTestResponse,
  EnvironmentProfile,
  GetFunctionalTestHistoryParams,
  GetFunctionalTestingExecutionTestParams,
  GetFunctionalTestingSuiteExecutionParams,
  ListEnvironmentsResponse,
  ListFunctionalTestingSuiteExecutionsParams,
  ListSuiteExecutionsResponse,
  ListSuitesApiResponse,
  ListSuitesResponse,
  ListTestsResponse,
  RunFunctionalTestingSuiteParams,
  RunFunctionalTestingTestParams,
  TestRunHistoryResponse,
} from "./functional-testing-types";
import {
  applyBaseUrlTemplating,
  type TemplatedFunctionalTestingTestStep,
} from "./functional-testing-url-utils";

const API_HOSTNAME = "api.reflect.run";

export const FUNCTIONAL_TESTING_API_KEY_HEADER = "X-API-KEY";

// SFT API responses identify the suite by `suiteId`,
// renaming the field to avoid suiteId / slug confusion.
function renameSuiteIdToSlug(
  data: Record<string, unknown>,
): Record<string, unknown> {
  if ("suiteId" in data) {
    const { suiteId, ...rest } = data;
    return { ...rest, slug: suiteId };
  }
  return data;
}

export class FunctionalTestingAPI {
  private readonly baseUrl: string;

  constructor(
    private readonly getToken: () => string | null,
    private readonly userAgent: string,
    baseUrl?: string,
  ) {
    this.baseUrl = baseUrl || `https://${API_HOSTNAME}/v1`;
  }

  getFtHeaders(): Record<string, string> {
    const token = this.getToken();
    if (!token) {
      throw new ToolError("Swagger Functional Testing API token not found");
    }
    return {
      [FUNCTIONAL_TESTING_API_KEY_HEADER]: token,
      "Content-Type": "application/json",
      "User-Agent": appendClientIdentity(this.userAgent),
    };
  }

  /**
   * Wrapper around the fetch function for the Functional Testing API. It generates the full URL and performs
   * common error handling.
   * @param relativePath Path of the resource to fetch relative to the base URL
   * @param init RequestInit passed to the fetch function
   * @param onFailure Handler that generates the error message for failed responses
   * @returns Response having asserted it has not failed (status is 2xx)
   */
  private async ftFetch(
    relativePath: string,
    init: RequestInit,
    onFailure: ErrorMessageFn,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/${relativePath}`, init);
    } catch (err: any) {
      // An exception being thrown by fetch() can happen for networking or TLS issues. Attempt to
      // extract the code to include it in the error message.
      const code = err.cause?.code;
      if (code) {
        throw new ToolError(
          `Failed to reach Swagger Functional Testing API: ${code}. Please verify your settings and network connectivity.`,
        );
      }

      throw new ToolError(
        "Swagger Functional Testing service is currently unreachable. Retry after a moment.",
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw new ToolError(
        "Authentication failed. Verify your API token is valid and has not expired.",
      );
    }

    if (!response.ok) {
      throw new ToolError(await onFailure(response));
    }

    return response;
  }

  async createTest(
    args: CreateFunctionalTestingTestParams,
  ): Promise<CreateFunctionalTestingTestResponse> {
    const { steps, parameters, ...rest } = args;

    let templatedSteps: TemplatedFunctionalTestingTestStep[] | undefined;
    let mergedParameters: CreateFunctionalTestingTestParameter[];
    try {
      ({ steps: templatedSteps, parameters: mergedParameters } =
        applyBaseUrlTemplating(steps, parameters));
    } catch (error) {
      throw new ToolError(
        error instanceof Error ? error.message : String(error),
      );
    }

    const sanitizedSteps = templatedSteps?.map((step) => ({
      ...step,
      type: "api",
    }));
    const response = await this.ftFetch(
      `tests`,
      {
        method: "POST",
        headers: this.getFtHeaders(),
        body: JSON.stringify({
          ...rest,
          type: "api",
          steps: sanitizedSteps,
          ...(mergedParameters.length > 0
            ? { parameters: mergedParameters }
            : {}),
        }),
      },
      errorMessageFor(`create Functional Testing test`),
    );

    return response.json();
  }

  async listTests(): Promise<ListTestsResponse> {
    const response = await this.ftFetch(
      `tests`,
      {
        method: "GET",
        headers: this.getFtHeaders(),
      },
      errorMessageFor(`list Functional Testing tests`),
    );

    return response.json();
  }

  async runTest(args: RunFunctionalTestingTestParams): Promise<unknown> {
    if (!args.testId) throw new ToolError("testId argument is required");

    const environment = await this.resolveEnvironment(args.environmentName);
    const body = environment
      ? JSON.stringify({ environmentProfile: environment.id })
      : undefined;

    const response = await this.ftFetch(
      `tests/${encodeURIComponent(args.testId)}/executions`,
      {
        method: "POST",
        headers: this.getFtHeaders(),
        body,
      },
      environment
        ? runWithEnvironmentFailure("run test", environment.name)
        : errorMessageFor(`run test`),
    );

    return response.json();
  }

  async getTestExecution(
    args: GetFunctionalTestingExecutionTestParams,
  ): Promise<unknown> {
    if (!args.executionId) {
      throw new ToolError("executionId argument is required");
    }

    const response = await this.ftFetch(
      `executions/${encodeURIComponent(args.executionId)}`,
      {
        method: "GET",
        headers: this.getFtHeaders(),
      },
      errorMessageFor("get test status"),
    );

    const data = (await response.json()) as Record<string, unknown>;
    // Reflect API returns video recording URL for each test run, which SFT does not need so we remove it.
    if (Array.isArray(data.tests)) {
      for (const test of data.tests as Record<string, unknown>[]) {
        const run = test.run as Record<string, unknown> | undefined;
        if (run) {
          delete run.videoUrl;
        }
      }
    }
    return data;
  }

  async listSuiteExecutions(
    args: ListFunctionalTestingSuiteExecutionsParams,
  ): Promise<ListSuiteExecutionsResponse> {
    if (!args.slug) throw new ToolError("slug argument is required");

    const response = await this.ftFetch(
      `suites/${encodeURIComponent(args.slug)}/executions`,
      {
        method: "GET",
        headers: this.getFtHeaders(),
      },
      handleStatus(
        new Map([
          // Defensive: the Reflect API currently returns 200 with an empty
          // `executions.data` list for an unknown slug rather than a 404, so this
          // branch is not expected to fire today. Kept in case the API starts
          // returning 404 for missing suites.
          [
            404,
            "Test suite not found. Verify the slug is correct and belongs to your workspace.",
          ],
        ]),
        errorMessageFor("list suite executions"),
      ),
    );

    const data: ListSuiteExecutionsResponse = await response.json();
    return {
      slug: args.slug,
      executions: {
        data: data.executions.data.map(
          ({ executionId, status, isFinished, url }) => ({
            executionId,
            status,
            isFinished,
            url,
          }),
        ),
      },
    };
  }

  async createSuite(
    args: CreateFunctionalTestingSuiteParams,
  ): Promise<CreateFunctionalTestingSuiteResponse> {
    const response = await this.ftFetch(
      `suites`,
      {
        method: "POST",
        headers: this.getFtHeaders(),
        body: JSON.stringify({
          name: args.name,
          agentName: args.agentName,
          runApiTests: args.runApiTests,
        }),
      },
      errorMessageFor("create Functional Testing suite"),
    );

    const data: CreateFunctionalTestingSuiteResponse = await response.json();
    return {
      slug: data.slug,
      url: data.url,
    };
  }

  async listSuites(): Promise<ListSuitesResponse> {
    const response = await this.ftFetch(
      `suites`,
      {
        method: "GET",
        headers: this.getFtHeaders(),
      },
      errorMessageFor("list Functional Testing suites"),
    );

    const data: ListSuitesApiResponse = await response.json();
    return {
      suites: data.suites.data.map(({ name, suiteId, created }) => ({
        name,
        slug: suiteId,
        created,
      })),
    };
  }

  async listEnvironments(): Promise<ListEnvironmentsResponse> {
    const response = await this.ftFetch(
      `environments`,
      {
        method: "GET",
        headers: this.getFtHeaders(),
      },
      handleStatus(
        new Map([
          [
            400,
            "Environment profiles are only available for Swagger Functional Testing (API Hub) accounts. " +
              "The account linked to this API token does not belong to an API Hub organization.",
          ],
        ]),
        errorMessageFor("list Functional Testing environment profiles"),
      ),
    );

    const data: ListEnvironmentsResponse = await response.json();
    return {
      environments: data.environments.map(({ id, name }) => ({ id, name })),
    };
  }

  private async resolveEnvironment(
    environmentName: string | undefined,
  ): Promise<EnvironmentProfile | undefined> {
    if (!environmentName) return undefined;
    const { environments } = await this.listEnvironments();
    // Environment names are unique ignoring case (enforced when they are created), so this matches at most one.
    const wanted = environmentName.toLowerCase();
    const environment = environments.find(
      (e) => e.name.toLowerCase() === wanted,
    );
    if (!environment) {
      throw new ToolError(
        `Environment profile "${environmentName}" was not found. ` +
          "It may not exist or may have been deleted. Use `swagger_list_environments` to see available environments.",
      );
    }
    return environment;
  }

  async cancelSuiteExecution(
    args: CancelFunctionalTestingSuiteExecutionParams,
  ): Promise<unknown> {
    if (!args.slug) throw new ToolError("slug argument is required");
    if (!args.executionId) {
      throw new ToolError("executionId argument is required");
    }

    const response = await this.ftFetch(
      `suites/${encodeURIComponent(args.slug)}/executions/${encodeURIComponent(args.executionId)}/cancel`,
      {
        method: "PATCH",
        headers: this.getFtHeaders(),
      },
      handleStatus(
        new Map([
          [
            404,
            "Suite execution not found. Verify the slug and executionId are correct and belong to your workspace.",
          ],
          [
            409,
            "Suite execution cannot be canceled because it has already finished.",
          ],
        ]),
        errorMessageFor("cancel suite execution"),
      ),
    );

    return renameSuiteIdToSlug(
      (await response.json()) as Record<string, unknown>,
    );
  }

  async runSuite(args: RunFunctionalTestingSuiteParams): Promise<unknown> {
    if (!args.slug) throw new ToolError("slug argument is required");

    const environment = await this.resolveEnvironment(args.environmentName);
    const overrides = {
      ...(args.tunnelAgentName && { agent: { name: args.tunnelAgentName } }),
      ...(environment && { environmentProfile: environment.id }),
    };
    const body =
      Object.keys(overrides).length > 0
        ? JSON.stringify({ overrides })
        : undefined;

    const response = await this.ftFetch(
      `suites/${args.slug}/executions`,
      {
        method: "POST",
        headers: this.getFtHeaders(),
        body,
      },
      runWithEnvironmentFailure("run suite", environment?.name),
    );

    return renameSuiteIdToSlug(
      (await response.json()) as Record<string, unknown>,
    );
  }

  async getSuiteExecution(
    args: GetFunctionalTestingSuiteExecutionParams,
  ): Promise<unknown> {
    if (!args.slug) throw new ToolError("slug argument is required");
    if (!args.executionId) {
      throw new ToolError("executionId argument is required");
    }

    const response = await this.ftFetch(
      `suites/${args.slug}/executions/${args.executionId}`,
      {
        method: "GET",
        headers: this.getFtHeaders(),
      },
      errorMessageFor("get suite execution status"),
    );

    const data = (await response.json()) as Record<string, unknown>;
    // Reflect API returns video recording URL for each test run within suite, which SFT does not need so we remove it.
    const testsData = (data.tests as Record<string, unknown> | undefined)?.data;
    if (Array.isArray(testsData)) {
      for (const test of testsData as Record<string, unknown>[]) {
        if (Array.isArray(test.runs)) {
          for (const run of test.runs as Record<string, unknown>[]) {
            delete run.videoUrl;
          }
        }
      }
    }
    return renameSuiteIdToSlug(data);
  }

  async getTestHistory(
    args: GetFunctionalTestHistoryParams,
  ): Promise<TestRunHistoryResponse> {
    if (!args.testId) throw new ToolError("testId argument is required");

    const params = new URLSearchParams();
    if (args.limit !== undefined) params.set("limit", String(args.limit));
    if (args.offset !== undefined) params.set("offset", String(args.offset));
    const query = params.toString() ? `?${params.toString()}` : "";

    const response = await this.ftFetch(
      `tests/${encodeURIComponent(args.testId)}/runs${query}`,
      {
        method: "GET",
        headers: this.getFtHeaders(),
      },
      handleStatus(
        new Map([
          [404, "Test not found. Verify the testId belongs to your workspace."],
        ]),
        errorMessageFor("get test execution history"),
      ),
    );

    return response.json();
  }
}

/**
 * Maps a failed (status code other than 2xx) HTTP response to a string explaining the failure.
 */
type ErrorMessageFn = (response: Response) => string | Promise<string>;

/**
 * Returns an error message handler that selects the message to return based on the
 * response's status code. If no match is found, delegates on the default function
 * @param messages Map associating status code -> error message
 * @param defaultMessage Default function if no entry is found in the map for the responses status code
 */
function handleStatus(
  messages: Map<number, string>,
  defaultMessage: ErrorMessageFn,
): ErrorMessageFn {
  return (response) =>
    messages.get(response.status) || defaultMessage(response);
}

/**
 * Error handler for running a test or a suite. The backend answers 409 with the error code ENVIRONMENT_DELETED when
 * the profile was deleted after the name was looked up, or (suite only) when the suite's saved profile was deleted.
 * Other 409s (for example a conflict unrelated to the environment) must not be reported as a deleted environment,
 * so the body is checked.
 */
function runWithEnvironmentFailure(
  operation: string,
  environmentName: string | undefined,
): ErrorMessageFn {
  const generic = errorMessageFor(operation);
  return async (response) => {
    if (response.status === 409 && (await isEnvironmentDeleted(response))) {
      return environmentName
        ? `Environment profile "${environmentName}" was deleted before the run could be queued. ` +
            "Use `swagger_list_environments` to see available environments."
        : "The environment profile saved on the suite was deleted. " +
            "Pass `environmentName` (see `swagger_list_environments`) to run with another environment.";
    }
    return generic(response);
  };
}

async function isEnvironmentDeleted(response: Response): Promise<boolean> {
  try {
    const body = (await response.json()) as {
      errors?: { code?: string }[];
    };
    return body.errors?.some((e) => e.code === "ENVIRONMENT_DELETED") ?? false;
  } catch {
    return false;
  }
}

/**
 * Returns an error message handler that renders a message based on the responses
 * status code, status text as well as the given operation. The operation is concatenated
 * so must not start with uppercase
 * @param operation description of the attempted operation
 */
function errorMessageFor(operation: string): ErrorMessageFn {
  return (response) =>
    `Failed to ${operation}: ${response.status} ${response.statusText}`;
}
