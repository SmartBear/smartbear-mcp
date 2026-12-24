import {
  type BUILD_FIELDS,
  DEFAULT_FILTER,
  DEFAULT_PAGINATION,
  type FilterPayload,
  type PaginationPayload,
  type PLATFORM_FIELDS,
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
    createdDate?: string | { from?: string; to?: string };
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
    projectID?: number;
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
    projectID?: number;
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
    projectID: number;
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
