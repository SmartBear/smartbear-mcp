import {
  type BUILD_FIELDS,
  type CYCLE_FIELDS,
  DEFAULT_FILTER,
  DEFAULT_PAGINATION,
  type FilterPayload,
  type PaginationPayload,
  type PLATFORM_FIELDS,
  type RELEASE_FIELDS,
} from "./common";

export interface FetchProjectsPayload extends PaginationPayload, FilterPayload {
  params: {
    showArchive: boolean;
  };
}

export const DEFAULT_FETCH_PROJECTS_PAYLOAD = {
  ...DEFAULT_PAGINATION,
  ...DEFAULT_FILTER,
  params: {
    showArchive: false,
  },
};

type SortDirection = "ASC" | "DESC";

/** One day as yyyy-MM-dd, or an inclusive range open at either end. */
type SearchDate = string | { from?: string; to?: string };

export interface FetchReleasesPayload {
  limit?: number;
  /** Cursor from `pagination.next`; it already carries filter, sort and fields. */
  next?: string;
  filter?: {
    releaseId?: number[];
    name?: string;
    description?: string;
    cycleCount?: number;
    isArchived?: boolean;
    isDefault?: boolean;
    createdDate?: SearchDate;
    startDate?: SearchDate;
    completionDate?: SearchDate;
  };
  /** One field only. */
  sort?: { releaseId?: SortDirection; name?: SortDirection };
  fields?: (typeof RELEASE_FIELDS)[number][];
}

export const DEFAULT_FETCH_RELEASES_PAYLOAD: FetchReleasesPayload = {
  limit: DEFAULT_PAGINATION.limit,
};

/** The body of `cycle/search`. */
export interface CycleSearchPayload {
  releaseId?: number | number[];
  limit?: number;
  /** Cursor from `pagination.next`; it already carries the releases, filter, sort and fields. */
  next?: string;
  filter?: {
    cycleId?: number[];
    name?: string;
    description?: string;
    isArchived?: boolean;
    isDefault?: boolean;
    createdDate?: SearchDate;
    startDate?: SearchDate;
    completionDate?: SearchDate;
  };
  /** One field only. */
  sort?: { cycleId?: SortDirection; name?: SortDirection };
  fields?: (typeof CYCLE_FIELDS)[number][];
}

export interface FetchCyclesPayload extends CycleSearchPayload {
  /** Resolved to release IDs by this server; never sent to `cycle/search`. */
  releaseName?: string;
}

/**
 * QMetry's own default is cycleId and name only. The release is added because
 * the tools that take a cycle need its release ID too.
 */
export const DEFAULT_CYCLE_FIELDS: NonNullable<CycleSearchPayload["fields"]> = [
  "cycleId",
  "name",
  "releaseId",
  "associatedRelease",
];

export interface FetchBuildsPayload {
  limit?: number;
  /** Cursor from `pagination.next`; it already carries filter, sort and fields. */
  next?: string;
  filter?: {
    name?: string;
    isArchived?: boolean;
    cycleCount?: number;
    releaseCount?: number;
    associatedReleaseNames?: string;
    defaultCycleNames?: string;
    defaultReleaseNames?: string;
    defaultReleaseCycles?: string;
  };
  sort?: { name: SortDirection };
  fields?: (typeof BUILD_FIELDS)[number][];
}

/** No default sort: the API returns newest first and rejects a sort by buildId. */
export const DEFAULT_FETCH_BUILD_PAYLOAD: FetchBuildsPayload = {
  limit: DEFAULT_PAGINATION.limit,
};

export interface FetchPlatformsPayload {
  limit?: number;
  /** Cursor from `pagination.next`; it already carries filter, sort and fields. */
  next?: string;
  filter?: {
    platformId?: number;
    name?: string;
    createdBy?: string;
    platformAttributes?: string;
    isArchived?: boolean;
    createdDate?: SearchDate;
  };
  /** One field only. */
  sort?: { platformId?: SortDirection; name?: SortDirection };
  fields?: (typeof PLATFORM_FIELDS)[number][];
}

export const DEFAULT_FETCH_PLATFORMS_PAYLOAD: FetchPlatformsPayload = {
  limit: DEFAULT_PAGINATION.limit,
  sort: { platformId: "DESC" },
};

export interface CreateReleasePayload {
  release: {
    name: string;
    description?: string;
    startDate?: string;
    targetDate?: string;
    projectID?: number; // filled by the server from projectKey (PROJECT_ID_FIELD)
  };
  cycle?: {
    name: string;
    isLocked?: boolean;
    isArchived?: boolean;
  };
}

export const DEFAULT_CREATE_RELEASE_PAYLOAD: Partial<CreateReleasePayload> = {
  release: {
    name: "Default Release",
  },
  cycle: {
    name: "Default Cycle",
  },
};

export interface CreateCyclePayload {
  cycle: {
    name: string;
    startDate?: string;
    targetDate?: string;
    projectID?: number; // filled by the server from projectKey (PROJECT_ID_FIELD)
    releaseID: number;
  };
}

export const DEFAULT_CREATE_CYCLE_PAYLOAD: {
  cycle?: Partial<CreateCyclePayload["cycle"]>;
} = {
  cycle: {
    name: "Default Cycle",
  },
};

export interface UpdateReleasePayload {
  release: {
    projectID: number; // filled by the server from projectKey (PROJECT_ID_FIELD)
    releaseID: number;
    name?: string;
    description?: string;
    startDate?: string;
    targetDate?: string;
  };
}

export interface UpdateCyclePayload {
  cycle: {
    name?: string;
    startDate?: string;
    targetDate?: string;
    buildID: number;
    releaseID: number;
  };
}
