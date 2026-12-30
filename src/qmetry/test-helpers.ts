import { vi } from "vitest";

// Shared by the QMetry API client tests: connection arguments, fetch responses
// and access to what was sent.

export const token = "fake-token";
export const baseUrl = "https://qmetry.example";
export const projectKey = "TEST_PROJECT";

/** Headers every request made with the connection arguments above must carry. */
export const authHeaders = { apikey: token, project: projectKey };
export const jsonHeaders = {
  ...authHeaders,
  "Content-Type": "application/json",
};

export const mockOk = (data: unknown) => ({
  ok: true,
  status: 200,
  headers: new Headers({ "content-type": "application/json" }),
  json: async () => data,
  text: async () => JSON.stringify(data),
});

/** A failed response; an object body is sent as JSON, a string as plain text. */
export const mockFail = (status: number, body: unknown) => ({
  ok: false,
  status,
  headers: new Headers({
    "content-type":
      typeof body === "string" ? "text/plain" : "application/json",
  }),
  text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
});

/** QMetry returns a row's `udfjson` as JSON text or as an already parsed object. */
export const UDF_JSON_FORMS: [
  form: string,
  encode: (udfs: Record<string, unknown>) => unknown,
][] = [
  ["JSON text", (udfs) => JSON.stringify(udfs)],
  ["an object", (udfs) => udfs],
];

/** Makes every fetch succeed with `data`. */
export const mockFetchOk = (data: unknown = {}) => {
  globalThis.fetch = vi.fn().mockResolvedValue(mockOk(data));
};

/** Makes every fetch fail with `status` and `body`. */
export const mockFetchFail = (status: number, body: unknown) => {
  globalThis.fetch = vi.fn().mockResolvedValue(mockFail(status, body));
};

/** The nth fetch call as { url, method, headers, body }, with a JSON body parsed. */
export const sentRequest = (index = 0) => {
  const [url, init] = vi.mocked(globalThis.fetch).mock.calls[index];
  return {
    url: String(url),
    method: init?.method,
    headers: init?.headers as Record<string, string>,
    body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body,
  };
};
