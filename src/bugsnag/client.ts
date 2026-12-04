import { createHmac } from "node:crypto";
import { z } from "zod";
import { CacheService } from "../common/cache";
import { getUserAgent } from "../common/info";
import { getRequestContext, getRequestHeader } from "../common/request-context";
import type { SmartBearMcpServer } from "../common/server";
import { ToolError } from "../common/tools";
import type {
  Client,
  GetInputFunction,
  RegisterResourceFunction,
  RegisterToolsFunction,
} from "../common/types";
import { CurrentUserAPI } from "./client/api/CurrentUser";
import { Configuration } from "./client/api/configuration";
import { ErrorAPI } from "./client/api/Error";
import type {
  Build,
  EventField,
  Organization,
  Project,
  Release,
  TraceField,
} from "./client/api/index";
import { ProjectAPI } from "./client/api/Project";
import type { FilterObject } from "./client/filters";
import { GetError } from "./tool/error/get-error";
import { ListProjectErrors } from "./tool/error/list-project-errors";
import { UpdateError } from "./tool/error/update-error";
import { GetEvent } from "./tool/event/get-event";
import { GetEventDetailsFromDashboardUrl } from "./tool/event/get-event-details-from-dashboard-url";
import { ListErrorEvents } from "./tool/event/list-error-events";
import { GetNetworkEndpointGroupings } from "./tool/performance/get-network-endpoint-groupings";
import { GetSpanGroup } from "./tool/performance/get-span-group";
import { GetTrace } from "./tool/performance/get-trace";
import { ListSpanGroups } from "./tool/performance/list-span-groups";
import { ListSpans } from "./tool/performance/list-spans";
import { ListTraceFields } from "./tool/performance/list-trace-fields";
import { SetNetworkEndpointGroupings } from "./tool/performance/set-network-endpoint-groupings";
import { GetCurrentProject } from "./tool/project/get-current-project";
import { ListProjectCollaborators } from "./tool/project/list-project-collaborators";
import { ListProjectEventFilters } from "./tool/project/list-project-event-filters";
import { ListProjects } from "./tool/project/list-projects";
import { GetBuild } from "./tool/release/get-build";
import { GetRelease } from "./tool/release/get-release";
import { ListReleases } from "./tool/release/list-releases";

const HUB_PREFIX = "00000";
const DEFAULT_DOMAIN = "bugsnag.com";
const HUB_DOMAIN = "bugsnag.smartbear.com";
const BUGSNAG_CACHE_TTL_SECONDS = 60;

// Hostnames that can never be a real Bugsnag deployment (on-premise or
// otherwise): Kubernetes' own internal service-discovery DNS. No legitimate
// `endpoint` configuration would ever name one of these — they only show up
// when something is being used to reach the cluster's internal API, as in
// the reported exploit.
function isKubernetesInternalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (h === "metadata.google.internal") return true;
  if (h === "kubernetes" || h.startsWith("kubernetes.")) return true;
  if (h === "svc" || h.endsWith(".svc")) return true;
  if (h.endsWith(".cluster.local")) return true;
  return false;
}

function isIPv4Literal(hostname: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
}

// Addresses that are never a legitimate remote API target for anyone,
// on-premise customers included: loopback, the 169.254.0.0/16 link-local
// block cloud providers use for instance metadata (e.g. 169.254.169.254 —
// the exact target used in the reported exploit), and the "this network"
// block. Deliberately NOT blocking RFC1918 private ranges (10/8, 172.16/12,
// 192.168/16): on-premise Bugsnag installations can legitimately sit on a
// private address reachable from wherever this server runs, and we have no
// way to distinguish that from an internal pivot target from the endpoint
// value alone.
function isForbiddenIPv4(hostname: string): boolean {
  const octets = hostname.split(".").map(Number);
  if (
    octets.length !== 4 ||
    octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)
  ) {
    return true; // malformed literal: refuse rather than guess
  }
  const [a, b] = octets;
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 0) return true; // "this" network
  if (a === 100 && b === 100 && octets[2] === 100 && octets[3] === 200)
    return true; // Alibaba metadata
  if (a === 192 && b === 0 && octets[2] === 0 && octets[3] === 192) return true; // Oracle metadata
  return false;
}

// Expand an IPv6 literal into its eight 16-bit groups. Works on the canonical
// form produced by WHATWG URL (which already rewrites any embedded dotted
// IPv4 tail, e.g. `::ffff:127.0.0.1` -> `::ffff:7f00:1`), but also accepts a
// trailing dotted quad defensively. Returns undefined for anything malformed.
function parseIPv6Groups(address: string): number[] | undefined {
  let addr = address;
  const dotted = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(addr);
  if (dotted) {
    const octets = dotted[2].split(".").map(Number);
    if (octets.some((o) => o > 255)) return undefined;
    addr =
      dotted[1] +
      `${((octets[0] << 8) | octets[1]).toString(16)}:` +
      `${((octets[2] << 8) | octets[3]).toString(16)}`;
  }

  const halves = addr.split("::");
  if (halves.length > 2) return undefined;
  const toGroups = (s: string): string[] => (s === "" ? [] : s.split(":"));
  const head = toGroups(halves[0]);
  const tail = halves.length === 2 ? toGroups(halves[1]) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return undefined;

  const groups = [...head, ...Array(missing).fill("0"), ...tail];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return undefined;
  return groups.map((g) => Number.parseInt(g, 16));
}

// RFC 6052 section 2.2 layouts for an IPv4 address embedded under a NAT64
// prefix of the given length, as byte offsets into the 16-byte address. Byte 8
// (bits 64-71, the "u" octet) is always skipped, so prefixes shorter than /96
// split the IPv4 address around it.
const NAT64_IPV4_BYTE_OFFSETS: Record<number, number[]> = {
  48: [6, 7, 9, 10],
  56: [7, 9, 10, 11],
  64: [9, 10, 11, 12],
  96: [12, 13, 14, 15],
};

function ipv4FromBytes(bytes: number[], offsets: number[]): string {
  return offsets.map((i) => bytes[i]).join(".");
}

// If the IPv6 address embeds an IPv4 address that the network stack (or a
// translator) may actually deliver to, return every plausible decoding in
// dotted form so the IPv4 rules above can be applied. Covers:
//   ::ffff:0:0/96      IPv4-mapped        (::ffff:7f00:1)
//   ::ffff:0:0:0/96    IPv4-translated    (::ffff:0:7f00:1, RFC 2765)
//   ::/96              IPv4-compatible    (::7f00:1, deprecated)
//   64:ff9b::/96       NAT64 well-known   (64:ff9b::a9fe:a9fe, RFC 6052)
//   64:ff9b:1::/48     NAT64 local-use    (RFC 8215)
//
// The local-use block is a /48 out of which operators carve their own
// translator prefix, which may be any RFC 6052 length >= /48 (/48, /56, /64
// or /96). We cannot know which one the network in front of this server uses,
// and each length places the IPv4 bits differently — e.g. under a /64 prefix
// 64:ff9b:1:0:a9:fea9:fe00:0 reaches 169.254.169.254, while reading only the
// last 32 bits would yield 254.0.0.0. So return the decoding for every
// possible length; the caller rejects the address if any of them is forbidden.
function embeddedIPv4Candidates(groups: number[]): string[] {
  const zeros = (from: number, to: number) =>
    groups.slice(from, to).every((g) => g === 0);
  const bytes = groups.flatMap((g) => [g >> 8, g & 255]);

  const isNat64LocalUse =
    groups[0] === 0x64 && groups[1] === 0xff9b && groups[2] === 1;
  if (isNat64LocalUse) {
    return Object.values(NAT64_IPV4_BYTE_OFFSETS).map((offsets) =>
      ipv4FromBytes(bytes, offsets),
    );
  }

  const isMapped = zeros(0, 5) && groups[5] === 0xffff;
  const isTranslated = zeros(0, 4) && groups[4] === 0xffff && groups[5] === 0;
  const isCompatible = zeros(0, 6);
  const isNat64WellKnown =
    groups[0] === 0x64 && groups[1] === 0xff9b && zeros(2, 6);
  if (!(isMapped || isTranslated || isCompatible || isNat64WellKnown)) {
    return [];
  }
  return [ipv4FromBytes(bytes, NAT64_IPV4_BYTE_OFFSETS[96])];
}

// Known cloud instance-metadata services reachable over IPv6. These live
// inside fc00::/7 (ULA), but the rest of that range is ordinary private
// address space — the IPv6 counterpart of RFC1918 — which on-premise Bugsnag
// installations can legitimately use, so only these exact addresses are
// blocked rather than the whole range.
const IPV6_METADATA_ADDRESSES: number[][] = [
  [0xfd00, 0xec2, 0, 0, 0, 0, 0, 0x254], // AWS IMDS (fd00:ec2::254)
  [0xfd20, 0xce, 0, 0, 0, 0, 0, 0x254], // GCP metadata (fd20:ce::254)
];

// IPv6 equivalents of the IPv4 checks above: loopback, unspecified,
// link-local and known metadata addresses, plus any IPv6 form that embeds an
// IPv4 address (checked against the IPv4 ranges above). Like RFC1918 for
// IPv4, private ULA (fc00::/7) addresses are otherwise allowed.
function isForbiddenIPv6(hostname: string): boolean {
  // URL.hostname keeps the [brackets] for IPv6 literals; drop any zone id.
  const h = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/%.*$/, "");
  const groups = parseIPv6Groups(h);
  if (!groups) return true; // malformed literal: refuse rather than guess

  const allZeroUpTo = (n: number) => groups.slice(0, n).every((g) => g === 0);
  if (allZeroUpTo(7) && (groups[7] === 0 || groups[7] === 1)) return true; // :: / ::1
  if ((groups[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if (
    IPV6_METADATA_ADDRESSES.some((addr) =>
      addr.every((g, i) => g === groups[i]),
    )
  ) {
    return true; // cloud metadata
  }

  return embeddedIPv4Candidates(groups).some(isForbiddenIPv4);
}

// Only called when `endpoint` could have come from an untrusted per-request
// source (see call site). Without this check it becomes an SSRF primitive:
// the server would issue authenticated requests to whatever host/IP the
// caller names, including cloud metadata services and cluster-internal
// APIs, as demonstrated in the reported exploit.
//
// Scope is deliberately narrow — only addresses/hostnames that could never
// be a legitimate on-premise Bugsnag deployment — to avoid breaking existing
// on-premise configurations we have no visibility into (this client is used
// by many customers). It is also a hostname/IP-literal check, not a
// DNS-resolving one: it does not protect against a public hostname that
// resolves (now or via later DNS rebinding) to a private address. Closing
// either gap further should go through `MCP_ALLOWED_ENDPOINTS`
// (src/common/client-registry.ts), the existing opt-in allowlist already
// used for this purpose by other clients, rather than a broader hard block
// here.
function assertSafeCustomEndpoint(endpoint: string): void {
  const hostname = new URL(endpoint).hostname;
  if (isIPv4Literal(hostname)) {
    if (isForbiddenIPv4(hostname)) {
      throw new ToolError(
        `Unsafe Bugsnag endpoint: ${hostname} is a loopback, link-local or metadata address`,
      );
    }
    return;
  }
  if (hostname.includes(":")) {
    if (isForbiddenIPv6(hostname)) {
      throw new ToolError(
        `Unsafe Bugsnag endpoint: ${hostname} is a loopback or link-local address`,
      );
    }
    return;
  }
  const bare = hostname.toLowerCase().replace(/\.$/, "");
  if (bare === "localhost" || bare.endsWith(".localhost")) {
    throw new ToolError("Unsafe Bugsnag endpoint: localhost is not allowed");
  }
  if (isKubernetesInternalHostname(hostname)) {
    throw new ToolError(
      `Unsafe Bugsnag endpoint: ${hostname} is not an allowed destination`,
    );
  }
}

// The operator's own `BUGSNAG_ENDPOINT` env var is trusted configuration, not
// caller input. In HTTP mode every configure() runs inside a request context
// and falls back to that env var when no header is sent, so without this
// exemption an operator pointing the server at a local or cluster-internal
// on-premise instance (e.g. http://localhost:9000) would be blocked on every
// session. Compared by origin so redirects within that same server are also
// allowed. Mirrors isOperatorToken() for the auth token.
function isOperatorEndpoint(url: string | URL): boolean {
  const operatorEndpoint = process.env.BUGSNAG_ENDPOINT;
  if (!operatorEndpoint) return false;
  try {
    const origin = new URL(url).origin;
    // Non-http(s) URLs all report the opaque origin "null"; never match those.
    return origin !== "null" && origin === new URL(operatorEndpoint).origin;
  } catch {
    return false;
  }
}

const cacheKeys = {
  ORG: "bugsnag_org",
  PROJECTS: "bugsnag_projects",
  PROJECT_EVENT_FIELDS: "bugsnag_project_event_fields",
  PROJECT_TRACE_FIELDS: "bugsnag_project_trace_fields",
};

// Keep one Bugsnag cache for the process so reconnecting sessions from the
// same account can reuse account-level data. Session state is kept on each
// BugsnagClient instance instead of in this shared store.
//
// Isolation therefore comes entirely from the key, not from the store — see
// cacheKey(), which namespaces every entry by a hash of the caller's
// credential. That is the ONLY boundary between accounts here, so nothing
// caller-controlled (a project API key arrives in a request header and is not
// secret) may ever be used as the namespace on its own.
//
// Built lazily so it picks up test doubles for CacheService.
let sharedCacheInstance: CacheService | undefined;
function getSharedCache(): CacheService {
  if (!sharedCacheInstance) {
    sharedCacheInstance = new CacheService();
  }
  return sharedCacheInstance;
}

// Exclude certain event fields from the project event filters to improve agent usage
const EXCLUDED_EVENT_FIELDS = new Set([
  "search", // This is searches multiple fields and is more a convenience for humans, we're removing to avoid over-matching
]);

interface StabilityData {
  user_stability: number;
  session_stability: number;
  stability_target_type: string;
  target_stability: number;
  critical_stability: number;
  meets_target_stability: boolean;
  meets_critical_stability: boolean;
}

const ConfigurationSchema = z.object({
  auth_token: z.string().describe("BugSnag personal access token"),
  project_api_key: z.string().describe("BugSnag project API key").optional(),
  endpoint: z.string().url().describe("BugSnag endpoint URL").optional(),
});

export class BugsnagClient implements Client {
  private _projectApiKey?: string;
  private _isConfigured: boolean = false;
  private _currentUserApi: CurrentUserAPI | undefined;
  private _errorsApi: ErrorAPI | undefined;
  private _projectApi: ProjectAPI | undefined;
  private _appEndpoint: string | undefined;
  private _cacheAuthority: string | undefined;
  private _endpoint: string | undefined;
  private _authToken?: string;
  private _selectedProjects = new Map<string, Project>();

  get currentUserApi(): CurrentUserAPI {
    if (!this._currentUserApi) throw new Error("Client not configured");
    return this._currentUserApi;
  }

  get errorsApi(): ErrorAPI {
    if (!this._errorsApi) throw new Error("Client not configured");
    return this._errorsApi;
  }

  get projectApi(): ProjectAPI {
    if (!this._projectApi) throw new Error("Client not configured");
    return this._projectApi;
  }

  get appEndpoint(): string {
    if (!this._appEndpoint) throw new Error("Client not configured");
    return this._appEndpoint;
  }

  // Namespaces the shared cache by API authority and caller credential, hashed
  // so neither value is exposed in a cache key. Tokens are meaningful only
  // within their issuing authority, so both values are required for isolation.
  // Returns undefined when there is no credential at all — callers then bypass the
  // cache rather than sharing a single anonymous bucket.
  private cacheNamespace(): string | undefined {
    const authToken = this.getAuthToken();
    if (!authToken) {
      return undefined;
    }
    const cacheAuthority = this.getRequestApiAuthority();
    const namespace = createHmac("sha256", "bugsnag-cache-ns")
      .update(cacheAuthority)
      .update("\0")
      .update(authToken)
      .digest("hex")
      .slice(0, 32);
    return `tok:${namespace}`;
  }

  private cacheKey(key: string): string | undefined {
    const namespace = this.cacheNamespace();
    if (!namespace) {
      return undefined;
    }
    return `${namespace}:${key}`;
  }

  // Namespaced cache read. Returns undefined when there is no credential to
  // namespace by, so the caller falls through to the API.
  private cacheGet<T>(key: string): T | undefined {
    const namespacedKey = this.cacheKey(key);
    if (!namespacedKey) {
      return undefined;
    }
    return getSharedCache().get<T>(namespacedKey);
  }

  // Namespaced cache write. No-ops when there is no credential to namespace
  // by, so an unauthenticated caller can never populate a shared entry.
  private cacheSet<T>(key: string, value: T): void {
    const namespacedKey = this.cacheKey(key);
    if (!namespacedKey) {
      return;
    }
    getSharedCache().set(namespacedKey, value, BUGSNAG_CACHE_TTL_SECONDS);
  }

  name = "BugSnag";
  capabilityPrefix = "bugsnag";
  configPrefix = "Bugsnag";
  config = ConfigurationSchema;
  defaultToolsets = ["Projects"];
  analytics = { appName: "BugSnag", userId: ["sub"] };

  async configure(
    _server: SmartBearMcpServer,
    config: z.infer<typeof ConfigurationSchema>,
  ): Promise<void> {
    this._endpoint = config.endpoint;
    this._appEndpoint = this.getEndpoint(
      "app",
      config.project_api_key,
      config.endpoint,
    );
    this._cacheAuthority = this.getEndpoint(
      "api",
      config.project_api_key,
      config.endpoint,
    );
    this._projectApiKey = config.project_api_key;
    this._authToken = this.isOperatorToken(config.auth_token)
      ? config.auth_token
      : undefined;

    // Initialize APIs even if auth_token is missing, to allow request-level auth
    await this.initializeApis(config);
  }

  // A session identifier is not a credential, so a token a caller presented while
  // opening an HTTP session must not outlive that request. Only a process-level
  // token (stdio, or the operator's env var) may serve later requests.
  private isOperatorToken(token: string | undefined): token is string {
    if (!token) {
      return false;
    }
    if (!getRequestContext()) {
      return true;
    }
    return token === process.env.BUGSNAG_AUTH_TOKEN;
  }

  getProjectApiKey(): string | undefined {
    const contextHeader = getRequestHeader("Bugsnag-Project-Api-Key");
    const requestProjectApiKey = Array.isArray(contextHeader)
      ? contextHeader[0]
      : contextHeader;

    return requestProjectApiKey || this._projectApiKey;
  }

  private getRequestApiAuthority(): string {
    const authority = this.getEndpoint(
      "api",
      this.getProjectApiKey(),
      this._endpoint,
    );
    if (this._cacheAuthority && authority !== this._cacheAuthority) {
      throw new ToolError(
        `Bugsnag-Project-Api-Key cannot switch the API authority from ${this._cacheAuthority} to ${authority} within an active MCP session. Reconnect with the project key during session initialization.`,
      );
    }
    return authority;
  }

  getAuthToken(): string | null {
    const contextHeader = getRequestHeader("Bugsnag-Auth-Token");
    if (contextHeader) {
      let token = Array.isArray(contextHeader)
        ? contextHeader[0]
        : contextHeader;

      // Handle token prefix if present
      if (token.startsWith("token ")) {
        token = token.substring(6);
      }

      return `token ${token}`;
    }

    // Fall back to Authorization header (used by OAuth flow)
    const bearerToken = this.getBearerToken();
    if (bearerToken) {
      return bearerToken;
    }

    // Fall back to the process-level token (needs prefix for Authorization header)
    if (this._authToken) {
      return `token ${this._authToken}`;
    }
    return null;
  }

  getBearerToken(): string | null {
    const contextHeader = getRequestHeader("Authorization");

    if (contextHeader) {
      let token = Array.isArray(contextHeader)
        ? contextHeader[0]
        : contextHeader;

      // Handle Bearer prefix if present
      if (token.startsWith("Bearer ")) {
        token = token.substring(7);
      }

      return `Bearer ${token}`;
    }

    return null;
  }

  private async initializeApis(config: z.infer<typeof ConfigurationSchema>) {
    const apiConfig = new Configuration({
      apiKey: (_name: string) => {
        const authToken = this.getAuthToken();
        if (authToken) {
          return authToken;
        }

        throw new Error(
          "Authentication token not found in request headers or configuration",
        );
      },
      headers: {
        "User-Agent": getUserAgent(),
        "Content-Type": "application/json",
        "X-Bugsnag-API": "true",
        "X-Version": "2",
      },
      // Applied to every redirect hop in BaseAPI. Same trust model as the
      // initial endpoint check in getEndpoint(): only enforced while serving
      // an HTTP request, where the endpoint may be caller-controlled, and
      // never for hops within the operator's own BUGSNAG_ENDPOINT server.
      validateRequestUrl: (url: URL) => {
        if (getRequestContext() && !isOperatorEndpoint(url)) {
          assertSafeCustomEndpoint(url.toString());
        }
      },
      basePath: this.getEndpoint(
        "api",
        config.project_api_key,
        config.endpoint,
      ),
    });
    this._currentUserApi = new CurrentUserAPI(apiConfig);
    this._errorsApi = new ErrorAPI(apiConfig);
    this._projectApi = new ProjectAPI(apiConfig);
    this._isConfigured = true;
  }

  isConfigured(): boolean {
    return this._isConfigured;
  }

  // If the endpoint is not provided, it will use the default API endpoint based on the project API key.
  // if the project api key is not provided, the endpoint will be the default API endpoint.
  // if the endpoint is provided, it will be used as is for custom domains, or normalized for known domains.
  getEndpoint(subdomain: string, apiKey?: string, endpoint?: string): string {
    let subDomainEndpoint: string;
    if (!endpoint) {
      if (apiKey?.startsWith(HUB_PREFIX)) {
        subDomainEndpoint = `https://${subdomain}.${HUB_DOMAIN}`;
      } else {
        subDomainEndpoint = `https://${subdomain}.${DEFAULT_DOMAIN}`;
      }
    } else {
      // check if the endpoint matches either the HUB_DOMAIN or DEFAULT_DOMAIN
      const url = new URL(endpoint);
      if (
        url.hostname.endsWith(HUB_DOMAIN) ||
        url.hostname.endsWith(DEFAULT_DOMAIN)
      ) {
        // For known domains (Hub or Bugsnag), always use HTTPS and standard format
        if (url.hostname.endsWith(HUB_DOMAIN)) {
          subDomainEndpoint = `https://${subdomain}.${HUB_DOMAIN}`;
        } else {
          subDomainEndpoint = `https://${subdomain}.${DEFAULT_DOMAIN}`;
        }
      } else {
        // For custom domains, use the endpoint exactly as provided. Only
        // validate it against loopback/metadata/cluster-internal addresses
        // when there's an active request context — i.e. this call could be
        // serving an HTTP request, where `endpoint` may have come from a
        // per-request, caller-controlled header (the reported exploit's
        // vector). Outside a request context (stdio transport, or HTTP
        // configured once at startup from an operator's own env var) there
        // is no untrusted caller to defend against, and operators running
        // this locally or against an on-premise instance on a loopback/
        // internal address should not be blocked from doing so. The same
        // applies inside a request when the value is the operator's own
        // BUGSNAG_ENDPOINT (the HTTP transport's fallback when no header is
        // sent).
        if (getRequestContext() && !isOperatorEndpoint(endpoint)) {
          assertSafeCustomEndpoint(endpoint);
        }
        subDomainEndpoint = endpoint;
      }
    }
    return subDomainEndpoint;
  }

  async getDashboardUrl(project: Project): Promise<string> {
    return `${this.appEndpoint}/${(await this.getOrganization()).slug}/${project.slug}`;
  }

  async getErrorUrl(
    project: Project,
    errorId: string,
    queryString?: string | null,
  ): Promise<string> {
    const dashboardUrl = await this.getDashboardUrl(project);
    return `${dashboardUrl}/errors/${errorId}${queryString ? `?${queryString}` : ""}`;
  }

  async getOrganization(): Promise<Organization> {
    let org = this.cacheGet<Organization>(cacheKeys.ORG);
    if (!org) {
      const response = await this.currentUserApi.listUserOrganizations();
      const orgs = response.body;
      if (!orgs || orgs.length === 0) {
        throw new Error("No organizations found for the current user.");
      }
      org = orgs[0];
      this.cacheSet(cacheKeys.ORG, org);
    }
    return org;
  }

  // This method retrieves all projects for the organization stored in the cache.
  // If no projects are found in the cache, it fetches them from the API and
  // stores them in the cache for future use.
  // It throws an error if no organizations are found in the cache.
  async getProjects(): Promise<Project[]> {
    let projects = this.cacheGet<Project[]>(cacheKeys.PROJECTS);
    if (!projects) {
      const org = await this.getOrganization();
      const response = await this.currentUserApi.getOrganizationProjects(
        org.id,
      );
      projects = response.body;
      this.cacheSet(cacheKeys.PROJECTS, projects);
    }
    return projects;
  }

  async getProject(projectId: string): Promise<Project | null> {
    const projects = await this.getProjects();
    return projects.find((p) => p.id === projectId) || null;
  }

  async getCurrentProject(): Promise<Project | null> {
    const projectApiKey = this.getProjectApiKey();
    if (!projectApiKey) {
      const namespace = this.cacheNamespace();
      return namespace ? (this._selectedProjects.get(namespace) ?? null) : null;
    }

    const projects = await this.getProjects();
    return (
      projects.find((project) => project.api_key === projectApiKey) ?? null
    );
  }

  async getProjectEventFields(project: Project): Promise<EventField[]> {
    const projectFiltersCache =
      this.cacheGet<Record<string, EventField[]>>(
        cacheKeys.PROJECT_EVENT_FIELDS,
      ) || {};
    if (!projectFiltersCache[project.id]) {
      let filtersResponse = (
        await this.projectApi.listProjectEventFields(project.id)
      ).body;
      filtersResponse = filtersResponse.filter(
        (field) =>
          field.display_id && !EXCLUDED_EVENT_FIELDS.has(field.display_id),
      );
      projectFiltersCache[project.id] = filtersResponse;
      this.cacheSet(cacheKeys.PROJECT_EVENT_FIELDS, projectFiltersCache);
    }
    return projectFiltersCache[project.id];
  }

  async getProjectTraceFields(project: Project): Promise<TraceField[]> {
    const projectFiltersCache =
      this.cacheGet<Record<string, TraceField[]>>(
        cacheKeys.PROJECT_TRACE_FIELDS,
      ) || {};
    if (!projectFiltersCache[project.id]) {
      const filtersResponse = (
        await this.projectApi.listProjectTraceFields(project.id)
      ).body;
      projectFiltersCache[project.id] = filtersResponse;
      this.cacheSet(cacheKeys.PROJECT_TRACE_FIELDS, projectFiltersCache);
    }
    return projectFiltersCache[project.id];
  }

  async getEvent(eventId: string, projectId?: string): Promise<any> {
    const projectIds = projectId
      ? [projectId]
      : (await this.getProjects()).map((p) => p.id);
    const projectEvents = await Promise.all(
      projectIds.map((projectId: string) =>
        this.errorsApi.viewEventById(projectId, eventId).catch((_e) => null),
      ),
    );
    return projectEvents.find((event) => event && !!event.body)?.body || null;
  }

  public async validateEventFields(project: Project, fields?: FilterObject) {
    if (fields) {
      const eventFields = await this.getProjectEventFields(project);
      const validKeys = new Set(eventFields.map((f) => f.display_id));
      for (const key of Object.keys(fields)) {
        if (!validKeys.has(key)) {
          throw new ToolError(`Invalid filter key: ${key}`);
        }
      }
    }
  }

  public async getInputProject(projectId?: unknown | string): Promise<Project> {
    if (typeof projectId === "string") {
      const maybeProject = await this.getProject(projectId);
      if (!maybeProject) {
        throw new ToolError(`Project with ID ${projectId} not found.`);
      }
      // Without an effective project key, remember this selection for future calls.
      if (!this.getProjectApiKey()) {
        const namespace = this.cacheNamespace();
        if (namespace) {
          this._selectedProjects.set(namespace, maybeProject);
        }
      }
      return maybeProject;
    } else {
      const currentProject = await this.getCurrentProject();
      if (!currentProject) {
        throw new ToolError(
          "No current project found. Please provide a projectId or configure a project API key.",
        );
      }
      return currentProject;
    }
  }

  public addStabilityData<T extends Release | Build>(
    source: T,
    project: Project,
  ): T & StabilityData {
    const accumulativeDailyUsersSeen =
      source.accumulative_daily_users_seen || 0;
    const accumulativeDailyUsersWithUnhandled =
      source.accumulative_daily_users_with_unhandled || 0;

    const userStability =
      accumulativeDailyUsersSeen === 0 // avoid division by zero
        ? 0
        : (accumulativeDailyUsersSeen - accumulativeDailyUsersWithUnhandled) /
          accumulativeDailyUsersSeen;

    const totalSessionsCount = source.total_sessions_count || 0;
    const unhandledSessionsCount = source.unhandled_sessions_count || 0;

    const sessionStability =
      totalSessionsCount === 0 // avoid division by zero
        ? 0
        : (totalSessionsCount - unhandledSessionsCount) / totalSessionsCount;

    const stabilityMetric =
      project.stability_target_type === "user"
        ? userStability
        : sessionStability;

    const targetStability = project.target_stability?.value || 0;
    const criticalStability = project.critical_stability?.value || 0;

    const meetsTargetStability = stabilityMetric >= targetStability;
    const meetsCriticalStability = stabilityMetric >= criticalStability;

    return {
      ...source,
      user_stability: userStability,
      session_stability: sessionStability,
      stability_target_type: project.stability_target_type || "user",
      target_stability: targetStability,
      critical_stability: criticalStability,
      meets_target_stability: meetsTargetStability,
      meets_critical_stability: meetsCriticalStability,
    };
  }

  async registerTools(
    register: RegisterToolsFunction,
    getInput: GetInputFunction,
  ): Promise<void> {
    const tools = [
      new GetCurrentProject(this),
      new ListProjects(this),
      new ListProjectEventFilters(this),
      new GetError(this),
      new ListProjectErrors(this),
      new UpdateError(this, getInput),
      new GetEvent(this),
      new GetEventDetailsFromDashboardUrl(this),
      new ListErrorEvents(this),
      new ListReleases(this),
      new GetRelease(this),
      new GetBuild(this),
      new ListSpanGroups(this),
      new GetSpanGroup(this),
      new ListSpans(this),
      new GetTrace(this),
      new ListTraceFields(this),
      new GetNetworkEndpointGroupings(this),
      new SetNetworkEndpointGroupings(this),
      new ListProjectCollaborators(this),
    ];

    for (const tool of tools) {
      register(tool.specification, tool.handle);
    }
  }

  async registerResources(register: RegisterResourceFunction): Promise<void> {
    register(
      {
        title: "Event",
        path: "{id}",
        description: "Retrieve a specific event by its ID.",
      },
      async (uri, variables, _ctx) => {
        return {
          contents: [
            {
              uri: uri.href,
              text: JSON.stringify(await this.getEvent(variables.id as string)),
            },
          ],
        };
      },
    );
  }
}
