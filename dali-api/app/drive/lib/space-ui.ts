import type { DriveItemCan } from "~/drive/lib/item-can";
import type { CardPreview } from "~/drive/lib/card-preview";
import { formatTimeOnly } from "~/lib/display";
import { firstLetter } from "~/lib/first-letter";
import { formatInTimeZone, ymdFromDate } from "~/lib/timezone";
import type { Audience } from "~/drive/lib/page-audience";

export type SpaceKind = "mine" | "lab" | "core" | "project" | "course";

export type SpaceLink = { id: string; name: string; iconEmoji: string | null };

export type SpacesColumnData = {
  showCore: boolean;
  projects: SpaceLink[];
  allProjectsCount: number;
  courses: SpaceLink[];
  allCoursesCount: number;
  pastCount: number;
};

const TILE_COLORS = [
  "bg-[var(--os-role-amber-fill)] text-[var(--os-role-amber-ink)]",
  "bg-[var(--os-role-teal-fill)] text-[var(--os-role-teal-ink)]",
  "bg-[var(--os-role-violet-fill)] text-[var(--os-role-violet-ink)]",
  "bg-[var(--os-role-pink-fill)] text-[var(--os-role-pink-ink)]",
  "bg-[var(--os-role-blue-fill)] text-[var(--os-role-blue-ink)]",
  "bg-[var(--os-role-green-fill)] text-[var(--os-role-green-ink)]",
  "bg-[var(--os-role-orange-fill)] text-[var(--os-role-orange-ink)]",
  "bg-[var(--os-role-magenta-fill)] text-[var(--os-role-magenta-ink)]",
  "bg-[var(--os-role-slate-fill)] text-[var(--os-role-slate-ink)]",
  "bg-[var(--os-role-cyan-fill)] text-[var(--os-role-cyan-ink)]",
  "bg-[var(--os-role-indigo-fill)] text-[var(--os-role-indigo-ink)]",
  "bg-[var(--os-role-sand-fill)] text-[var(--os-role-sand-ink)]",
] as const;

/** The same fill for the same id every time. */
export function tileColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return TILE_COLORS[hash % TILE_COLORS.length];
}

export function tileLetter(name: string): string {
  return firstLetter(name) || "?";
}

export type SpaceFacts = {
  kind: SpaceKind;
  name: string;
  iconEmoji: string | null;
  startTerm: string | null;
  partnerName: string | null;
  members: Array<{ id: string; name: string; photoUrl: string | null }>;
  memberCount: number;
};

const FIXED_HEADERS: Record<"mine" | "lab" | "core", { title: string; subtitle: string }> = {
  mine: { title: "My Drive", subtitle: "Only you" },
  lab: { title: "Lab", subtitle: "Everyone in the lab" },
  core: { title: "Core", subtitle: "Core and Admin" },
};

export function fixedSpaceHeader(kind: "mine" | "lab" | "core") {
  return FIXED_HEADERS[kind];
}

/** "Project space, started 26F, partner Hanover Parks": only the facts that exist. */
export function spaceSubtitle(facts: Pick<SpaceFacts, "kind" | "startTerm" | "partnerName">): string {
  if (facts.kind === "mine" || facts.kind === "lab" || facts.kind === "core") return FIXED_HEADERS[facts.kind].subtitle;
  const parts = [facts.kind === "project" ? "Project space" : "Course space"];
  if (facts.startTerm) parts.push(`started ${facts.startTerm}`);
  if (facts.partnerName) parts.push(`partner ${facts.partnerName}`);
  return parts.join(", ");
}

export function membersChipLabel(kind: SpaceKind, count: number): string | null {
  if (count === 0) return null;
  if (kind === "project") return `Project team, ${count}`;
  if (kind === "course") return `Course members, ${count}`;
  if (kind === "core") return `Core, ${count}`;
  return null;
}

export function spaceInfoCard(kind: SpaceKind, name: string): string | null {
  if (kind === "project") {
    return `This space belongs to the ${name} project. Everyone on the project team can see what's in it, and people who join the team get access automatically. When the project ends, the space moves to Past and becomes read-only.`;
  }
  if (kind === "course") {
    return `This space belongs to the ${name} course. Everyone in the course can see what's in it, and people who join the course get access automatically. When the course ends, the space moves to Past and becomes read-only.`;
  }
  return null;
}

export type WhoCanSee = { text: string; limited: boolean };

type AudienceInput = Pick<Audience, "kind" | "label" | "count" | "limitedCount"> | undefined;

/** The compact audience line in the item list, from the audience the listing already carries. */
export function whoCanSeeLabel(
  audience: AudienceInput,
  space: SpaceKind,
  opts: { partnerVisible?: boolean | null } = {},
): WhoCanSee {
  if (audience?.kind === "people" && audience.limitedCount !== undefined) {
    const n = audience.limitedCount;
    return { text: `Limited to ${n} ${n === 1 ? "person" : "people"}`, limited: true };
  }
  if (audience?.kind === "public") return { text: audience.label, limited: false };
  if (audience?.kind === "private") {
    return { text: audience.label === "Only you" || space === "mine" ? "Only you" : "Owner only", limited: false };
  }
  if (audience?.kind === "group") return { text: audience.label, limited: false };
  const base =
    space === "project"
      ? "Project team"
      : space === "course"
        ? "Course members"
        : space === "core"
          ? "Core and Admin"
          : space === "mine"
            ? "Only you"
            : "Everyone in the lab";
  if (space === "project" && opts.partnerVisible) return { text: "Project team + partners", limited: false };
  return { text: base, limited: false };
}

export function spaceRowName(item: { type: string; system?: boolean; parentFolderId?: string | null }, space?: SpaceKind): "Project" | "Course" | null {
  if (item.type !== "folder" || item.system !== true || item.parentFolderId !== null) return null;
  return space === "project" ? "Project" : space === "course" ? "Course" : null;
}

export function itemSecondLine(
  item: { type: string; system?: boolean; parentFolderId?: string | null; isNotebook?: boolean; isWhiteboard?: boolean; isSlides?: boolean; itemCount?: number; sizeBytes?: number | null },
  formatSize: (bytes?: number | null) => string,
  space?: SpaceKind,
): string {
  if (item.type === "folder") {
    const n = item.itemCount ?? 0;
    const kind = spaceRowName(item, space) ?? "Folder";
    return `${kind}, ${n} ${n === 1 ? "item" : "items"}`;
  }
  if (item.type === "file") {
    const size = formatSize(item.sizeBytes);
    return size ? `File, ${size}` : "File";
  }
  if (item.type === "form") return "Form";
  if (item.isNotebook) return "Notebook";
  if (item.isWhiteboard) return "Whiteboard";
  if (item.isSlides) return "Slide deck";
  return "Document";
}

// ── Home ────────────────────────────────────────────────────────────────────

export type HomeDoc = { id: string; title: string; href: string };
export type HomeMeeting = {
  id: string;
  title: string;
  startsAt: string;
  space: SpaceLink | null;
  docs: HomeDoc[];
};
export type HomeItemKind = "doc" | "whiteboard" | "slides" | "form" | "folder" | "file";
export type HomeItem = {
  id: string;
  kind: HomeItemKind;
  title: string;
  iconEmoji?: string | null;
  href: string;
  spaceLabel: string;
  at: string;
  contentType?: string | null;
  activity?: HomeActivity;
  responses?: number;
  notebook?: boolean;
  /** Its own content, for its card. */
  preview?: CardPreview;
  /** What its menu needs. */
  place?: HomePlace;
};
export type HomePlace = {
  /** The Drive space that lists it. */
  scope: "mine" | "lab" | "core" | "projects" | "education" | "shared";
  /** The folder it sits in there; a project or course is its own top folder. */
  parentFolderId: string | null;
  can: DriveItemCan;
  favorited: boolean;
};
export type HomeActivity = "edited" | "opened" | "added";
export type HomeSearchRow = HomeItem & { spaceKey: string; ownerId: string | null; ownerName: string | null; snippet: string };
export type HomeData = { meetings: HomeMeeting[]; recents: HomeItem[]; starred: HomeItem[] };

/** "Today, 2:00 PM", "Tomorrow, 9:30 AM", "Wed, 2:00 PM". */
export function meetingWhen(
  startsAt: string | Date,
  timeZone: string,
  now = new Date(),
): { text: string; today: boolean } {
  const time = formatTimeOnly(startsAt, timeZone);
  const day = ymdFromDate(new Date(startsAt), timeZone);
  if (day === ymdFromDate(now, timeZone)) return { text: `Today, ${time}`, today: true };
  if (day === ymdFromDate(new Date(now.getTime() + 86_400_000), timeZone)) return { text: `Tomorrow, ${time}`, today: false };
  return { text: `${formatInTimeZone(startsAt, timeZone, { weekday: "short" })}, ${time}`, today: false };
}

export type HomeSearchFilters = { type: string; space: string; owner: string; modified: string };
export const NO_HOME_FILTERS: HomeSearchFilters = { type: "all", space: "all", owner: "all", modified: "any" };

/** A search needs this many letters; with fewer, only the filters count. */
export const HOME_MIN_QUERY = 2;
export const hasHomeFilter = (filters: HomeSearchFilters) =>
  (Object.keys(NO_HOME_FILTERS) as (keyof HomeSearchFilters)[]).some((key) => filters[key] !== NO_HOME_FILTERS[key]);
export const MODIFIED_DAYS: Record<string, number | null> = { any: null, week: 7, month: 30, year: 365 };

// ── Past ────────────────────────────────────────────────────────────────────

export type PastSpace = {
  id: string;
  kind: "project" | "course";
  name: string;
  iconEmoji: string | null;
  endedTerm: string | null;
  endedSortKey: number;
  mine: boolean;
  members: number;
  items: number;
  scope: string;
};

export type PastGroup = { term: string | null; spaces: PastSpace[] };

/** Newest term first, spaces by name inside it; spaces with no term last. */
export function groupPastByTerm(spaces: PastSpace[]): PastGroup[] {
  const groups = new Map<string | null, PastSpace[]>();
  for (const s of spaces) groups.set(s.endedTerm, [...(groups.get(s.endedTerm) ?? []), s]);
  const sortKeyOf = (term: string | null) => (groups.get(term) ?? [])[0]?.endedSortKey ?? 0;
  return [...groups.entries()]
    .sort(([a], [b]) => sortKeyOf(b) - sortKeyOf(a))
    .map(([term, list]) => ({ term, spaces: [...list].sort((x, y) => x.name.localeCompare(y.name)) }));
}

export function pastRowLine(s: PastSpace): string {
  const role =
    s.kind === "project"
      ? s.mine ? "you were on the team" : null
      : s.mine ? "you took this course" : null;
  const parts = [s.kind === "project" ? "Project" : "Course", ...(role ? [role] : []), `${s.items} ${s.items === 1 ? "item" : "items"}`];
  return parts.join(", ");
}

export function pastMembersLabel(s: Pick<PastSpace, "kind" | "members">): string {
  return `${s.kind === "project" ? "Project team" : "Course members"}, ${s.members}`;
}

export function spaceHref(scope: string, folder: string | null, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams({ scope, ...(folder ? { folder } : {}), ...extra });
  return `/drive?${params}`;
}
