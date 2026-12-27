import type { StatusMeaning } from "~/lib/status-meaning";
import { PIPELINE_STAGE_LABELS, PIPELINE_STAGE_ORDER, pipelineStageMeaning, type PipelineStage } from "~/hiring/lib/pipeline-stage";
import { matchesAllWords } from "~/lib/person-search";
import { readSortParams, writeSortParams } from "~/lib/sort-params";

// Client-side view state for the Applications list. Lives apart from the
// route module so it can be tested without loading the loader's Prisma client.

export const ENGAGEMENT_FILTERS = [
  { key: "returning", label: "Returning applicant" },
  { key: "emailed", label: "Emailed applications@" },
  { key: "educated", label: "Past DALI education" },
  { key: "attendedEvent", label: "Attended an event" },
] as const;
export type EngagementFilter = (typeof ENGAGEMENT_FILTERS)[number]["key"];

export type ApplicationFilters = {
  domainIds: string[];
  statuses: string[];
  // Every selected signal must hold (AND), so narrowing stays predictable.
  engagement: EngagementFilter[];
  // Application events (help hours, socials) the applicant attended. Any
  // selected event matches (OR): "came to either help hour" is the question.
  eventIds: string[];
  pieIncludesInProgress: boolean;
};

export const APPLICATION_SORT_COLUMNS = [
  { key: "name", label: "Applicant" },
  { key: "domain", label: "Domain" },
  { key: "status", label: "Status" },
  { key: "reviewsIn", label: "Reviews in" },
  { key: "reviewers", label: "Reviewers" },
  { key: "interviewers", label: "Interviewers" },
  { key: "submittedAt", label: "Submitted" },
] as const;
export type ApplicationSortKey = (typeof APPLICATION_SORT_COLUMNS)[number]["key"];
export type ApplicationSort = { key: ApplicationSortKey; dir: "asc" | "desc" };

export const DEFAULT_SORT: ApplicationSort = { key: "name", dir: "asc" };

export function applicationColumns(cycleStatus: string, showPipeline = false) {
  const hidden = new Set<ApplicationSortKey>();
  if (!countsReviews(cycleStatus, showPipeline)) hidden.add("reviewsIn");
  if (cycleStatus !== "UnderReview") {
    hidden.add("reviewers");
    hidden.add("interviewers");
  }
  return APPLICATION_SORT_COLUMNS.filter((c) => !hidden.has(c.key));
}

/** Core and domain leads see how many reviews are in once applications close. */
export function countsReviews(cycleStatus: string, showPipeline: boolean): boolean {
  return showPipeline && cycleStatus !== "Draft" && cycleStatus !== "Open";
}

// Links and remembered views from before one Status filter covered both.
const OLD_STATUS: Record<string, string> = { Draft: "InProgress" };

/** The picked statuses this viewer's list can show. People who don't see stages filter by the application's own status. */
export function knownStatuses(values: readonly string[], showPipeline: boolean): string[] {
  const known: readonly string[] = showPipeline ? PIPELINE_STAGE_ORDER : APPLICATION_STATUSES;
  return [...new Set(values.map((v) => (showPipeline ? (OLD_STATUS[v] ?? v) : v)))].filter((v) => known.includes(v));
}

export const APPLICATION_STATUSES = ["Submitted", "Draft", "Withdrawn"] as const;

const APPLICATION_STATUS_LOOK: Record<string, { label: string; dot: StatusMeaning }> = {
  Submitted: { label: "Submitted", dot: "active" },
  Draft: { label: "Not submitted", dot: "unset" },
  Withdrawn: { label: "Withdrawn", dot: "unset" },
};

/** A status or a stage as the list words it. */
export function applicationStatusLook(status: string): { label: string; dot: StatusMeaning } {
  return (
    APPLICATION_STATUS_LOOK[status] ?? {
      label: PIPELINE_STAGE_LABELS[status as PipelineStage] ?? status,
      dot: pipelineStageMeaning(status),
    }
  );
}

// A remembered sort on a column the current cycle doesn't show falls back to
// the default rather than ordering rows by something invisible.
export function visibleSort(
  sort: ApplicationSort,
  columns: readonly { key: ApplicationSortKey }[],
): ApplicationSort {
  return columns.some((c) => c.key === sort.key) ? sort : DEFAULT_SORT;
}

// The list view lives in the URL: repeated params for multi-picks, `pie=all`
// for the in-progress toggle, and the sort via sort-params.
const LIST_PARAMS = {
  domainIds: "domain",
  statuses: "status",
  engagement: "engagement",
  eventIds: "event",
} as const;

// Ids and stages picked from one cycle's data; they mean nothing in another.
export const CYCLE_SCOPED_PARAMS = ["domain", "status", "stage", "engagement", "event"];

const isEngagement = (v: string): v is EngagementFilter =>
  ENGAGEMENT_FILTERS.some((e) => e.key === v);
const SORT_KEYS = APPLICATION_SORT_COLUMNS.map((c) => c.key);

export function filtersFromParams(params: URLSearchParams): ApplicationFilters {
  return {
    domainIds: params.getAll(LIST_PARAMS.domainIds),
    statuses: [...params.getAll(LIST_PARAMS.statuses), ...params.getAll("stage").filter(Boolean)],
    engagement: params.getAll(LIST_PARAMS.engagement).filter(isEngagement),
    eventIds: params.getAll(LIST_PARAMS.eventIds),
    pieIncludesInProgress: params.get("pie") === "all",
  };
}

export function sortFromParams(params: URLSearchParams): ApplicationSort {
  return readSortParams(params, SORT_KEYS, DEFAULT_SORT);
}

export function writeViewParams(
  prev: URLSearchParams,
  next: Partial<ApplicationFilters> & { sort?: ApplicationSort },
): URLSearchParams {
  let params = new URLSearchParams(prev);
  for (const field of Object.keys(LIST_PARAMS) as (keyof typeof LIST_PARAMS)[]) {
    const values = next[field];
    if (values === undefined) continue;
    params.delete(LIST_PARAMS[field]);
    for (const v of values) params.append(LIST_PARAMS[field], v);
  }
  if (next.statuses !== undefined) params.delete("stage");
  if (next.pieIncludesInProgress !== undefined) {
    if (next.pieIncludesInProgress) params.set("pie", "all");
    else params.delete("pie");
  }
  if (next.sort) params = writeSortParams(params, next.sort, DEFAULT_SORT);
  return params;
}

type SortableApplication = {
  name: string;
  domain: string;
  status: string;
  submittedAt: string | null;
  reviewsIn: string | null;
  reviewers: string | null;
  interviewers: string | null;
};

const STATUS_ORDER: readonly string[] = [
  "Draft",
  "Submitted",
  ...PIPELINE_STAGE_ORDER,
];

// The sort is stable, so ties keep the order the rows arrived in (name, then
// domain). Rows with no value sort last in both directions.
export function sortApplications<T extends SortableApplication>(
  rows: T[],
  { key, dir }: ApplicationSort,
): T[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = a[key];
    const y = b[key];
    if (x === y) return 0;
    if (key === "status") return sign * (STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));
    if (x === null) return 1;
    if (y === null) return -1;
    return sign * x.localeCompare(y, undefined, { numeric: true });
  });
}

export function matchesApplicationQuery(
  row: { name: string; email: string | null },
  query: string,
): boolean {
  return matchesAllWords(`${row.name} ${row.email ?? ""}`, query);
}
