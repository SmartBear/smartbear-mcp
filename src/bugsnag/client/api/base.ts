import { ToolError } from "../../../common/tools";
import type { Configuration } from "./configuration";

export interface ApiResponse<T> {
  status: number;
  headers: Headers;
  body: T;
  nextUrl?: string | null;
  totalCount?: number | null;
}

// Utility to pick only allowed fields from an object
export function pickFields<T>(obj: any, keys: (keyof T)[]): T {
  const result = {} as T;
  if (!obj) return result;
  for (const key of keys) {
    if (key in obj) {
      result[key] = obj[key];
    }
  }
  return result;
}

// Utility to pick only allowed fields from an array of objects
export function pickFieldsFromArray<T>(arr: any[], keys: (keyof T)[]): T[] {
  return arr.map((obj) => pickFields<T>(obj, keys));
}

// Utility to extract next URL path from Link header
export function getNextUrlPathFromHeader(
  headers: Headers,
  basePath: string,
): string | null {
  if (!headers) return null;
  const link = headers.get("link") || headers.get("Link");
  if (!link) return null;
  const match = link.match(/<([^>]+)>;\s*rel="next"/)?.[1];
  if (!match) return null;
  return match.replace(basePath, "");
}

// Utility to extract total count from headers
function getTotalCountFromHeader(headers: Headers): number | null {
  if (!headers) return null;
  const totalCount = headers.get("X-Total-Count");
  if (!totalCount) return null;
  const parsed = parseInt(totalCount, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

// Ensure URL is absolute and on the configured API origin.
// URLs here come from tool input (nextUrl) or from the API's own Link headers.
// Only their path and query are used on another origin: the scheme, host and
// port always come from basePath, so the auth token is never sent to, and no
// response is read from, another host (SSRF / credential leak). Rewriting
// rather than rejecting keeps pagination working when an on-premise API
// advertises a different host name in its Link headers (e.g. behind a proxy,
// or when configured by IP address).
export function ensureFullUrl(url: string, basePath: string) {
  let fullUrl: string;
  let parsed: URL;
  try {
    if (url.startsWith("//")) {
      fullUrl = new URL(url, basePath).href; // protocol-relative
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(url)) {
      fullUrl = url; // absolute
    } else {
      fullUrl = `${basePath}${url}`;
    }
    parsed = new URL(fullUrl);
  } catch {
    throw new ToolError(
      `Invalid URL: ${url}. Only URLs returned by previous tool results can be used.`,
    );
  }
  const base = new URL(basePath);
  if (parsed.origin === base.origin) {
    return fullUrl;
  }
  base.pathname = parsed.pathname;
  base.search = parsed.search;
  base.hash = "";
  return base.href;
}

const MAX_ERROR_DETAIL_LENGTH = 500;

// Build the message for a failed API response without echoing the raw body
// back to the MCP client (DASH-10306): only the status code and the messages
// from a BugSnag-style JSON error body ({"errors": [...]} or {"error": "..."})
// are kept, and they are truncated. Anything else (HTML pages, unrelated JSON,
// responses from other services) is dropped, so a misdirected request cannot
// be used to read arbitrary content through tool errors.
export async function describeFailedResponse(
  response: Response,
): Promise<string> {
  const prefix = `Request failed with status ${response.status}`;
  let body: unknown;
  try {
    body = JSON.parse(await response.text());
  } catch {
    return prefix;
  }
  const messages: string[] = [];
  if (body && typeof body === "object") {
    const { errors, error } = body as { errors?: unknown; error?: unknown };
    if (Array.isArray(errors)) {
      messages.push(
        ...errors.filter((e): e is string => typeof e === "string"),
      );
    } else if (typeof errors === "string") {
      messages.push(errors);
    }
    if (typeof error === "string") {
      messages.push(error);
    }
  }
  if (messages.length === 0) {
    return prefix;
  }
  let detail = messages.join("; ");
  if (detail.length > MAX_ERROR_DETAIL_LENGTH) {
    detail = `${detail.slice(0, MAX_ERROR_DETAIL_LENGTH)}…`;
  }
  return `${prefix}: ${detail}`;
}

// Parse a successful response's JSON body. A body that is not JSON (e.g. an
// HTML page) makes JSON.parse throw a SyntaxError quoting the start of the
// body, which would reach the MCP client in the tool error; report only the
// status instead (DASH-10306).
export async function parseJsonResponse<T>(response: Response): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch {
    throw new ToolError(
      `Response from the BugSnag API was not valid JSON (status ${response.status})`,
    );
  }
}

// Merge nextUrl query parameters with options query parameters (usually filters)
export function getQueryParams(
  nextUrl?: string | null,
  options?: Record<string, any>,
): Record<string, any> {
  const nextOptions = { query: {} as Record<string, any> };
  if (nextUrl) {
    nextOptions.query = {};
    if (!nextUrl.includes("?")) {
      throw new Error("nextUrl must contains query parameters");
    }
    new URLSearchParams(nextUrl.split("?")[1]).forEach((value, key) => {
      nextOptions.query[key] = value;
    });
  }
  if (options) {
    nextOptions.query = { ...nextOptions.query, ...options.query };
  }
  return nextOptions;
}

export class BaseAPI {
  protected configuration: Configuration;
  protected filterFields: string[];

  constructor(configuration: Configuration, filterFields?: string[]) {
    this.configuration = configuration;
    this.filterFields = filterFields || [];
  }

  async requestObject<T extends Record<string, any>>(
    url: string,
    options: Record<string, any> = {},
    fields?: (keyof T)[],
  ): Promise<ApiResponse<T>> {
    if (!this.configuration.basePath) {
      throw new Error("Base path is not configured for API requests");
    }
    if (this.configuration.headers) {
      options.headers = {
        ...this.configuration.headers,
        ...options.headers,
      };
    }
    const response: Response = await fetch(
      ensureFullUrl(url, this.configuration.basePath),
      {
        ...options,
        headers: {
          ...options.headers,
          ...this.configuration.headers,
        },
      },
    );
    if (!response.ok) {
      throw new Error(await describeFailedResponse(response));
    }

    const apiResponse = {
      status: response.status,
      headers: response.headers,
      body: await parseJsonResponse<any>(response),
    };

    if (fields) {
      apiResponse.body = pickFields<T>(apiResponse.body, fields);
    }

    if (this.filterFields) {
      this.sanitizeResponse(apiResponse.body);
    }

    return apiResponse;
  }

  /**
   * Fetches an array of resources from the API with support for pagination and field filtering.
   *
   * @template T - The type of objects in the response array, must extend Record<string, any>
   * @param url - The API endpoint URL to fetch data from
   * @param options - Optional request configuration including headers and other fetch options
   * @param fetchAll - Whether to automatically fetch all pages of paginated results (default: false)
   * @param fields - Optional array of field names to include in the response objects
   * @returns A Promise resolving to an ApiResponse containing an array of type T
   *
   * @throws {ToolError} When the HTTP request fails with a non-ok status
   * @throws {Error} When the response data is not an array
   *
   * @example
   * ```typescript
   * const response = await client.requestArray<User>('/users', {}, true, ['id', 'name']);
   * console.log(response.body); // Array of User objects with only id and name fields
   * ```
   */
  async requestArray<T extends Record<string, any>>(
    url: string,
    options: Record<string, any> = {},
    fetchAll: boolean = true,
    fields?: (keyof T)[],
  ): Promise<ApiResponse<T[]>> {
    let results: T[] = [];
    let nextUrl: string | null = url;
    let apiResponse: ApiResponse<T[]>;
    do {
      nextUrl = ensureFullUrl(nextUrl, this.configuration.basePath);
      const response: Response = await fetch(nextUrl, {
        ...options,
        headers: {
          ...options.headers,
          ...this.configuration.headers,
        },
      });
      if (!response.ok) {
        throw new ToolError(await describeFailedResponse(response));
      }

      const data = await parseJsonResponse<T>(response);
      nextUrl = getNextUrlPathFromHeader(
        response.headers,
        this.configuration.basePath,
      );
      if (!Array.isArray(data)) {
        throw new Error("Expected response to be an array");
      }
      results = results.concat(data);

      apiResponse = {
        status: response.status,
        headers: response.headers,
        nextUrl: nextUrl,
        totalCount: getTotalCountFromHeader(response.headers),
        body: results,
      };
    } while (fetchAll && nextUrl);

    if (fields) {
      apiResponse.body = pickFieldsFromArray<T>(apiResponse.body, fields);
    }

    if (this.filterFields) {
      apiResponse.body.forEach((item) => {
        this.sanitizeResponse(item);
      });
    }

    return apiResponse;
  }

  private sanitizeResponse<T extends Record<string, any>>(data: T): void {
    if (!data) return;
    for (const key of this.filterFields) {
      if (key in data) {
        delete data[key];
      }
    }
  }
}
