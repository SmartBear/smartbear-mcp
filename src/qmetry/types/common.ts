import { z } from "zod";
import { QMETRY_DEFAULTS } from "../config/constants";

/**
 * QMetry API Request Configuration
 *
 * IMPORTANT ARCHITECTURE NOTE:
 * - baseUrl is resolved from client configuration (env var / HTTP header), NOT from tool parameters
 * - projectKey is a TOOL-LEVEL parameter that gets extracted before API calls
 * - They are sent as HTTP headers for authentication/routing, NOT in request bodies
 * - API payload types (like FetchTestCasesPayload) should exclude these parameters
 * - This separation prevents "Body is unusable" errors and follows proper API design
 */
export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  token: string;
  project?: string; // Sent as HTTP header, not in body
  baseUrl: string; // Used for URL construction, not in body
  body?: any; // Only contains business logic parameters
  extraHeaders?: Record<string, string>; // Additional HTTP headers for specific endpoints
}
export interface PaginationPayload {
  start?: number;
  page?: number;
  limit?: number;
}

export interface FilterPayload {
  filter?: string;
}
export interface FolderPayload {
  scope?: string;
  showRootOnly?: boolean;
  getSubEntities?: boolean;
  hideEmptyFolders?: boolean;
  folderSortColumn?: string;
  folderSortOrder?: "ASC" | "DESC";
  restoreDefaultColumns?: boolean;
  folderID?: number | null;
}

export const DEFAULT_PAGINATION: Required<PaginationPayload> = {
  start: 0,
  page: 1,
  limit: 10,
};

export const DEFAULT_FILTER: Required<FilterPayload> = {
  filter: "[]",
};

export const DEFAULT_FOLDER_OPTIONS: Required<
  Omit<FolderPayload, "folderID">
> & { folderID: null } = {
  scope: "project",
  showRootOnly: false,
  getSubEntities: true,
  hideEmptyFolders: false,
  folderSortColumn: "name",
  folderSortOrder: "ASC",
  restoreDefaultColumns: false,
  folderID: null,
};

/**
 * Entity types supported for automation result import
 */
export const EntityTypeEnum = z.enum([
  "TESTNG",
  "CUCUMBER",
  "JUNIT",
  "HPUFT",
  "QAF",
  "ROBOT",
]);

/**
 * Automation hierarchy options for TestNG and JUnit
 */
export const AutomationHierarchyEnum = z.enum(["1", "2", "3"]);

/**
 * Skip warning options
 */
export const SkipWarningEnum = z.enum(["0", "1"]);

const PROJECT_KEY_DESCRIPTION =
  "Key of the QMetry project to use. When omitted, QMetry uses the project currently selected " +
  "in the QMetry UI for the API key's user.";

/**
 * Shown on every project-scoped tool. The server rejects a missing, blank or
 * 'default' key for these tools, so the AI must always choose the project.
 */
export const PROJECT_KEY_REQUIRED_DESCRIPTION =
  "REQUIRED. Key of the QMetry project this call acts on (e.g. 'MAC'). Never omit it and never pass 'default'. " +
  "How to get it: (1) user gave a project key: pass it as is. " +
  '(2) user gave a project name: call \'Fetch QMetry list Projects\' with filter [{"value":"<name>","type":"string","field":"name"}] and use its projectKey; if several or none match, show the candidates and ask. ' +
  "(3) user gave a numeric project ID: call 'Fetch QMetry list Projects' without a filter, page through it and use the projectKey of the row whose projectID matches. " +
  "(4) user named no project: ask which one and offer the list from 'Fetch QMetry list Projects'; use 'Fetch QMetry Project Info' (no projectKey) only if the user asks for the project selected in QMetry. " +
  "Switching projects: new work uses the project from the user's latest instruction; work on an item from an earlier result uses the project shown in that result's 'project' block, even if the user switched since; if unclear, ask. " +
  "Tell the user which project you used.";

const PROJECT_KEY_NOT_NEEDED_DESCRIPTION =
  "Not needed for this tool; leave it out.";

// Reusable Zod schema components
export const CommonFields = {
  projectKey: z
    .string()
    .describe(PROJECT_KEY_DESCRIPTION)
    .default(QMETRY_DEFAULTS.PROJECT_KEY),
  projectKeyOptional: z
    .string()
    .optional()
    .describe(PROJECT_KEY_DESCRIPTION)
    .default(QMETRY_DEFAULTS.PROJECT_KEY),
  projectKeyRequired: z
    .string()
    .trim()
    .min(1)
    .describe(PROJECT_KEY_REQUIRED_DESCRIPTION),
  start: z
    .number()
    .optional()
    .describe("Start index for pagination - defaults to 0")
    .default(0),
  page: z
    .number()
    .optional()
    .describe("Page number to return (starts from 1)")
    .default(1),
  limit: z
    .number()
    .optional()
    .describe("Number of records (default 10).")
    .default(10),
  tcID: z.coerce
    .number()
    .describe(
      "Test Case numeric ID. CRITICAL: the parameter name is 'tcID' — do NOT use 'testCaseId', 'testCaseID', 'tcId', or other variants. " +
        "Accepts a string or number. " +
        "This is the internal numeric identifier, not the entity key like 'MAC-TC-1684'. " +
        "You can get this ID from test case search results or by using filters.",
    ),
  id: z.coerce
    .number()
    .describe(
      "Test Case numeric ID (required for fetching steps or version details). " +
        "Accepts a string or number. " +
        "This is the internal numeric identifier, not the entity key like 'MAC-TC-1684'. " +
        "You can get this ID from test case search results.",
    ),
  version: z
    .number()
    .describe(
      "Test Case version number. " +
        "This is the internal numeric identifier for the version.",
    ),
  tcVersionID: z
    .number()
    .describe(
      "Test Case version number. " +
        "This is the internal numeric identifier for the version.",
    ),
  versionOptional: z
    .number()
    .optional()
    .describe(
      "Test Case version number (optional, defaults to 1). " +
        "This is the internal numeric identifier for the version.",
    ),
  rqID: z
    .number()
    .describe(
      "Requirement numeric ID (required for fetching specific requirement details). " +
        "This is the internal numeric identifier, not the entity key like 'MAC-RQ-730'. " +
        "You can get this ID from requirement search results or by using filters.",
    ),
  rqVersion: z
    .number()
    .describe(
      "Visible version number of the requirement, e.g. 2 (required). Not the version ID. " +
        "For the latest version use associatedVersion from 'Fetch Requirements'; 1 is the first version.",
    ),
  rqFolderPath: z
    .string()
    .optional()
    .describe(
      "Folder path for requirements - SYSTEM AUTOMATICALLY SETS TO ROOT. " +
        'Leave empty unless you want specific folder. System will automatically use empty string "" (root directory). ' +
        'Only specify if user wants specific folder like "Automation/Regression".',
    )
    .default(""),
  tsFolderPath: z
    .string()
    .optional()
    .describe(
      "Folder path for test suites - SYSTEM AUTOMATICALLY SETS TO ROOT. " +
        'Leave empty unless you want specific folder. System will automatically use empty string "" (root directory). ' +
        'Only specify if user wants specific folder like "Automation/Regression".',
    )
    .default(""),
  tsFolderID: z.coerce
    .number()
    .describe(
      "Test Suite folder ID. CRITICAL: the parameter name is 'tsFolderID' — do NOT use 'testSuiteFolderId', 'folderId', 'folderID', or other variants. " +
        "Accepts a string or number. " +
        "Get from project info response → projectInfo.rootFolders.TS.id. " +
        "Use 'Fetch QMetry Project Info' first if not provided by user.",
    ),
  tsID: z.coerce
    .number()
    .describe(
      "Test Suite numeric ID. CRITICAL: the parameter name is 'tsID' — do NOT use 'testSuiteId', 'testSuiteID', 'suiteId', or other variants. " +
        "Accepts a string or number. " +
        "To get it: call 'Fetch Test Suites' (filter.entityKey for a key like MAC-TS-12) and use data[].tsID.",
    ),
  gridName: z
    .string()
    .optional()
    .describe("Grid Name to be displayed (default 'TESTEXECUTIONLIST')"),
  tsrunID: z.coerce
    .string()
    .describe(
      "Test Suite Run ID. CRITICAL: the parameter name is 'tsrunID' — do NOT use 'testSuiteRunId', 'tsRunID', 'testSuiteRunID', or any other variant. " +
        "Accepts a string or number (e.g. 731600 or '731600' — both are valid). " +
        "To get this value: Call 'Fetch Executions by Test Suite' → use data[<index>].tsRunID from the response.",
    ),
  showTcWithDefects: z
    .boolean()
    .optional()
    .describe("Show test case runs with linked defects")
    .default(false),
  entityId: z.coerce
    .number({
      error:
        "entityId is required: pass the numeric Test Case Run ID (tcRunID).",
    })
    .describe(
      "Test Case Run ID (tcRunID). CRITICAL: the parameter name is 'entityId' — do NOT use 'tcRunId', 'testCaseRunId', 'runId', or other variants. " +
        "Accepts a string or number. " +
        "To get it: use data[<index>].tcRunID from 'Fetch Test Case Runs by Test Suite Run' or 'Fetch Test Case Executions'.",
    ),
  getLinked: z
    .boolean()
    .optional()
    .describe(
      "True to get only those issues that are linked with this Test case Run, " +
        "False to get those issues which are not linked with this Test case Run. " +
        "Default value true (get linked issues).",
    )
    .default(true),
  scope: z
    .string()
    .optional()
    .describe(
      "Scope of the operation - defines the context for data retrieval. " +
        "Common values: 'project' (default), 'folder', 'release', 'cycle'. " +
        "Applies to any entity type being fetched or operated upon.",
    )
    .default("project"),
  filter: z
    .string()
    .optional()
    .describe("Filter criteria as JSON string (default '[]')")
    .default("[]"),
  udfFilter: z
    .string()
    .optional()
    .describe("User-defined field filter as JSON string (default '[]')")
    .default("[]"),
  tcrUdfFilter: z
    .string()
    .optional()
    .describe(
      "Test Case Run (TCR) UDF filter as JSON string (default '[]'). " +
        "Used to filter test case runs by Test Run UDF field values. " +
        'Format: \'[{"type":"list","value":[<listItemId1>,<listItemId2>],"field":"<udfFieldKey>"}]\'. ' +
        'Example: \'[{"type":"list","value":[5108701,5108697],"field":"8260LUP"}]\' filters runs where the UDF field \'8260LUP\' has those list item IDs.',
    )
    .default("[]"),
  getColumns: z
    .boolean()
    .optional()
    .describe("Whether to get column information in response.")
    .default(true),
  showArchive: z
    .boolean()
    .optional()
    .describe(
      "Whether to include archived records in the results. " +
        "When true, returns both active and archived items. " +
        "When false, returns only active (non-archived) items. " +
        "Applies to any entity type being fetched (test cases, requirements, releases, cycles, builds, platforms, etc.).",
    ),
} as const;

export const ProjectListArgsSchema = z.object({
  projectKey: CommonFields.projectKeyOptional.describe(
    PROJECT_KEY_NOT_NEEDED_DESCRIPTION,
  ),

  params: z.object({
    showArchive: z
      .boolean()
      .optional()
      .describe(
        "Whether to include archived records in the results. " +
          "When true, returns both active and archived items. " +
          "When false, returns only active (non-archived) items. ",
      )
      .default(false),
  }),
  start: CommonFields.start,
  page: CommonFields.page,
  limit: CommonFields.limit,
  filter: CommonFields.filter,
});

export const ProjectArgsSchema = z.object({
  projectKey: CommonFields.projectKeyOptional.describe(
    "Optional. Leave it out ONLY when the user asks for the project currently selected in the QMetry UI; " +
      "QMetry then returns that project (projectInfo.currentProjectId, projectInfo.currentProjectName). " +
      "Pass a key to read that project's configuration.",
  ),
});

export const ExecutionStatusesArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,
});

export const CustomListsArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,
});

export const ApiQuotaStatusArgsSchema = z.object({
  projectKey: CommonFields.projectKeyOptional.describe(
    PROJECT_KEY_NOT_NEEDED_DESCRIPTION,
  ),
});

const SortDirectionSchema = z.enum(["ASC", "DESC"]);

/** `next` of the cursor-paged `/rest/api/1/<entity>/search` endpoints. */
const SearchCursorSchema = z
  .string()
  .optional()
  .describe(
    "Cursor for the following page: pagination.next of the previous response, unchanged. " +
      "It keeps that call's filter, sort and fields, so pass only projectKey, next and limit with it.",
  );

/** One day, as the search endpoints take it in a filter. */
const SearchDaySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use yyyy-MM-dd");

/** A date filter: one day, or an inclusive range open at either end. */
const SearchDateSchema = z
  .union([
    SearchDaySchema,
    z.strictObject({
      from: SearchDaySchema.optional(),
      to: SearchDaySchema.optional(),
    }),
  ])
  .optional();

// Not coerced: null or "" would become 0 and match rows with a zero count.
const SearchCountSchema = z.number().int().min(0).optional();

const SearchIdSchema = z.coerce.number().int().positive();
const SearchIdListSchema = z.array(SearchIdSchema).min(1).max(500);

/** Fields `release/search` can return for each release. */
export const RELEASE_FIELDS = [
  "releaseId",
  "name",
  "description",
  "cycleCount",
  "isArchived",
  "createdDate",
  "startDate",
  "completionDate",
  "archivedDate",
  "associatedProject",
  "isDefault",
  "startDateUtc",
  "completionDateUtc",
  "isNonDeletable",
] as const;

export const ReleaseArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  limit: z
    .number()
    .int()
    .min(1)
    .max(500)
    .optional()
    .describe("Releases per page, 1 to 500 (default 10).")
    .default(10),
  next: SearchCursorSchema,
  // Strict: a dropped unknown key would return every release as if it matched.
  filter: z
    .strictObject({
      releaseId: SearchIdListSchema.optional().describe(
        "Any of these release IDs, always a list, even for one ID: [512]",
      ),
      name: z
        .string()
        .optional()
        .describe("Name contains this text, ignoring case"),
      description: z
        .string()
        .optional()
        .describe("Description contains this text, ignoring case"),
      cycleCount: SearchCountSchema.describe("Exact number of cycles"),
      isArchived: z
        .boolean()
        .optional()
        .describe(
          "true = archived only, false = active only. Omitted = active only.",
        ),
      isDefault: z
        .boolean()
        .optional()
        .describe("true = the default release only, false = all others"),
      createdDate: SearchDateSchema.describe(
        "Creation date: one day as 'yyyy-MM-dd', or an inclusive range { from, to } with either or both ends",
      ),
      startDate: SearchDateSchema.describe(
        "Start date, in the same forms as createdDate. " +
          "When startDate and completionDate are both single days, they form a range: starts on or after, completes on or before.",
      ),
      completionDate: SearchDateSchema.describe(
        "Completion (target) date, in the same forms as createdDate",
      ),
    })
    .optional()
    .describe("Only releases matching every given field are returned."),
  sort: z
    .strictObject({
      releaseId: SortDirectionSchema.optional(),
      name: SortDirectionSchema.optional(),
    })
    .refine(
      (sort) => (sort.releaseId === undefined) !== (sort.name === undefined),
      { message: "Sort by exactly one field: 'releaseId' or 'name'." },
    )
    .optional()
    .describe(
      'Sort by ONE field, e.g. {"name":"ASC"}. Omitted = newest first.',
    ),
  fields: z
    .array(z.enum(RELEASE_FIELDS))
    .optional()
    .describe(
      "Fields to return for each release (default releaseId and name). " +
        "Only the listed fields come back, so include releaseId and name when you need them.",
    ),
});

/** Fields `cycle/search` can return for each cycle. */
export const CYCLE_FIELDS = [
  "releaseId",
  "cycleId",
  "name",
  "description",
  "isArchived",
  "createdDate",
  "startDate",
  "completionDate",
  "archivedDate",
  "associatedProject",
  "associatedRelease",
  "nonTestingDays",
  "totalTestingDays",
  "isDefault",
  "startDateUtc",
  "completionDateUtc",
] as const;

export const CycleArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  // The list comes first: coercion would turn a list of one into a number.
  releaseId: z
    .union([SearchIdListSchema, SearchIdSchema])
    .optional()
    .describe(
      "ID of the release whose cycles to return, or a list of 1 to 500 release IDs. Use this or releaseName, not both. " +
        "Omit both to search the cycles of every release in the project.",
    ),
  releaseName: z
    .string()
    .regex(/\S/, "'releaseName' must not be blank")
    .optional()
    .describe(
      "Name of the release whose cycles to return, when its ID is not known (case is ignored). " +
        "A release with exactly this name is used alone; otherwise every release whose name contains the text is searched.",
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(500)
    .optional()
    .describe("Cycles per page, 1 to 500 (default 10).")
    .default(10),
  next: SearchCursorSchema,
  // Strict: a dropped unknown key would return every cycle as if it matched.
  filter: z
    .strictObject({
      cycleId: SearchIdListSchema.optional().describe(
        "Any of these cycle IDs, always a list, even for one ID: [901]",
      ),
      name: z
        .string()
        .optional()
        .describe("Cycle name contains this text, ignoring case"),
      description: z
        .string()
        .optional()
        .describe("Description contains this text, ignoring case"),
      isArchived: z
        .boolean()
        .optional()
        .describe(
          "true = archived only, false = active only. Omitted = active only. " +
            "Every cycle of an archived release is archived.",
        ),
      isDefault: z
        .boolean()
        .optional()
        .describe("true = default cycles only, false = all others"),
      createdDate: SearchDateSchema.describe(
        "Creation date: one day as 'yyyy-MM-dd', or an inclusive range { from, to } with either or both ends",
      ),
      startDate: SearchDateSchema.describe(
        "Start date, in the same forms as createdDate. " +
          "When startDate and completionDate are both single days, they form a range: starts on or after, completes on or before.",
      ),
      completionDate: SearchDateSchema.describe(
        "Completion (target) date, in the same forms as createdDate",
      ),
    })
    .optional()
    .describe("Only cycles matching every given field are returned."),
  sort: z
    .strictObject({
      cycleId: SortDirectionSchema.optional(),
      name: SortDirectionSchema.optional(),
    })
    .refine(
      (sort) => (sort.cycleId === undefined) !== (sort.name === undefined),
      { message: "Sort by exactly one field: 'cycleId' or 'name'." },
    )
    .optional()
    .describe(
      'Sort by ONE field, e.g. {"name":"ASC"}. Omitted = newest release first, then newest cycle.',
    ),
  fields: z
    .array(z.enum(CYCLE_FIELDS))
    .optional()
    .describe(
      "Fields to return for each cycle (default cycleId, name, releaseId and associatedRelease, the release's name). " +
        "Only the listed fields come back, so include cycleId and releaseId when you need them.",
    ),
});

/** Fields `build/search` can return for each build. */
export const BUILD_FIELDS = [
  "buildId",
  "name",
  "createdDate",
  "isArchived",
  "cycleCount",
  "releaseCount",
  "associatedReleaseNames",
  "defaultCycleNames",
  "defaultReleaseNames",
  "defaultReleaseCycles",
] as const;

export const BuildArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  limit: z
    .number()
    .int()
    .min(1)
    .max(500)
    .optional()
    .describe("Builds per page, 1 to 500 (default 10).")
    .default(10),
  next: SearchCursorSchema,
  // Strict: a dropped unknown key would return every build as if it matched.
  filter: z
    .strictObject({
      name: z
        .string()
        .optional()
        .describe("Name contains this text, ignoring case"),
      isArchived: z
        .boolean()
        .optional()
        .describe(
          "true = archived only, false = active only. Omitted = active only.",
        ),
      cycleCount: SearchCountSchema.describe(
        "Exact number of cycles the build is mapped to",
      ),
      releaseCount: SearchCountSchema.describe(
        "Exact number of distinct releases of its cycles",
      ),
      associatedReleaseNames: z
        .string()
        .optional()
        .describe("Release name of one of its cycles contains this text"),
      defaultCycleNames: z
        .string()
        .optional()
        .describe(
          "Name of a cycle it is the default build of contains this text",
        ),
      defaultReleaseNames: z
        .string()
        .optional()
        .describe(
          "Name of a release whose default cycle uses it contains this text",
        ),
      defaultReleaseCycles: z
        .string()
        .optional()
        .describe(
          "Default 'release : cycle' pair contains this text (e.g. 'Release 1.0 : Sprint 1')",
        ),
    })
    .optional()
    .describe(
      "Only builds matching every given field are returned. Fields other than name and isArchived may be slower.",
    ),
  sort: z
    .strictObject({ name: SortDirectionSchema })
    .optional()
    .describe(
      'Sort by name, the only sortable field: {"name":"ASC"} or {"name":"DESC"}. Omitted = newest first.',
    ),
  fields: z
    .array(z.enum(BUILD_FIELDS))
    .optional()
    .describe(
      "Fields to return for each build (default buildId and name). " +
        "Only the listed fields come back, so include buildId and name when you need them.",
    ),
});

/** Fields `platform/search` can return for each platform. */
export const PLATFORM_FIELDS = [
  "platformId",
  "name",
  "createdDate",
  "isArchived",
  "createdBy",
  "platformAttributes",
] as const;

export const PlatformArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  limit: z
    .number()
    .int()
    .min(1)
    .max(500)
    .optional()
    .describe("Platforms per page, 1 to 500 (default 10).")
    .default(10),
  next: SearchCursorSchema,
  // Strict: a dropped unknown key would return every platform as if it matched.
  filter: z
    .strictObject({
      platformId: z.coerce
        .number()
        .int()
        .positive()
        .optional()
        .describe("Exact platform ID"),
      name: z
        .string()
        .optional()
        .describe("Name contains this text, ignoring case"),
      createdBy: z
        .string()
        .optional()
        .describe("Alias of the creating user contains this text"),
      platformAttributes: z
        .string()
        .optional()
        .describe(
          "Attribute text contains this, matched on 'label : value' (e.g. 'OS : Windows'). May be slower.",
        ),
      isArchived: z
        .boolean()
        .optional()
        .describe(
          "true = archived only, false = active only. Omitted = active only.",
        ),
      createdDate: SearchDateSchema.describe(
        "Creation date: one day as 'yyyy-MM-dd', or an inclusive range { from, to } with either or both ends",
      ),
    })
    .optional()
    .describe("Only platforms matching every given field are returned."),
  sort: z
    .strictObject({
      platformId: SortDirectionSchema.optional(),
      name: SortDirectionSchema.optional(),
    })
    .refine(
      (sort) => (sort.platformId === undefined) !== (sort.name === undefined),
      { message: "Sort by exactly one field: 'platformId' or 'name'." },
    )
    .optional()
    .describe(
      'Sort by ONE field, e.g. {"name":"ASC"} (default {"platformId":"DESC"}, newest first).',
    ),
  fields: z
    .array(z.enum(PLATFORM_FIELDS))
    .optional()
    .describe(
      "Fields to return for each platform (default platformId and name). " +
        "Only the listed fields come back, so include platformId and name when you need them.",
    ),
});

export const CreateReleaseArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  release: z.object({
    name: z.string().describe("Release name (required)"),
    description: z.string().optional().describe("Release description"),
    startDate: z
      .string()
      .optional()
      .describe(
        "Release start date as ISO 'YYYY-MM-DD' (e.g. '2026-03-31'); the server converts it to the API key user's date format",
      ),
    targetDate: z
      .string()
      .optional()
      .describe(
        "Release target/end date as ISO 'YYYY-MM-DD' (e.g. '2026-03-31'); the server converts it to the API key user's date format",
      ),
  }),
  cycle: z
    .object({
      name: z.string().describe("Cycle name (required if cycle is provided)"),
      isLocked: z
        .boolean()
        .optional()
        .describe("Whether the cycle is locked (default: false)"),
      isArchived: z
        .boolean()
        .optional()
        .describe("Whether the cycle is archived (default: false)"),
    })
    .optional()
    .describe("Optional cycle to create within the release"),
});

export const CreateCycleArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  cycle: z.object({
    name: z.string().describe("Cycle name (required)"),
    startDate: z
      .string()
      .optional()
      .describe(
        "Cycle start date as ISO 'YYYY-MM-DD' (e.g. '2026-03-31'); the server converts it to the API key user's date format",
      ),
    targetDate: z
      .string()
      .optional()
      .describe(
        "Cycle target/end date as ISO 'YYYY-MM-DD' (e.g. '2026-03-31'); the server converts it to the API key user's date format",
      ),
    releaseID: z
      .number()
      .describe("Release ID (required) - the release this cycle belongs to"),
  }),
});

/** Matches any string with at least one non-whitespace character. */
const NON_BLANK = /\S/;

export const UpdateCycleArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  cycle: z
    .object({
      buildID: z.coerce
        .number()
        .describe(
          "Cycle ID (required) identifying the cycle to update - QMetry calls cycles 'builds', so the key is 'buildID'. " +
            "Get it from 'Fetch Cycles': the cycleId of the row whose name and release match.",
        ),
      releaseID: z.coerce
        .number()
        .describe(
          "Release ID (required) of the release the cycle belongs to. " +
            "It is the releaseId of the same 'Fetch Cycles' row.",
        ),
      name: z
        .string()
        .regex(NON_BLANK, "'name' must not be empty")
        .optional()
        .describe("New cycle name (must not be blank)"),
      startDate: z
        .string()
        .optional()
        .describe(
          "Cycle start date as ISO 'YYYY-MM-DD' (e.g. '2026-03-31'); the server converts it to the API key user's date format",
        ),
      targetDate: z
        .string()
        .optional()
        .describe(
          "Cycle target/end date as ISO 'YYYY-MM-DD' (e.g. '2026-03-31'); the server converts it to the API key user's date format",
        ),
    })
    .refine(
      (c) =>
        c.name !== undefined ||
        c.startDate !== undefined ||
        c.targetDate !== undefined,
      {
        message:
          "At least one of 'name', 'startDate' or 'targetDate' must be provided.",
      },
    ),
});

export const UpdateReleaseArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  release: z
    .object({
      releaseID: z.coerce
        .number()
        .describe(
          "Release ID (required) identifying the release to update. " +
            "Get it from 'Fetch Releases' by matching the release name.",
        ),
      name: z
        .string()
        .regex(NON_BLANK, "'name' must not be empty")
        .optional()
        .describe(
          "New release name (must not be blank). Must be unique within the project - QMetry rejects duplicates with AD.RELEASE_DUPLICATE.",
        ),
      description: z
        .string()
        .optional()
        .describe(
          "New release description (HTML allowed, e.g. '<p>Sprint 53</p>')",
        ),
      startDate: z
        .string()
        .optional()
        .describe(
          "Release start date as ISO 'YYYY-MM-DD' (e.g. '2026-03-31'); the server converts it to the API key user's date format",
        ),
      targetDate: z
        .string()
        .optional()
        .describe(
          "Release target/end date as ISO 'YYYY-MM-DD' (e.g. '2026-03-31'); the server converts it to the API key user's date format",
        ),
    })
    .refine(
      (r) =>
        r.name !== undefined ||
        r.description !== undefined ||
        r.startDate !== undefined ||
        r.targetDate !== undefined,
      {
        message:
          "At least one of 'name', 'description', 'startDate' or 'targetDate' must be provided.",
      },
    ),
});

const StepUdfValueSchema = z.union([
  z.string(),
  z.number(),
  z.array(z.number()),
  z.object({ parent: z.number(), child: z.number().optional() }),
  z.object({ ADD: z.array(z.unknown()), REMOVE: z.array(z.unknown()) }),
  // Step cascade _value array: [{ FieldID, FieldValue: [{id, value, child: {id, value}}], type }]
  z.array(z.record(z.string(), z.unknown())),
  // Step cascade _selectedList: { id: udfmID, name: fieldName, type: 'CASCADINGLIST' }
  z.record(z.string(), z.unknown()),
]);

export const CreateTestCaseStepSchema = z.object({
  orderId: z.number(),
  description: z.string(),
  inputData: z.string().optional(),
  expectedOutcome: z.string().optional(),
  UDF: z
    .record(z.string(), StepUdfValueSchema)
    .optional()
    .describe(
      "Step-level UDF values. Keys = UDF field names. Values depend on field type: " +
        "STRING/LARGETEXT: string, NUMBER: number, DATETIMEPICKER: ISO date 'YYYY-MM-DD' (the server converts it to the project's date format), " +
        "LOOKUPLIST: numeric ID, MULTILOOKUPLIST: array of IDs. " +
        "CASCADINGLIST requires THREE sibling keys in this UDF object — e.g. for field 'proj': " +
        "proj: {parent: parentId, child: childId}, " +
        "proj_value: [{FieldID:'proj', FieldValue:[{id:parentId, value:'parentLabel', child:{id:childId, value:'childLabel'}}], type:'CASCADINGLIST'}], " +
        "proj_selectedList: {id: udfmID, name:'proj', type:'CASCADINGLIST'}. " +
        "Get parentLabel/childLabel from Fetch Cascade Child Values. Get udfmID from Fetch UDF Layout stepFields[].projectUserFieldID.",
    ),
  tcStepID: z.number().optional(), // Required for updating existing steps, omit for new steps
});

export const UpdateTestCaseRemoveStepSchema = z.object({
  tcID: z.number(),
  projectID: z.number(),
  tcStepID: z.number(),
  tcVersionID: z.number(),
  tcVersion: z.number(),
  tcsAttCount: z.number(),
  orderId: z.number(),
  description: z.string(),
  inputData: z.string().optional(),
  expectedOutcome: z.string().optional(),
  UDF: z.record(z.string(), StepUdfValueSchema).optional(),
  tcsIsShared: z.boolean(),
  tcsIsParameterized: z.boolean(),
});

const UdfWrapperFieldSchema = z.object({
  fieldID: z
    .number()
    .int()
    .positive()
    .describe(
      "Numeric field ID (projectUserFieldID) from 'Fetch UDF Layout' with pageName='DETAIL'. Required for update UDF wrapper.",
    ),
  value: z
    .union([
      z.string(),
      z.number(),
      z.array(z.number().int()),
      z.object({
        parent: z.number().int(),
        child: z.number().int().optional(),
      }),
      z.null(),
    ])
    .describe(
      "UDF value. Type depends on fieldTypeName: STRING/LARGETEXT: string, NUMBER: number, " +
        "DATETIMEPICKER: 'MM-DD-YYYY' or 'DD-MM-YYYY', LOOKUPLIST: numeric ID, " +
        "MULTILOOKUPLIST: array of IDs, CASCADINGLIST: { parent, child }.",
    ),
});

const UdfFieldsSchema = z
  .record(
    z.string(),
    z.union([
      z.string(),
      z.number(),
      z.array(z.number()),
      z.object({ parent: z.number(), child: z.number().optional() }),
      z.null(),
    ]),
  )
  .optional()
  .describe(
    "Flat UDF field values. Keys = UDF field names from 'Fetch UDF Layout'. " +
      "Values depend on fieldTypeName: STRING/LARGETEXT: string, NUMBER: number, " +
      "DATETIMEPICKER: ISO date 'YYYY-MM-DD' (e.g. '2026-08-14'; the server converts it to the project's date format), LOOKUPLIST: numeric ID, " +
      "MULTILOOKUPLIST: array of IDs [101, 102], CASCADINGLIST: { parent: 101, child: 102 }. " +
      "Call 'Fetch UDF Layout' with entityType + pageName='ADD' to discover available fields and list option IDs.",
  );

export const CreateTestCaseArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,
  tcFolderID: z
    .string()
    .optional()
    .describe(
      "Test Case folder ID - SYSTEM AUTOMATICALLY RESOLVES THIS. " +
        "Leave empty unless you have a specific folder ID. " +
        "System will fetch project info using the projectKey and extract projectInfo.rootFolders.TC.id automatically. " +
        "Manual folder ID only needed if you want to target a specific sub-folder.",
    ),
  skipSteps: z
    .boolean()
    .optional()
    .describe(
      "Set to true ONLY when the user explicitly says they do NOT want steps created " +
        "(e.g. 'create test case without steps', 'no steps', 'skip steps'). " +
        "When true, the 'steps' field must be omitted entirely. " +
        "When false or absent (the default), steps MUST always be included — " +
        "auto-generate them from context if the user did not provide them.",
    ),
  steps: z
    .array(CreateTestCaseStepSchema)
    .min(1)
    .optional()
    .describe(
      "STEPS RULE — include this field unless the user explicitly says NOT to create steps.\n" +
        "\n" +
        "NEVER send steps: [] (empty array) — always send at least 1 valid step object.\n" +
        "Omit this field entirely (and set skipSteps: true) ONLY when the user explicitly asks to skip steps.\n" +
        "\n" +
        "HOW TO POPULATE:\n" +
        "  - If user explicitly provides steps: parse each step into { orderId, description, inputData?, expectedOutcome? }.\n" +
        "  - If user does NOT provide steps (and did not say to skip them): auto-generate meaningful steps based on the test case name, description, and context.\n" +
        "    Use your knowledge to infer 2-5 logical, realistic steps for the feature or flow being tested.\n" +
        "    Example: name='Login Test Case' → [{orderId:1, description:'Navigate to login page'}, {orderId:2, description:'Enter credentials'}, {orderId:3, description:'Submit and verify success'}]\n" +
        "  - If user explicitly said NOT to create steps: omit this field and set skipSteps: true.\n" +
        "\n" +
        "STEP DEFAULT VALUES: the server fills configured step UDF defaults (stepDefaultValues) into every step's UDF for fields you didn't set.\n" +
        "\n" +
        "Step object fields:\n" +
        "  orderId (required): sequential integer starting at 1\n" +
        "  description (required): step action text\n" +
        "  inputData (optional): test data for this step\n" +
        "  expectedOutcome (optional): what should happen after this step\n" +
        "  UDF (optional): step-level custom fields (defaults are filled by the server)\n" +
        "  tcStepID (omit on create — only used when updating existing steps)",
    ),
  name: z.string().describe("Test case name (summary)"),
  priority: z.coerce
    .number()
    .optional()
    .describe("Priority ID: priority[].id from 'Fetch Custom Lists'"),
  component: z
    .array(z.number())
    .optional()
    .describe(
      "Component (label) IDs: component[].id from 'Fetch Custom Lists'",
    ),
  testcaseOwner: z.coerce
    .number()
    .optional()
    .describe(
      "Owner user ID: customListObjs.owner[].id from 'Fetch QMetry Project Info' (match the user by name)",
    ),
  testCaseState: z.coerce
    .number()
    .optional()
    .describe(
      "State (status) ID: testCaseState[].id from 'Fetch Custom Lists'. " +
        "If omitted, the server sets the first non-archived state.",
    ),
  testCaseType: z.coerce
    .number()
    .optional()
    .describe("Test case type ID: testCaseType[].id from 'Fetch Custom Lists'"),
  estimatedTime: z
    .number()
    .optional()
    .describe(
      "Estimated execution time in SECONDS (e.g. 3600 = 1 hour, 36000 = 10 hours). NOT minutes.",
    ),
  testingType: z.coerce
    .number()
    .optional()
    .describe("Testing type ID: testingType[].id from 'Fetch Custom Lists'"),
  description: z.string().optional().describe("Test case description"),
  associateRelCyc: z
    .boolean()
    .optional()
    .describe("Set to true whenever releaseCycleMapping is provided"),
  releaseCycleMapping: z
    .array(
      z.object({
        release: z.number(),
        cycle: z.array(z.number()),
        version: z.number().optional().default(1),
      }),
    )
    .optional()
    .describe(
      "Release/cycle mapping. Set associateRelCyc=true when providing this. " +
        "version field defaults to 1 if not specified.",
    ),
  udfFields: UdfFieldsSchema,
});

export const UpdateTestCaseArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  tcID: CommonFields.tcID,
  tcVersionID: z.coerce
    .number()
    .describe(
      "Numeric ID of the test case version to update (or to copy from when withVersion=true). " +
        "Accepts a string or number. Not the version number — see tcVersion.",
    ),
  tcVersion: z.coerce
    .number()
    .optional()
    .describe(
      "Test Case version number (required when withVersion=true for creating new version). " +
        "This is the current version number from which a new version will be created.",
    ),
  withVersion: z
    .boolean()
    .optional()
    .describe(
      "Pass 'true' if you want to create a new version of the test case with incremented version number. " +
        "When true, a new version is created (e.g., if current version is 2, new version 3 is created). " +
        "When false or omitted, updates the existing version specified by tcVersionID. " +
        "IMPORTANT: Always send proper tcVersionID to identify which version the request is for.",
    ),
  versionComment: z
    .string()
    .optional()
    .describe(
      "Comment or description for the new version (used only when withVersion=true). " +
        "Helps track what changed in this new version. Example: 'Updated test steps for new requirements'",
    ),
  notruncurrent: z
    .boolean()
    .optional()
    .describe(
      "Flag to control execution behavior for current version when creating a new version. " +
        "Used in conjunction with withVersion=true.",
    ),
  notrunall: z
    .boolean()
    .optional()
    .describe(
      "Flag to control execution behavior for all versions when creating a new version. " +
        "Used in conjunction with withVersion=true.",
    ),
  folderPath: CommonFields.tsFolderPath,
  scope: CommonFields.scope,
  isStepUpdated: z
    .boolean()
    .optional()
    .describe(
      "Set to true when steps are being added, updated, or removed. " +
        "Required when including 'steps' or 'removeSteps' arrays.",
    ),
  steps: z
    .array(CreateTestCaseStepSchema)
    .optional()
    .describe(
      "Steps to keep/edit (WITH their tcStepID) or add (WITHOUT tcStepID). A step without tcStepID is always created as new.",
    ),
  removeSteps: z
    .array(UpdateTestCaseRemoveStepSchema)
    .optional()
    .describe(
      "Steps to delete, each as the full step object returned by 'Fetch Test Case Steps'.",
    ),
  name: z.string().optional().describe("New summary (name) of the test case."),
  priority: z
    .number()
    .optional()
    .describe("Priority ID (priority[].id from 'Fetch Custom Lists')."),
  component: z
    .array(z.number())
    .optional()
    .describe(
      "Component (label) IDs (component[].id from 'Fetch Custom Lists').",
    ),
  testcaseOwner: z
    .number()
    .optional()
    .describe("Owner user ID (customListObjs.owner[].id)."),
  testCaseState: z
    .number()
    .optional()
    .describe("State ID (testCaseState[].id from 'Fetch Custom Lists')."),
  testCaseType: z
    .number()
    .optional()
    .describe("Type ID (testCaseType[].id from 'Fetch Custom Lists')."),
  estimatedTime: z
    .number()
    .optional()
    .describe("Estimated execution time in seconds. Example: 7200 for 2 hours"),
  executionMinutes: z
    .number()
    .optional()
    .describe("Legacy execution time in minutes; prefer estimatedTime."),
  testingType: z
    .number()
    .optional()
    .describe("Testing type ID (testingType[].id from 'Fetch Custom Lists')."),
  description: z.string().optional().describe("Test case description."),
  updateOnlyMetadata: z
    .boolean()
    .optional()
    .describe(
      "Set to true to update only metadata fields without touching test steps. " +
        "When true, steps and removeSteps are ignored.",
    ),
  udfFields: UdfFieldsSchema,
  UDF: z
    .record(z.string(), UdfWrapperFieldSchema)
    .optional()
    .describe(
      "UDF wrapper required for update operations. Keys = UDF field names. " +
        "Each value must include fieldID (from 'Fetch UDF Layout' with pageName='DETAIL') and value. " +
        "Also set matching flat key in udfFields for the LOOKUPLIST Alias display. " +
        "Example: { custom_text: { fieldID: 1001, value: 'new value' } }",
    ),
});

/** Standard fields `testcase/search` can return for each test case. */
const TESTCASE_FIELDS = [
  "tcID",
  "entityKey",
  "tcVersionID",
  "tcVersion",
  "summary",
  "description",
  "priority",
  "testCaseState",
  "testCaseType",
  "testingType",
  "component",
  "owner",
  "folderPath",
  "folderMappings",
  "executionMinutes",
  "approvalStatus",
  "isShared",
  "isArchived",
  "createdBy",
  "createdDate",
  "updatedBy",
  "updatedDate",
] as const;

const SearchLabelsSchema = z.array(z.string().min(1)).min(1).optional();

/** How the test case, requirement, issue and test suite searches match text, for `describe()`. */
const TEXT_SEARCH_RULES =
  "'login logout' = either word; '+login +reset' = both; " +
  "'+login -draft' = login without draft; 'log*' = words starting with log; '\"reset password\"' = exact phrase. " +
  "Part of a word is not found, and '_' does not separate words.";

/**
 * Text that is only a date. The search endpoints find nothing for one on a date
 * field, or fail with a 500, so it is refused here with the right form.
 */
const DATE_ONLY_TEXT =
  /^\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/](\d{1,2}|[a-z]{3})[-/]\d{4})([ T][\d:.]+Z?( ?[ap]m)?)?\s*$/i;

const CUSTOM_FIELD_FILTER_ERROR =
  "Use a text, a number, a non-empty list of values or, for a date field, { from, to } with both as yyyy-MM-dd. " +
  "To search a text field for a date, put it in double quotes inside the text.";

const CustomFieldFilterSchema = z.union(
  [
    z
      .string()
      .min(1)
      .refine(
        (value) => !DATE_ONLY_TEXT.test(value),
        CUSTOM_FIELD_FILTER_ERROR,
      ),
    z.number(),
    z.array(z.union([z.string().min(1), z.number()])).min(1),
    z.strictObject({ from: SearchDaySchema, to: SearchDaySchema }),
  ],
  { error: CUSTOM_FIELD_FILTER_ERROR },
);

const CustomFieldFiltersSchema = z
  .record(z.string().min(1), CustomFieldFilterSchema)
  .optional()
  .describe(
    'Custom fields (UDFs) by field name, not label: { "Browser": ["Chrome","Edge"], "plannedDate": { "from": "2026-12-01", "to": "2026-12-31" } }. ' +
      "List fields: option name, or a list where any match counts. Date fields: only { from, to }, both required. " +
      "Text fields: plain text, not a list, with the same search rules as the summary or name filter. Large text fields cannot be filtered.",
  );

export const TestCaseListArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  limit: z
    .number()
    .int()
    .min(1)
    .max(500)
    .optional()
    .describe("Test cases per page, 1 to 500 (default 10).")
    .default(10),
  next: z
    .string()
    .optional()
    .describe(
      "Cursor for the following page: pagination.next of the previous response, unchanged. " +
        "It keeps that call's filter, so leave filter out. It does not keep fields: if that call had fields, pass the same ones again.",
    ),
  // Strict: a dropped unknown key would return every test case as if it matched.
  filter: z
    .strictObject({
      entityKey: z
        .array(z.string().min(1))
        .min(1)
        .max(500)
        .optional()
        .describe(
          "Any of these test case keys, always a list, even for one key: ['MAC-TC-1684']",
        ),
      tcIds: SearchIdListSchema.optional().describe(
        "Any of these numeric test case IDs (tcID), always a list: [4468020]",
      ),
      summary: z
        .string()
        .min(1)
        .optional()
        .describe(
          `Whole-word search in the summary (name), ignoring case. ${TEXT_SEARCH_RULES}`,
        ),
      priority: SearchLabelsSchema.describe(
        "Any of these priority names, e.g. ['Major','Critical']",
      ),
      testCaseState: SearchLabelsSchema.describe(
        "Any of these state names, e.g. ['New']",
      ),
      testCaseType: SearchLabelsSchema.describe(
        "Any of these type names, e.g. ['Regression']",
      ),
      testingType: SearchLabelsSchema.describe(
        "Any of these testing type names, e.g. ['Manual']",
      ),
      component: SearchLabelsSchema.describe("Any of these label names"),
      owner: z
        .string()
        .min(1)
        .optional()
        .describe("Owner's full alias as returned in 'owner', not a user ID"),
      createdBy: z
        .string()
        .min(1)
        .optional()
        .describe("Creator's full alias as returned in 'createdBy'"),
      approvalStatus: z.enum(["In Review", "Approved"]).optional(),
      executionMinutes: SearchCountSchema.describe(
        "Exact estimated execution time in minutes",
      ),
      isShared: z.boolean().optional(),
      isArchived: z
        .boolean()
        .optional()
        .describe(
          "true = archived only, false = active only. Omitted = active only.",
        ),
      createdDate: SearchDateSchema.describe(
        "Creation date: one day as 'yyyy-MM-dd', or an inclusive range { from, to } with either or both ends",
      ),
      updatedDate: SearchDateSchema.describe(
        "Last update date, in the same forms as createdDate",
      ),
      folderId: SearchIdSchema.optional().describe(
        "Test case folder ID (tcFolderID). Use this or folderPath, not both.",
      ),
      folderPath: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Full folder path, starting with '/' and the project's name, as returned in folderPath: '/Mobile App/Regression'",
        ),
      includeSubFolders: z
        .boolean()
        .optional()
        .describe(
          "Only with folderId or folderPath: also search its subfolders (default true).",
        ),
      version: z
        .number()
        .int()
        .positive()
        .optional()
        .describe(
          "Return this version number instead of the latest. Needs exactly one entityKey or one tcIds entry.",
        ),
      customFields: CustomFieldFiltersSchema,
    })
    .refine((f) => f.folderId === undefined || f.folderPath === undefined, {
      message: "Pass either 'folderId' or 'folderPath', not both.",
    })
    .optional()
    .describe("Only test cases matching every given field are returned."),
  fields: z
    .array(z.string().min(1))
    .min(1)
    .optional()
    .describe(
      "Fields to return for each test case, instead of the default ones (see the tool's output). " +
        `Standard fields: ${TESTCASE_FIELDS.join(", ")}. ` +
        "Add a custom field by its name. tcID and entityKey always come back.",
    ),
});

export const TestCaseDetailsArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  tcID: CommonFields.tcID,
  start: CommonFields.start,
  page: CommonFields.page,
  limit: CommonFields.limit,
});

export const TestCaseVersionDetailsArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  id: CommonFields.id,
  version: CommonFields.version,
  scope: CommonFields.scope,
});

export const TestCaseStepsArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  id: CommonFields.id,
  version: CommonFields.versionOptional,
  start: CommonFields.start,
  page: CommonFields.page,
  limit: CommonFields.limit,
});

export const TestCaseStepsWithUdfArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,
  tcID: CommonFields.tcID,
  version: CommonFields.versionOptional,
  start: CommonFields.start,
  page: CommonFields.page,
  limit: CommonFields.limit,
});

export const TestCaseExecutionsArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  tcid: CommonFields.tcID,
  tcversion: CommonFields.versionOptional,
  start: CommonFields.start,
  page: CommonFields.page,
  limit: CommonFields.limit,
  scope: CommonFields.scope,
  filter: CommonFields.filter,
});

/** Standard fields `requirement/search` can return for each requirement. */
const REQUIREMENT_FIELDS = [
  "rqID",
  "entityKey",
  "externalKey",
  "name",
  "associatedVersion",
  "priority",
  "requirementState",
  "component",
  "requirementOwner",
  "reviewStatus",
  "reviewedBy",
  "createdSystem",
  "createdBy",
  "createdDate",
  "updatedBy",
  "updatedDate",
  "linkedTcCount",
  "linkedDfCount",
  "attachmentCount",
  "isArchived",
  "folderPath",
  "folderMappings",
  "projectId",
  "projectName",
] as const;

export const RequirementListArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  limit: z
    .number()
    .int()
    .min(1)
    .max(500)
    .optional()
    .describe("Requirements per page, 1 to 500 (default 10).")
    .default(10),
  next: z
    .string()
    .optional()
    .describe(
      "Cursor for the following page: pagination.next of the previous response, unchanged. " +
        "It keeps that call's filter, so leave filter out. It does not keep fields: if that call had fields, pass the same ones again.",
    ),
  // Strict: a dropped unknown key would return every requirement as if it matched.
  filter: z
    .strictObject({
      entityKey: z
        .array(z.string().min(1))
        .min(1)
        .max(500)
        .optional()
        .describe(
          "Any of these requirement keys, always a list, even for one key: ['MAC-RQ-730']",
        ),
      rqIds: SearchIdListSchema.optional().describe(
        "Any of these numeric requirement IDs (rqID), always a list: [4791316]",
      ),
      externalKey: z
        .string()
        .min(1)
        .regex(/^[^"]+$/, "Give the key without double quotes")
        .optional()
        .describe(
          "One Jira/Azure key of a requirement synced from there: 'ZPS-1'. For a QMetry key use entityKey.",
        ),
      name: z
        .string()
        .min(1)
        .optional()
        .describe(
          `Whole-word search in the name, ignoring case. ${TEXT_SEARCH_RULES}`,
        ),
      priority: SearchLabelsSchema.describe(
        "Any of these priority names, e.g. ['Major','Critical']",
      ),
      requirementState: SearchLabelsSchema.describe(
        "Any of these state names, e.g. ['New']",
      ),
      component: SearchLabelsSchema.describe("Any of these label names"),
      requirementOwner: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Owner's full alias as returned in 'requirementOwner', not a user ID",
        ),
      reviewStatus: z
        .string()
        .min(1)
        .optional()
        .describe(
          "One review status as returned in 'reviewStatus', with the same capitals, e.g. 'In Review' or 'Reviewed'",
        ),
      createdBy: z
        .string()
        .min(1)
        .optional()
        .describe("Creator's full alias as returned in 'createdBy'"),
      updatedBy: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Full alias of the last person to update it, as returned in 'updatedBy'",
        ),
      createdSystem: z
        .string()
        .min(1)
        .optional()
        .describe(
          "System the requirement was created in, as returned in 'createdSystem', e.g. 'QMetry' or 'JIRA'",
        ),
      createdDate: SearchDateSchema.describe(
        "Creation date: one day as 'yyyy-MM-dd', or an inclusive range { from, to } with either or both ends",
      ),
      updatedDate: SearchDateSchema.describe(
        "Last update date, in the same forms as createdDate. Requirements never edited since they were created are not found.",
      ),
      linkedTcCount: SearchCountSchema.describe(
        "Exact number of linked test cases, e.g. 0 for requirements without test cases",
      ),
      linkedDfCount: SearchCountSchema.describe(
        "Exact number of linked issues",
      ),
      attachmentCount: SearchCountSchema.describe(
        "Exact number of attachments",
      ),
      isArchived: z
        .boolean()
        .optional()
        .describe(
          "true = archived only, false = active only. Omitted = active only.",
        ),
      folderId: SearchIdSchema.optional().describe(
        "Requirement folder ID (rqFolderID). Use this or folderPath, not both.",
      ),
      folderPath: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Full folder path, starting with '/' and the project's name, as returned in folderPath: '/Mobile App/Regression'",
        ),
      includeSubFolders: z
        .boolean()
        .optional()
        .describe(
          "Only with folderId or folderPath: also search its subfolders (default true).",
        ),
      version: z
        .number()
        .int()
        .positive()
        .optional()
        .describe(
          "Return the values of this version number instead of the latest. Needs exactly one entityKey or one rqIds entry.",
        ),
      customFields: CustomFieldFiltersSchema,
    })
    .refine((f) => f.folderId === undefined || f.folderPath === undefined, {
      message: "Pass either 'folderId' or 'folderPath', not both.",
    })
    .optional()
    .describe("Only requirements matching every given field are returned."),
  fields: z
    .array(z.string().min(1))
    .min(1)
    .optional()
    .describe(
      "Fields to return for each requirement, instead of the default ones (see the tool's output). " +
        `Standard fields: ${REQUIREMENT_FIELDS.join(", ")}. ` +
        "Add a custom field by its name. rqID and entityKey always come back.",
    ),
});

export const RequirementDetailsArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  id: CommonFields.rqID,
  version: CommonFields.rqVersion,
});

const RequirementAttachmentsSchema = z
  .object({
    ADD: z.array(z.unknown()).describe("Attachments to add."),
    REMOVE: z.array(z.unknown()).describe("Attachments to remove."),
  })
  .optional()
  .describe(
    "Attachment changes. ADD and REMOVE are both required arrays (use empty arrays for no change).",
  );

export const CreateRequirementArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,
  name: z
    .string()
    .describe("Requirement name (title/summary). The only required field."),
  priority: z.coerce
    .number()
    .optional()
    .describe("Priority ID: priority[].id from 'Fetch Custom Lists'."),
  component: z
    .array(z.number())
    .optional()
    .describe(
      "Component (Label) IDs: component[].id from 'Fetch Custom Lists'.",
    ),
  requirementOwner: z.coerce
    .number()
    .optional()
    .describe(
      "Owner user ID: customListObjs.owner[].id from 'Fetch QMetry Project Info' (match the user by name).",
    ),
  requirementState: z.coerce
    .number()
    .optional()
    .describe(
      "State ID of the requirement, from the requirementState list in 'Fetch Custom Lists' (match by name).",
    ),
  releaseCycleMapping: z
    .array(
      z.object({
        release: z
          .number()
          .describe(
            "Release ID - from the user, or the releaseId of the cycle's row in 'Fetch Cycles'.",
          ),
        cycle: z
          .array(z.number())
          .describe(
            "Cycle IDs that belong to this release - from the user, or the cycleId of each row in 'Fetch Cycles' (pass releaseName and match each cycle by name).",
          ),
        version: z.number().describe("Always 1."),
      }),
    )
    .optional()
    .describe(
      "Releases and cycles to link the NEW requirement to, one object per release, e.g. [{ release: 92340, cycle: [131142], version: 1 }]. " +
        "Set associateRelCyc=true when providing this. Use this instead of calling 'Link Release Cycle with Requirement' after creating.",
    ),
  description: z
    .string()
    .optional()
    .describe("Description of the requirement (free text, HTML allowed)."),
  associateRelCyc: z
    .boolean()
    .optional()
    .describe(
      "Set to true whenever releaseCycleMapping is provided, so the release/cycle link is made during creation.",
    ),
  rqFolderId: z
    .string()
    .optional()
    .describe(
      "Requirement folder ID - SYSTEM AUTOMATICALLY RESOLVES THIS. " +
        "Leave empty unless you have a specific folder ID. " +
        "System will fetch project info using the projectKey and extract projectInfo.rootFolders.RQ.id automatically. " +
        "Manual folder ID only needed if you want to target a specific sub-folder.",
    ),
  scope: z
    .string()
    .optional()
    .describe("Scope of the requirement, usually 'project'.")
    .default("project"),
  udfFields: UdfFieldsSchema,
});

export const UpdateRequirementArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,
  rqId: z.coerce
    .number()
    .describe(
      "Requirement numeric ID (required). Accepts a string or number. This is the internal numeric identifier, not the entity key like 'MAC-RQ-730'.",
    ),
  rqVersionId: z.coerce
    .number()
    .describe(
      "Requirement version ID (required for update): rqVersionID from 'Fetch Requirement Details', not a visible version number like 1 or 2. Accepts a string or number.",
    ),
  updateWithVersion: z
    .boolean()
    .optional()
    .describe(
      "Pass 'true' to create a new version of the requirement instead of updating the existing version in place.",
    ),
  name: z.string().optional().describe("Name of the requirement."),
  description: z
    .string()
    .optional()
    .describe("Description of the requirement."),
  component: z
    .array(z.number())
    .optional()
    .describe("Component (Label) IDs associated with the requirement."),
  requirementOwner: z
    .number()
    .optional()
    .describe("Owner ID of the requirement."),
  requirementState: z
    .number()
    .optional()
    .describe("State ID of the requirement."),
  priority: z.number().optional().describe("Priority ID of the requirement."),
  attachments: RequirementAttachmentsSchema,
  udfFields: UdfFieldsSchema,
  UDF: z
    .record(z.string(), UdfWrapperFieldSchema)
    .optional()
    .describe(
      "UDF wrapper required for update operations. Keys = UDF field names. " +
        "Each value must include fieldID and value. " +
        "Also set matching flat key in udfFields for the LOOKUPLIST Alias display. " +
        "Example: { custom_text: { fieldID: 1001, value: 'new value' } }",
    ),
});

// Export for Link Release Cycle with Requirement tool
export const LinkReleaseCycleWithRequirementArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  releaseCycleMapping: z
    .array(
      z.object({
        releaseId: z.coerce
          .number()
          .describe(
            "ID of a release to link. If the user gives a release name, use the releaseId of its rows in 'Fetch Cycles' (release names are unique in a project).",
          ),
        cycleIds: z
          .array(z.coerce.number())
          .min(1)
          .describe(
            "One or more cycle IDs (at least one) that belong to THIS release. " +
              "If the user gives cycle names, resolve them with 'Fetch Cycles' and this release's releaseName -> data[].cycleId (cycle names are unique within a release). " +
              "CRITICAL: the parameter name is 'cycleIds' - do NOT use 'buildIds' or 'cycle'.",
          ),
      }),
    )
    .min(1)
    .describe(
      "Releases to link and, for each, the cycles of that release to link (required, at least one release). " +
        "One entry per release - do NOT repeat a releaseId; put all of its cycles in one entry. " +
        "Example: [{ releaseId: 92342, cycleIds: [131144] }, { releaseId: 92341, cycleIds: [133715, 133716] }].",
    ),
  requirements: z
    .array(
      z.object({
        rqId: z.coerce
          .number()
          .describe(
            "Requirement numeric ID, sent to QMetry as entityId. Not the entity key like 'MAC-RQ-730'. " +
              "Resolve a key with 'Fetch Requirements' (filter.entityKey) -> data[].rqID.",
          ),
        rqVersionId: z.coerce
          .number()
          .describe(
            "Requirement VERSION ID, e.g. 3987149 - NOT the visible version number like 1 or 2. " +
              "Read it from rqVersionID of 'Fetch Requirement Details' with id=rqID and the visible version number: " +
              "associatedVersion from 'Fetch Requirements' for the latest one.",
          ),
      }),
    )
    .min(1)
    .describe(
      "Existing requirement versions to link (required, at least one). Every release/cycle in 'releaseCycleMapping' is linked to EVERY requirement listed here. " +
        "One entry per requirement - do NOT repeat an rqId. " +
        "Example: [{ rqId: 3976920, rqVersionId: 3987149 }, { rqId: 3976932, rqVersionId: 3987161 }].",
    ),
});

// Export for Link Release Cycle with Test Case tool
export const LinkReleaseCycleWithTestCaseArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  releaseCycleMapping: z
    .array(
      z.object({
        releaseId: z.coerce
          .number()
          .describe(
            "ID of a release to link. If the user gives a release name, use the releaseId of its rows in 'Fetch Cycles' (release names are unique in a project).",
          ),
        cycleIds: z
          .array(z.coerce.number())
          .min(1)
          .describe(
            "One or more cycle IDs (at least one) that belong to THIS release. " +
              "If the user gives cycle names, resolve them with 'Fetch Cycles' and this release's releaseName -> data[].cycleId (cycle names are unique within a release). " +
              "CRITICAL: the parameter name is 'cycleIds' - do NOT use 'buildIds' or 'cycle'.",
          ),
      }),
    )
    .min(1)
    .describe(
      "Releases to link and, for each, the cycles of that release to link (required, at least one release). " +
        "One entry per release - do NOT repeat a releaseId; put all of its cycles in one entry. " +
        "Example: [{ releaseId: 92340, cycleIds: [131142] }, { releaseId: 92341, cycleIds: [131143, 133715] }].",
    ),
  testCases: z
    .array(
      z.object({
        tcID: z.coerce
          .number()
          .describe(
            "Test case numeric ID, sent to QMetry as entityId. Not the entity key like 'MAC-TC-1684'. " +
              "Resolve a key with 'Fetch Test Cases' (filter.entityKey) -> data[].tcID.",
          ),
        tcVersionID: z.coerce
          .number()
          .describe(
            "Test case VERSION ID, e.g. 4705299 - NOT the visible version number (tcVersion) like 1 or 2. " +
              "Latest version: 'Fetch Test Cases' (filter.entityKey) -> data[].tcVersionID. " +
              "Specific visible version N: 'Fetch Test Case Version Details' with id=tcID and version=N -> data[0].tcVersionID.",
          ),
      }),
    )
    .min(1)
    .describe(
      "Existing test case versions to link (required, at least one). Every release/cycle in 'releaseCycleMapping' is linked to EVERY test case listed here. " +
        "One entry per test case - do NOT repeat a tcID. " +
        "CRITICAL: the parameter name is 'testCases' - do NOT use 'entityData' or 'testcases'. " +
        "Example: [{ tcID: 4611391, tcVersionID: 4705299 }, { tcID: 4611393, tcVersionID: 4705304 }].",
    ),
});

export const RequirementsLinkedToTestCaseArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  tcID: CommonFields.tcID,
  getLinked: z
    .boolean()
    .optional()
    .describe(
      "True to get only requirements that are linked with this test case, " +
        "false to get requirements which are not linked with this test case. " +
        "Defaults to true (get linked requirements).",
    )
    .default(true),
  start: CommonFields.start,
  page: CommonFields.page,
  limit: CommonFields.limit,
  rqFolderPath: CommonFields.rqFolderPath.describe(
    'Requirement folder path to search in, e.g. "/CodeSnippets". Defaults to "" (root folder); set it only when the user names a folder.',
  ),
  filter: CommonFields.filter,
});

export const LinkRequirementToTestCaseArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,
  tcID: z.string().describe("EntityKey of Testcase (e.g. 'COD-TC-29')"),
  tcVersionId: CommonFields.tcVersionID,
  rqVersionIds: z
    .string()
    .describe(
      "Comma-separated requirement version IDs (rqVersionID), e.g. '236124,236125'. Not visible version numbers like 1 or 2.",
    ),
});

export const LinkTestcaseToIssuesArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,
  tcID: z
    .string()
    .describe(
      "EntityKey of the Test Case to link issues to (e.g. '8d7b-TC-63'). CRITICAL: the parameter name is 'tcID' — do NOT use 'testCaseId' or 'tcId'.",
    ),
  dfIDs: z
    .array(z.coerce.number())
    .describe(
      "Array of numeric defect/issue IDs to link to the test case (e.g. [2039, 2038, 2037]).",
    ),
});

export const TestCasesLinkedToRequirementArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  rqID: z.coerce
    .number()
    .describe(
      "Requirement numeric ID (rqID). Accepts a string or number. " +
        "Not the entity key like 'MAC-RQ-730': resolve a key with 'Fetch Requirements' (filter.entityKey) and use data[].rqID.",
    ),
  getLinked: z
    .boolean()
    .optional()
    .describe(
      "True to get only test cases that are linked with this requirement, " +
        "false to get test cases which are not linked with this requirement. " +
        "Defaults to true (get linked test cases).",
    )
    .default(true),
  showEntityWithReleaseCycle: z
    .boolean()
    .optional()
    .describe(
      "True to list only test cases which have given release and cycle, " +
        "false for all test cases regardless of release/cycle association. " +
        "Defaults to false (show all).",
    )
    .default(false),
  start: CommonFields.start,
  page: CommonFields.page,
  limit: CommonFields.limit,
  tcFolderPath: z
    .string()
    .optional()
    .describe(
      "Folder path to get test cases under specific folder. " +
        'Use empty string "" for root folder or specify path like "/Sample Template".',
    )
    .default(""),
  releaseID: z.coerce
    .string()
    .optional()
    .describe(
      "Filter test cases by release ID. Accepts a string or number. " +
        "Get release IDs from 'Fetch Releases'.",
    ),
  cycleID: z.coerce
    .string()
    .optional()
    .describe(
      "Filter test cases by cycle ID. Accepts a string or number. " +
        "Get cycle IDs from 'Fetch Cycles'.",
    ),
  filter: CommonFields.filter,
  getSubEntities: z
    .boolean()
    .optional()
    .describe("Allow filter of sub-entities for requirement.")
    .default(true),
});

export const CreateTestSuiteArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,
  parentFolderId: z
    .string()
    .optional()
    .describe(
      "Test Suite parent folder ID - SYSTEM AUTOMATICALLY RESOLVES THIS. " +
        "Leave empty unless you have a specific folder ID. " +
        "System will fetch project info using the projectKey and extract projectInfo.rootFolders.TS.id automatically. " +
        "Manual folder ID only needed if you want to target a specific sub-folder.",
    ),
  name: z.string().describe("Test suite name"),
  isAutomatedFlag: z
    .boolean()
    .optional()
    .describe(
      "true for an automated test suite, false for manual (default false)",
    ),
  description: z.string().optional().describe("Test suite description"),
  testsuiteOwner: z.coerce
    .number()
    .optional()
    .describe(
      "Owner user ID: customListObjs.owner[].id from 'Fetch QMetry Project Info' (match the user by name or uniqueLabel)",
    ),
  testSuiteState: z.coerce
    .number()
    .optional()
    .describe(
      "State ID: testSuiteState[].id from 'Fetch Custom Lists' (match by name). " +
        "If omitted, the server sets the first non-archived state.",
    ),
  associateRelCyc: z
    .boolean()
    .optional()
    .describe("Set to true whenever releaseCycleMapping is provided"),
  releaseCycleMapping: z
    .array(
      z.object({
        releaseId: z
          .number()
          .describe(
            "Release numeric ID. " +
              "CRITICAL: key is 'releaseId' (lowercase d) — do NOT use 'releaseID', 'release', or 'releaseKey'. " +
              "Get it from 'Fetch Cycles': the releaseId of the cycle's row. " +
              "NEVER use the TC mapping key 'release' here — test suite mapping uses 'releaseId'.",
          ),
        buildID: z
          .number()
          .describe(
            "Cycle/Build numeric ID. " +
              "CRITICAL: key is 'buildID' (capital D) — do NOT use 'cycleId', 'cycle', 'buildId', or 'cycleID'. " +
              "Get it from 'Fetch Cycles': the cycleId of the row (pass releaseName and match the cycle by name). " +
              "NEVER use the TC mapping key 'cycle' here — test suite mapping uses 'buildID'.",
          ),
      }),
    )
    .optional()
    .describe(
      "Release/cycle association for the test suite. " +
        "CRITICAL SHAPE DIFFERENCE vs Test Case mapping: " +
        "  Test Suite uses: { releaseId: number, buildID: number } " +
        "  Test Case uses:  { release: number, cycle: number[], version: number } — DO NOT use TC shape here. " +
        "Set associateRelCyc=true when providing this array. " +
        "Example: [{ releaseId: 92112, buildID: 130831 }]",
    ),
  udfFields: UdfFieldsSchema,
});

export const UpdateTestSuiteArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,
  id: z.coerce
    .number()
    .describe(
      "Numeric ID of the test suite to update (required). Accepts a string or number. Not the entityKey.",
    ),
  TsFolderID: z
    .number()
    .optional()
    .describe(
      "Folder ID where Test Suite resides - SYSTEM AUTOMATICALLY RESOLVES THIS. " +
        "Leave empty unless you have a specific folder ID. " +
        "System will fetch project info using the projectKey and extract projectInfo.rootFolders.TS.id automatically. " +
        "Manual folder ID only needed if you want to override the automatic resolution.",
    ),
  entityKey: z
    .string()
    .describe(
      "Entity key of the test suite to update, e.g. 'MAC-TS-7' (required).",
    ),
  name: z.string().optional().describe("Name of the Test Suite"),
  description: z.string().optional().describe("Description of the Test Suite"),
  testsuiteOwner: z
    .number()
    .optional()
    .describe("Owner user ID (customListObjs.owner[].id)."),
  testSuiteState: z
    .number()
    .optional()
    .describe("State ID (testSuiteState[].id from 'Fetch Custom Lists')."),
  udfFields: UdfFieldsSchema,
  UDF: z
    .record(z.string(), UdfWrapperFieldSchema)
    .optional()
    .describe(
      "UDF wrapper required for update. Keys = UDF field names. " +
        "Each value must include fieldID (from 'Fetch UDF Layout' with pageName='DETAIL') and value.",
    ),
});

/** Standard fields `testsuite/search` can return for each test suite. */
const TESTSUITE_FIELDS = [
  "tsID",
  "entityKey",
  "name",
  "testSuiteState",
  "testsuiteStatus",
  "testsuiteOwner",
  "platform",
  "releaseNameList",
  "cycleNameList",
  "folderPath",
  "folderMappings",
  "linkedTcCount",
  "linkedPlatform",
  "attachmentCount",
  "totalTestRunExecution",
  "totalExecutionTime",
  "dateLastExecuted",
  "reflectCreated",
  "isArchived",
  "createdBy",
  "createdDate",
  "updatedBy",
  "updatedDate",
] as const;

export const TestSuiteListArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  limit: z
    .number()
    .int()
    .min(1)
    .max(500)
    .optional()
    .describe("Test suites per page, 1 to 500 (default 10).")
    .default(10),
  next: z
    .string()
    .optional()
    .describe(
      "Cursor for the following page: pagination.next of the previous response, unchanged. " +
        "It keeps that call's filter, so leave filter out. It does not keep fields: if that call had fields, pass the same ones again.",
    ),
  // Strict: a dropped unknown key would return every test suite as if it matched.
  filter: z
    .strictObject({
      entityKey: z
        .array(z.string().min(1))
        .min(1)
        .max(500)
        .optional()
        .describe(
          "Any of these test suite keys, always a list, even for one key: ['MAC-TS-1684']",
        ),
      tsIds: SearchIdListSchema.optional().describe(
        "Any of these numeric test suite IDs (tsID), always a list: [1497291]",
      ),
      name: z
        .string()
        .min(1)
        .optional()
        .describe(
          `Whole-word search in the name, ignoring case. ${TEXT_SEARCH_RULES}`,
        ),
      testSuiteState: SearchLabelsSchema.describe(
        "Any of these state names, with the same capitals, e.g. ['New']",
      ),
      testsuiteStatus: z
        .string()
        .min(1)
        .optional()
        .describe(
          "One execution status as returned in 'testsuiteStatus', e.g. 'uncovered' or 'notrun'",
        ),
      testsuiteOwner: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Owner's full alias as returned in 'testsuiteOwner', not a user ID",
        ),
      platform: SearchLabelsSchema.describe(
        "Suites with any of these platforms, by exact name, e.g. ['Chrome']",
      ),
      releaseNameList: SearchLabelsSchema.describe(
        "Suites in any of these releases, by exact name, not ID: ['Release 8.12']",
      ),
      cycleNameList: SearchLabelsSchema.describe(
        "Suites in any of these cycles, by exact name, not ID: ['Cycle 8.12.1']",
      ),
      createdBy: z
        .string()
        .min(1)
        .optional()
        .describe("Creator's full alias as returned in 'createdBy'"),
      updatedBy: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Full alias of the last person to update it, as returned in 'updatedBy'",
        ),
      createdDate: SearchDateSchema.describe(
        "Creation date: one day as 'yyyy-MM-dd', or an inclusive range { from, to } with either or both ends",
      ),
      updatedDate: SearchDateSchema.describe(
        "Last update date, in the same forms as createdDate. Suites never edited since they were created are not found.",
      ),
      dateLastExecuted: SearchDateSchema.describe(
        "Date of the last execution, in the same forms as createdDate",
      ),
      linkedTcCount: SearchCountSchema.describe(
        "Exact number of linked test cases",
      ),
      linkedPlatform: SearchCountSchema.describe(
        "Exact number of linked platforms",
      ),
      attachmentCount: SearchCountSchema.describe(
        "Exact number of attachments",
      ),
      reflectCreated: z
        .enum(["Yes", "No"])
        .optional()
        .describe("'Yes' = only suites created by Reflect"),
      isArchived: z
        .boolean()
        .optional()
        .describe(
          "true = archived only, false = active only. Omitted = active only.",
        ),
      folderId: SearchIdSchema.optional().describe(
        "Test suite folder ID (tsFolderID). Use this or folderPath, not both.",
      ),
      folderPath: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Full folder path, starting with '/' and the project's name, as returned in folderPath: '/Mobile App/Regression'",
        ),
      includeSubFolders: z
        .boolean()
        .optional()
        .describe(
          "Only with folderId or folderPath: also search its subfolders (default true).",
        ),
      customFields: CustomFieldFiltersSchema,
    })
    .refine((f) => f.folderId === undefined || f.folderPath === undefined, {
      message: "Pass either 'folderId' or 'folderPath', not both.",
    })
    .optional()
    .describe("Only test suites matching every given field are returned."),
  fields: z
    .array(z.string().min(1))
    .min(1)
    .optional()
    .describe(
      "Fields to return for each test suite, instead of the default ones (see the tool's output). " +
        `Standard fields: ${TESTSUITE_FIELDS.join(", ")}. ` +
        "Add a custom field by its name. tsID and entityKey always come back.",
    ),
});

export const FetchTestSuiteDetailsArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,
  id: z.number().int().positive().describe("Test Suite ID (numeric ID)"),
  scope: CommonFields.scope,
});

export const FetchIssueDetailsArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,
  defectId: z
    .number()
    .int()
    .positive()
    .describe(
      "Issue DefectId (numeric ID) — use data[].id from 'Fetch Defects or Issues'. The field there is named 'id', not 'DefectId'.",
    ),
});

export const TestSuitesForTestCaseArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  tsFolderID: CommonFields.tsFolderID.optional(),
  start: CommonFields.start,
  page: CommonFields.page,
  limit: CommonFields.limit,
  getColumns: CommonFields.getColumns,
  filter: CommonFields.filter,
});

export const LinkTestCasesToTestSuiteArgsSchema = z
  .object({
    projectKey: CommonFields.projectKeyRequired,
    tsID: z.coerce
      .number()
      .describe(
        "Id of Test Suite (required). CRITICAL: parameter name is 'tsID' — do NOT use 'testSuiteId', 'testSuiteID', or other variants.",
      ),
    tcvdIDs: z
      .array(z.coerce.number())
      .describe(
        "Array of Test Case Version IDs (required if fromReqs is false). CRITICAL: parameter name is 'tcvdIDs' — do NOT use 'tcVersionIds', 'testCaseVersionIds', or other variants.",
      ),
    fromReqs: z
      .boolean()
      .optional()
      .describe("Link TestCases from Requirements (optional, default false)"),
  })
  .strip();

export const RequirementsLinkedTestCasesToTestSuiteArgsSchema = z
  .object({
    projectKey: CommonFields.projectKeyRequired,
    tsID: z.coerce
      .number()
      .describe(
        "Id of Test Suite (required). CRITICAL: parameter name is 'tsID' — do NOT use 'testSuiteId', 'testSuiteID', or other variants.",
      ),
    tcvdIDs: z
      .array(z.coerce.number())
      .describe(
        "Array of Test Case Version IDs (required if fromReqs is true). CRITICAL: parameter name is 'tcvdIDs' — do NOT use 'tcVersionIds', 'testCaseVersionIds', or other variants.",
      ),
    fromReqs: z
      .boolean()
      .optional()
      .describe("Link TestCases from Requirements (optional, default true)"),
  })
  .strip();

export const IssuesLinkedToTestCaseArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  tcID: CommonFields.tcID,
  getLinked: CommonFields.getLinked.describe(
    "True (default) returns issues linked to this test case; false returns issues not linked to it.",
  ),
  start: CommonFields.start,
  page: CommonFields.page,
  limit: CommonFields.limit,
  filter: CommonFields.filter,
});

export const TestCasesByTestSuiteArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  tsID: CommonFields.tsID,
  getLinked: CommonFields.getLinked.describe(
    "True (default) returns test cases linked to this test suite; false returns test cases not linked to it.",
  ),
  start: CommonFields.start,
  page: CommonFields.page,
  limit: CommonFields.limit,
  filter: CommonFields.filter,
});

export const ExecutionsByTestSuiteArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  tsID: CommonFields.tsID, // API payload param - sent in request body (REQUIRED)
  tsFolderID: CommonFields.tsFolderID.optional(),
  gridName: CommonFields.gridName,
  start: CommonFields.start,
  page: CommonFields.page,
  limit: CommonFields.limit,
  filter: CommonFields.filter,
});

export const TestCaseRunsByTestSuiteRunArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  tsrunID: CommonFields.tsrunID, // API payload param - sent in request body (REQUIRED)
  start: CommonFields.start,
  page: CommonFields.page,
  limit: CommonFields.limit,
  filter: CommonFields.filter,
  udfFilter: CommonFields.udfFilter,
  tcrUdfFilter: CommonFields.tcrUdfFilter,
  showTcWithDefects: CommonFields.showTcWithDefects,
});

export const LinkedIssuesByTestCaseRunArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  entityId: CommonFields.entityId, // API payload param - sent in request body (REQUIRED)
  getLinked: CommonFields.getLinked.describe(
    "True (default) returns issues linked to this test case run; false returns issues not linked to it.",
  ),
  // getColumns and istcrFlag are fixed by the client (see DEFAULT_FETCH_LINKED_ISSUES_BY_TESTCASE_RUN_PAYLOAD).
  start: CommonFields.start,
  page: CommonFields.page,
  limit: CommonFields.limit,
  filter: CommonFields.filter,
});

export const CreateIssueArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  issueType: z.coerce
    .number()
    .describe("Issue type ID (e.g. Bug, Enhancement, etc.)"),
  issuePriority: z.coerce
    .number()
    .describe("Issue priority ID (e.g. High, Medium, Low, etc.)"),
  summary: z.string().describe("Summary or title of the defect/issue"),
  description: z
    .string()
    .optional()
    .describe("Detailed description of the defect/issue"),
  sync_with: z
    .string()
    .optional()
    .describe("External system to sync with (e.g. JIRA, QMetry, etc.)"),
  issueOwner: z.coerce
    .number()
    .optional()
    .describe("Owner/user ID for the issue"),
  component: z
    .array(z.number())
    .optional()
    .describe("Component IDs associated with the issue"),
  affectedRelease: z
    .array(z.number())
    .optional()
    .describe("Release IDs affected by this issue"),
  affectedCycles: z
    .array(z.number())
    .optional()
    .describe("Cycle IDs affected by this issue"),
  tcRunID: z.coerce
    .number()
    .optional()
    .describe(
      "Test Case Run ID to link this defect/issue to a test execution (optional)",
    ),
  environment: z
    .string()
    .optional()
    .describe(
      "Environment where the issue was found (e.g. 'Chrome', 'Firefox', 'Production'). Free-text string — no ID lookup needed.",
    ),
  issueState: z
    .number()
    .optional()
    .describe(
      "Issue status ID. Optional by default — QMetry allows admins to make this mandatory at the project level. " +
        "Get valid IDs from 'Fetch Custom Lists' → issueState[index].id. " +
        "Common values: Open, Reopened, Resolved, Closed.",
    ),
  udfFields: UdfFieldsSchema,
});

export const UpdateIssueArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,
  DefectId: z.coerce
    .number()
    .describe(
      "ID of the defect/issue to be updated. CRITICAL: the parameter name is 'DefectId' (capital D) — do NOT use 'defectId', 'issueId', 'id', or other variants. Accepts a string or number.",
    ),
  entityKey: z
    .string()
    .optional()
    .describe("Entity Key of the defect/issue to be updated"),
  issueType: z
    .number()
    .optional()
    .describe("Issue type ID (e.g. Bug, Enhancement, etc.)"),
  issuePriority: z
    .number()
    .optional()
    .describe("Issue priority ID (e.g. High, Medium, Low, etc.)"),
  summary: z
    .string()
    .optional()
    .describe("Summary or title of the defect/issue"),
  description: z
    .string()
    .optional()
    .describe("Detailed description of the defect/issue"),
  issueOwner: z.number().optional().describe("Owner/user ID for the issue"),
  affectedRelease: z
    .number()
    .optional()
    .describe(
      "ID of the single release affected by this issue. Get it from 'Fetch Releases'.",
    ),
  affectedCycles: z
    .array(z.number())
    .optional()
    .describe(
      "Cycle IDs affected by this issue. Get them from 'Fetch Cycles'.",
    ),
  udfFields: UdfFieldsSchema,
  UDF: z
    .record(z.string(), UdfWrapperFieldSchema)
    .optional()
    .describe(
      "UDF wrapper required for update. Keys = UDF field names. " +
        "Each value must include fieldID (from 'Fetch UDF Layout' with pageName='DETAIL') and value.",
    ),
});

/** Standard fields `issue/search` can return for each issue. */
const ISSUE_FIELDS = [
  "id",
  "entityKey",
  "externalKey",
  "summary",
  "issueType",
  "issueState",
  "issuePriority",
  "issueOwner",
  "component",
  "environment",
  "associatedReleases",
  "associatedCycles",
  "createdSystem",
  "createdBy",
  "createdDate",
  "updatedBy",
  "updatedDate",
  "attachmentCount",
  "linkedRqCount",
  "linkedTcCount",
  "linkedTcrCount",
  "isWatcher",
  "projectId",
  "projectName",
] as const;

export const IssuesListArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  limit: z
    .number()
    .int()
    .min(1)
    .max(500)
    .optional()
    .describe("Issues per page, 1 to 500 (default 10).")
    .default(10),
  next: z
    .string()
    .optional()
    .describe(
      "Cursor for the following page: pagination.next of the previous response, unchanged. " +
        "It keeps that call's filter, so leave filter out. It does not keep fields: if that call had fields, pass the same ones again.",
    ),
  // Strict: a dropped unknown key would return every issue as if it matched.
  filter: z
    .strictObject({
      entityKey: z
        .array(z.string().min(1))
        .min(1)
        .max(500)
        .optional()
        .describe(
          "Any of these QMetry issue keys, always a list, even for one key: ['MAC-IS-636']",
        ),
      dfIds: SearchIdListSchema.optional().describe(
        "Any of these numeric issue IDs ('id' in the results), always a list: [118150]",
      ),
      externalKey: z
        .string()
        .min(1)
        .regex(/^[^"]+$/, "Give the key without double quotes")
        .optional()
        .describe(
          "One Jira/Azure key of an issue synced from there: 'ZPS-1'. For a QMetry key use entityKey.",
        ),
      summary: z
        .string()
        .min(1)
        .optional()
        .describe(
          `Whole-word search in the summary (name), ignoring case. ${TEXT_SEARCH_RULES}`,
        ),
      issueType: SearchLabelsSchema.describe(
        "Any of these type names, with the same capitals, e.g. ['Bug']",
      ),
      issueState: SearchLabelsSchema.describe(
        "Any of these state names, with the same capitals, e.g. ['Open']",
      ),
      issuePriority: SearchLabelsSchema.describe(
        "Any of these priority names, with the same capitals, e.g. ['Major','Critical']",
      ),
      component: SearchLabelsSchema.describe(
        "Any of these label names, with the same capitals",
      ),
      issueOwner: z
        .string()
        .min(1)
        .optional()
        .describe("Owner exactly as returned in 'issueOwner', not a user ID"),
      createdBy: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Creator exactly as returned in 'createdBy', with the login in brackets: 'Jane Doe (jdoe)'",
        ),
      updatedBy: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Login only of the last person to update it, unlike createdBy: 'jdoe' for 'Jane Doe (jdoe)'",
        ),
      associatedReleases: z
        .string()
        .min(1)
        .optional()
        .describe("One affected release by its exact name, not an ID"),
      associatedCycles: z
        .string()
        .min(1)
        .optional()
        .describe("One affected cycle by its exact name, not an ID"),
      environment: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Whole-word search in the environment text, same rules as summary",
        ),
      createdSystem: z
        .string()
        .min(1)
        .optional()
        .describe(
          "System the issue was created in, as returned in 'createdSystem', e.g. 'QMetry' or 'JIRA'",
        ),
      createdDate: SearchDateSchema.describe(
        "Creation date: one day as 'yyyy-MM-dd', or an inclusive range { from, to } with either or both ends",
      ),
      updatedDate: SearchDateSchema.describe(
        "Last update date, in the same forms as createdDate",
      ),
      attachmentCount: SearchCountSchema.describe(
        "Exact number of attachments",
      ),
      linkedRqCount: SearchCountSchema.describe(
        "Exact number of linked requirements",
      ),
      linkedTcCount: SearchCountSchema.describe(
        "Exact number of linked test cases",
      ),
      linkedTcrCount: SearchCountSchema.describe(
        "Exact number of linked test case runs",
      ),
      isWatcher: z
        .boolean()
        .optional()
        .describe("true = only issues the API key's user watches"),
      customFields: CustomFieldFiltersSchema,
    })
    .optional()
    .describe("Only issues matching every given field are returned."),
  fields: z
    .array(z.string().min(1))
    .min(1)
    .optional()
    .describe(
      "Fields to return for each issue, instead of the default ones (see the tool's output). " +
        `Standard fields: ${ISSUE_FIELDS.join(", ")}. ` +
        "Add a custom field by its name. id and entityKey always come back.",
    ),
});

// Export for Link Issues to Testcase Run tool
export const LinkIssuesToTestcaseRunArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  issueIds: z
    .array(z.union([z.string(), z.number()]))
    .describe("ID of issues to be linked to Testcase Run"),
  tcrId: z.coerce
    .number()
    .describe(
      "ID of Testcase Run to link issues with. CRITICAL: parameter name is 'tcrId' — do NOT use 'tcRunId', 'testCaseRunId', or other variants. Accepts a string or number.",
    ),
});

export const IssueExecutionsArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  linkedAssetId: z.coerce
    .number()
    .describe(
      "Numeric defect ID of the QMetry issue. CRITICAL: parameter name is 'linkedAssetId' — do NOT use 'issueId', 'defectId', 'id', or other variants. " +
        "Accepts a string or number. " +
        "To get this ID, call 'Fetch Defects or Issues' (filter.entityKey) and use data[].id.",
    ),
  start: CommonFields.start,
  page: CommonFields.page,
  limit: CommonFields.limit,
  platformID: z
    .string()
    .optional()
    .describe("Platform ID to filter executions by environment/platform"),
  filter: z
    .string()
    .optional()
    .describe(
      "JSON filter string. Supported fields: tcName (string), linkageLevel (string), executedVersion (string), " +
        "runStatusName (list of status names), platformID (list of numeric IDs), " +
        "executionCreatedByLoginAlias (list of usernames), isTestSuiteArchived (list: [1] active, [0] archived, [1,0] both). " +
        'Example: \'[{"type":"string","value":"login","field":"tcName"}]\'',
    )
    .default("[]"),
});

// Export for Fetch Issues Linked to Execution tool
export const IssuesLinkedToExecutionArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  tsRunID: z.coerce
    .number()
    .describe(
      "Test Suite Run (execution) ID. CRITICAL: for THIS tool the parameter name is 'tsRunID' (capital R) — do NOT use 'tsrunID', 'tsRunId', 'executionId', 'tcRunID', or other variants. " +
        "Accepts a string or number. " +
        "If the user does not give it, get it from the 'Fetch Executions by Test Suite' tool (data[<index>].tsRunID) for the execution matching the user's Test Suite, Release, Cycle and Platform.",
    ),
  start: CommonFields.start,
  page: CommonFields.page,
  limit: CommonFields.limit,
});

// Export for Link Platforms to Test Suite tool
export const LinkPlatformsToTestSuiteArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  qmTsId: z.coerce
    .number()
    .describe(
      "Id of Test Suite (required). CRITICAL: the parameter name is 'qmTsId' — do NOT use 'tsId', 'testSuiteId', 'tsID', or other variants. " +
        "Accepts a string or number. " +
        "To get it: call 'Fetch Test Suites' (filter.entityKey for a key like MAC-TS-12) and use data[].tsID.",
    ),
  qmPlatformId: z.coerce
    .string()
    .describe(
      "Comma-separated Platform IDs (required). CRITICAL: the parameter name is 'qmPlatformId' — do NOT use 'platformId', 'platformID', 'platformIds', or other variants. " +
        "Accepts a number or string. " +
        "To get the qmPlatformId - Call 'Fetch Platforms'. From the response, get value -> data[<index>].platformId",
    ),
});

// Shared by Bulk Update Test Run UDFs and Bulk Update Test Case Execution Status
export const UdfFieldValueSchema = z.object({
  fieldID: z
    .number()
    .int()
    .positive()
    .describe(
      "Numeric ID of the UDF field to update. " +
        "Get this from the UDF field definition in QMetry admin or from the field's metadata.",
    ),
  value: z
    .union([
      z.string(),
      z.number(),
      z.array(z.number().int()),
      z.object({
        parent: z.number().int().describe("Parent item ID for cascading list."),
        child: z.number().int().describe("Child item ID for cascading list."),
      }),
    ])
    .describe(
      "Value to set for this UDF field. Type depends on field type:\n" +
        "STRING: plain string, e.g. 'test value'\n" +
        "NUMBER: number, e.g. 3\n" +
        "DATETIMEPICKER: date string in MM-DD-YYYY format, e.g. '06-20-2026'\n" +
        "LOOKUPLIST (single): numeric item ID, e.g. 5108697\n" +
        "MULTILOOKUPLIST (multi-select): array of item IDs, e.g. [5158524, 5158525]\n" +
        "CASCADINGLIST: object with parent and child IDs, e.g. {parent: 5126498, child: 5126499}",
    ),
  multiSelectAction: z
    .enum(["append", "replace"])
    .optional()
    .default("append")
    .describe(
      "Action for MULTILOOKUPLIST fields only. " +
        "'append' adds the new values to existing selections (default). " +
        "'replace' clears existing selections and sets only the new values. " +
        "Omit or use 'append' if user does not specify — never assume 'replace'.",
    ),
});

// Export for Bulk Update Test Case Execution Status tool
export const BulkUpdateExecutionStatusArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  entityIDs: z.coerce
    .string()
    .describe(
      "Comma-separated IDs of Test Case Runs to update. CRITICAL: the parameter name is 'entityIDs' — do NOT use 'tcRunIDs', 'testCaseRunIds', 'runIds', or other variants. " +
        "Accepts a number or string (e.g., 66095087 or '66095087' for single, '66095069,66095075' for bulk). " +
        "To get the entityIDs - Call API 'Execution/Fetch Testcase Run ID'. From the response, get value -> data[<index>].tcRunID",
    ),
  entityType: z
    .enum(["TCR", "TCSR"])
    .describe(
      "Type of Entity to Execute: 'TCR' (Test Case Run) or 'TCSR' (Test Case Step Run)",
    )
    .default("TCR"),
  qmTsRunId: z.coerce
    .string()
    .describe(
      "Id of Test Suite Run to execute (required). CRITICAL: the parameter name is 'qmTsRunId' — do NOT use 'tsrunID', 'testSuiteRunId', 'tsRunID', or other variants. " +
        "Accepts a number or string. " +
        "To get the qmTsRunId - Call API 'Execution/Fetch Executions'. From the response, get value -> data[<index>].tsRunID",
    ),
  runStatusID: z
    .number()
    .describe(
      "Id of the execution status to set (required). " +
        "To get the runStatusID - Call 'Fetch Execution Statuses' with the same projectKey " +
        "and use the id of the status whose displayName matches (e.g. 'Failed'). " +
        "Common statuses: Pass, Fail, Not Run, Blocked, WIP, etc.",
    ),
  dropID: z
    .union([z.number(), z.string()])
    .optional()
    .describe(
      "Unique identifier of drop/build on which execution is to be performed (optional). " +
        "To get the dropID - Call 'Fetch Builds'. From the response, get value -> data[<index>].buildId",
    ),
  isAutoExecuted: z
    .enum(["0", "1"])
    .optional()
    .describe("Set '1' for automated and '0' for manual Execution Type"),
  isBulkOperation: z
    .boolean()
    .optional()
    .describe(
      "Set true for bulk operations (multiple entityIDs), false for single execution update. " +
        "Default: true if multiple comma-separated entityIDs, false otherwise",
    ),
  comments: z
    .string()
    .optional()
    .describe("Optional comments for the execution status update"),
  username: z
    .string()
    .optional()
    .describe(
      "If Part 11 Compliance is active then required for authentication",
    ),
  password: z
    .string()
    .optional()
    .describe(
      "If Part 11 Compliance is active then required for authentication",
    ),
  qmRunObj: z
    .string()
    .optional()
    .describe("Internal QMetry run object (optional, usually empty string)"),
  type: z
    .enum(["TCR", "TCSR"])
    .optional()
    .describe(
      "Type of Entity - same as entityType (for backwards compatibility)",
    ),
  udfValuesByRun: z
    .record(
      z.string(),
      z.record(
        z.string(),
        UdfFieldValueSchema.extend({
          fieldID: UdfFieldValueSchema.shape.fieldID
            .optional()
            .describe(
              "Optional projectUserFieldID of the Test Run UDF. Auto-filled from Test Run UDF metadata when omitted; if given, it must match the metadata ID for this field name.",
            ),
        }),
      ),
    )
    .optional()
    .describe(
      "Optional Test Run UDF values to set BEFORE the status is updated, keyed per Test Case Run. " +
        "Outer key: tcRunID (must be one of entityIDs). Inner key: UDF field 'name' (e.g. 'test_env' — NOT the 'FLD.' fieldKey). " +
        "Inner value: { value, fieldID?, multiSelectAction? }. " +
        "Use this to fill mandatory Test Run UDFs reported by a MANDATORY_TEST_RUN_UDF_MISSING response. " +
        'Example: { "66095069": { "test_env": { "value": "QA" } }, "66095075": { "test_env": { "value": "UAT" } } }',
    ),
});

/**
 * Import automation results payload schema
 *
 * CRITICAL: File upload is required and must be provided by the user
 * User should upload a valid result file (.json, .xml, or .zip up to 30 MB)
 */
export const ImportAutomationResultsPayloadSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,
  // REQUIRED: File data as base64 string or file path
  file: z
    .string()
    .refine(
      (val) => {
        // Base64 regex: matches typical base64 strings (not perfect, but covers most cases)
        const base64Regex =
          /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
        // File path regex: ends with .json, .xml, or .zip (case-insensitive)
        const filePathRegex = /\.(json|xml|zip)$/i;
        return base64Regex.test(val) || filePathRegex.test(val);
      },
      {
        message:
          "Must be a valid base64 string or a file path ending with .json, .xml, or .zip",
      },
    )
    .describe(
      "Base64 encoded file content or file path. User must upload result file (.json, .xml, .zip up to 30 MB)",
    ),

  // REQUIRED: Original filename with extension
  fileName: z
    .string()
    .describe("Original filename with extension (.json, .xml, or .zip)"),

  // REQUIRED: Entity type (format of result file)
  entityType: EntityTypeEnum.describe(
    "Format of result file: TESTNG, CUCUMBER, JUNIT, HPUFT, QAF, or ROBOT",
  ),

  // OPTIONAL: Automation hierarchy (applies to TestNG and JUnit only)
  automationHierarchy: AutomationHierarchyEnum.optional().describe(
    "TestNG/JUnit hierarchy: 1=Test Case-Test Step, 2=Test Case only, 3=Test Suite-Test Case. Default: 1",
  ),

  // OPTIONAL: Test suite name
  testsuiteName: z
    .string()
    .optional()
    .describe(
      "Custom test suite name. Ignored if automationHierarchy=3 for JUnit or =2 for ROBOT",
    ),

  // OPTIONAL: Test suite ID (reuse existing)
  testsuiteId: z
    .string()
    .optional()
    .describe(
      "Reuse existing Test Suite by ID or Entity Key. Ignored if automationHierarchy=3 for JUnit or =2 for ROBOT",
    ),

  // OPTIONAL: Test suite folder path
  tsFolderPath: z
    .string()
    .optional()
    .describe(
      "Test suite folder path. Creates folder if doesn't exist. Ignored if reusing test suite",
    ),

  // OPTIONAL: Test case folder path
  tcFolderPath: z
    .string()
    .optional()
    .describe(
      "Test case folder path. Creates folder if doesn't exist. Ignored if reusing test case",
    ),

  // OPTIONAL: Platform ID or name
  platformID: z
    .string()
    .optional()
    .describe("Platform ID or Platform Name. Default: 'No Platform'"),

  // OPTIONAL: Project ID or key (overrides header project)
  projectID: z
    .string()
    .optional()
    .describe(
      "Project ID, Project Key, or Project name. Overrides project in header",
    ),

  // OPTIONAL: Release ID or name
  releaseID: z
    .string()
    .optional()
    .describe("Release ID or Release name. Requires projectID if provided"),

  // OPTIONAL: Cycle ID or name
  cycleID: z
    .string()
    .optional()
    .describe(
      "Cycle ID or Cycle name. Requires releaseID and projectID if provided",
    ),

  // OPTIONAL: Build ID or name
  buildID: z
    .string()
    .optional()
    .describe(
      "Build ID (buildId from 'Fetch Builds', as a string) or Build name",
    ),

  // OPTIONAL: Test case fields (JSON format)
  testcase_fields: z
    .string()
    .optional()
    .describe(
      'JSON string with test case system fields and UDFs. Ignored if reusing test case. Example: {"component":["com1"], "priority":"High"}',
    ),

  // OPTIONAL: Test suite fields (JSON format)
  testsuite_fields: z
    .string()
    .optional()
    .describe(
      'JSON string with test suite system fields and UDFs. Ignored if reusing test suite. Example: {"testSuiteState":"Open", "testsuiteOwner":"user"}',
    ),

  // OPTIONAL: Skip warning about summary length
  skipWarning: SkipWarningEnum.optional().describe(
    "0=Fail if summary >255 chars, 1=Truncate summary to 255 chars. Default: 0",
  ),

  // OPTIONAL: Matching requirement for test cases
  is_matching_required: z
    .string()
    .optional()
    .describe(
      "True=Create new TC if summary/steps don't match, False=Reuse linked TC. Default: True",
    ),
});

export const FetchAutomationStatusPayloadSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  requestID: z.coerce
    .number()
    .describe(
      "Numeric request ID from import automation response. CRITICAL: parameter name is 'requestID' — do NOT use 'requestId', 'jobId', or other variants. Accepts a string or number.",
    ),
});

export const AnalyticsQueryArgsSchema = z.object({
  projectKey: CommonFields.projectKeyRequired,

  query: z
    .string()
    .describe(
      "SQL query to execute against QMetry analytics. " +
        "Supports tables like requirements, testcases, testexecutions, testsuites, issues, " +
        "and their relationship tables (requirementtestcase, testexecutionissue, etc.). " +
        "Use JOINs to combine data across entities for custom reporting.",
    ),
  page: z
    .number()
    .optional()
    .describe("Page number for pagination (starts from 0)")
    .default(0),
  filterValue: z
    .array(z.any())
    .optional()
    .describe("Filter values for parameterized queries")
    .default([]),
});
