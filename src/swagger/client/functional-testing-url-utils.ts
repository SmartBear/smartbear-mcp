import type {
  CreateFunctionalTestingTestParameter,
  CreateFunctionalTestingTestStep,
} from "./functional-testing-types";

const MAX_SANITIZED_NAME_LENGTH = 25;

/** Returns the `{name}` placeholder names found in `url`, e.g. `/pet/{petId}` -> `["petId"]`. */
export function extractPathParamNames(url: string): string[] {
  return Array.from(url.matchAll(/{([^}]+)}/g), (m) => m[1]);
}

export function convertPathVarsToReflectVars(
  value: string,
  resolveName: (name: string) => string = (name) => name,
): string {
  return value.replace(
    /{([^}]+)}/g,
    (_match, name) => `\${var(${resolveName(name)})}`,
  );
}

/** Converts a hostname into a safe parameter name suffix by stripping non-alphanumeric characters and truncating. */
export function sanitizeForParamName(value: string): string {
  return value
    .replace(/[^a-zA-Z0-9]/g, "")
    .substring(0, MAX_SANITIZED_NAME_LENGTH);
}

export function hostnameFor(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

/**
 * Derives the definition-level parameter name generated for a step's `baseUrl`.
 */
export function baseUrlParamName(baseUrl: string, apiName?: string): string {
  const suffix = sanitizeForParamName(apiName || hostnameFor(baseUrl));
  return `baseURL${suffix}`;
}

/**
 * Splits `url` into the portion following `baseUrl`, normalizing `/` boundaries.
 * Returns `null` when `url` does not start with `baseUrl`.
 */
export function splitUrlByBaseUrl(
  url: string,
  baseUrl: string,
): { normalizedBase: string; remainder: string } | null {
  const normalizedBase = normalizeBaseUrl(baseUrl);
  if (url === normalizedBase) {
    return { normalizedBase, remainder: "/" };
  }
  if (url.startsWith(`${normalizedBase}/`)) {
    return { normalizedBase, remainder: url.slice(normalizedBase.length) };
  }
  return null;
}

/** Returns `base`, or `base` suffixed with the first unused numeric suffix. */
export function generateUniqueParamName(
  base: string,
  usedNames: Set<string>,
): string {
  if (!usedNames.has(base)) {
    return base;
  }
  let counter = 2;
  while (usedNames.has(`${base}${counter}`)) {
    counter++;
  }
  return `${base}${counter}`;
}

export type TemplatedFunctionalTestingTestStep = Omit<
  CreateFunctionalTestingTestStep,
  "baseUrl" | "apiName" | "apiOwner"
>;

interface BaseUrlTemplatingResult {
  steps: TemplatedFunctionalTestingTestStep[] | undefined;
  parameters: CreateFunctionalTestingTestParameter[];
}

/**
 * Steps of one API may set `apiOwner` inconsistently. When all steps that set
 * it for the same `apiName` and base URL agree, the steps without it take that
 * owner, so the API still gets one parameter. With conflicting owners nothing
 * is filled in.
 */
function fillMissingApiOwners(
  steps: CreateFunctionalTestingTestStep[] | undefined,
): CreateFunctionalTestingTestStep[] | undefined {
  const apiKeyFor = (step: CreateFunctionalTestingTestStep): string | null => {
    if (!step.baseUrl || !step.apiName) return null;
    const split = splitUrlByBaseUrl(step.url, step.baseUrl);
    return split ? JSON.stringify([step.apiName, split.normalizedBase]) : null;
  };

  const ownersByApi = new Map<string, Set<string>>();
  for (const step of steps ?? []) {
    const apiKey = apiKeyFor(step);
    if (!apiKey || !step.apiOwner) continue;
    const owners = ownersByApi.get(apiKey) ?? new Set<string>();
    owners.add(step.apiOwner);
    ownersByApi.set(apiKey, owners);
  }

  return steps?.map((step) => {
    if (step.apiOwner) return step;
    const apiKey = apiKeyFor(step);
    const owners = apiKey ? ownersByApi.get(apiKey) : undefined;
    return owners?.size === 1 ? { ...step, apiOwner: [...owners][0] } : step;
  });
}

/**
 * Extracts each step's `baseUrl` into a definition-level `baseURL<ApiName>` parameter, one per API (owner and
 * name) and base URL (falling back to one per base URL named `baseURL<Host>` when `apiName` is not set),
 * templates it into the step's `url`, and converts any
 * remaining `{pathParam}` placeholders into `${var(pathParam)}` definition-level parameters.
 */
export function applyBaseUrlTemplating(
  steps: CreateFunctionalTestingTestStep[] | undefined,
  callerParameters: CreateFunctionalTestingTestParameter[] | undefined,
): BaseUrlTemplatingResult {
  const callerNames = (callerParameters ?? []).map((p) => p.name);
  const usedNames = new Set<string>(callerNames);
  // Caller-supplied parameters not yet bound to a base URL / path param. Each
  // can be bound once; generated names are never reused for another key.
  const unboundCallerNames = new Set<string>(callerNames);
  const paramNamesByKey = new Map<string, string>();
  const generatedParams: CreateFunctionalTestingTestParameter[] = [];

  const getOrCreateParamName = (
    key: string,
    desiredName: string,
    value: string,
  ): string => {
    let paramName = paramNamesByKey.get(key);
    if (paramName) {
      return paramName;
    }
    if (unboundCallerNames.has(desiredName)) {
      // A caller-supplied parameter already carries this exact name (and its
      // value) — bind the step to it instead of minting an empty duplicate.
      unboundCallerNames.delete(desiredName);
      paramName = desiredName;
      paramNamesByKey.set(key, paramName);
      return paramName;
    }
    paramName = generateUniqueParamName(desiredName, usedNames);
    paramNamesByKey.set(key, paramName);
    usedNames.add(paramName);
    generatedParams.push({ name: paramName, value });
    return paramName;
  };

  const resultSteps = fillMissingApiOwners(steps)?.map((step) => {
    const { baseUrl, apiName, apiOwner, url, ...rest } = step;

    let prefix = "";
    let remainder = url;

    if (baseUrl) {
      const split = splitUrlByBaseUrl(url, baseUrl);
      if (split === null) {
        throw new Error(
          `Step url "${url}" must start with its baseUrl "${baseUrl}"`,
        );
      }
      // One parameter per API (owner and name, like the UI), so APIs that share
      // a server URL, e.g. ones created from the same template, still get
      // separate parameters. JSON keeps the key unambiguous whatever the values.
      const key = apiName
        ? `api:${JSON.stringify([apiOwner ?? "", apiName, split.normalizedBase])}`
        : `baseUrl:${split.normalizedBase}`;
      const paramName = getOrCreateParamName(
        key,
        baseUrlParamName(baseUrl, apiName),
        split.normalizedBase,
      );
      prefix = `\${var(${paramName})}`;
      remainder = split.remainder;
    }

    // {pathParam} placeholders are always converted to ${var(name)}, whether
    // or not the step also has a baseUrl.
    const templatedRemainder = convertPathVarsToReflectVars(
      remainder,
      (pathParamName) =>
        getOrCreateParamName(`pathParam:${pathParamName}`, pathParamName, ""),
    );

    return { ...rest, url: `${prefix}${templatedRemainder}` };
  });

  return {
    steps: resultSteps,
    parameters: [...generatedParams, ...(callerParameters ?? [])],
  };
}
