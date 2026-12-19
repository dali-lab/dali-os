import { DAY_MS, WEEK_MS, firstWeekdayOnOrAfter, labWeeks, utcDayMs, type LabTermSpan } from "~/lib/lab-weeks.shared";

export const MILESTONE_WEEKS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
export const MILESTONE_KINDS = ["Milestone", "Plan"] as const;
export type MilestoneKind = (typeof MILESTONE_KINDS)[number];

export function isValidWeek(week: unknown): week is number {
  return typeof week === "number" && Number.isInteger(week) && week >= 0 && week <= 10;
}

export function weekRange(term: LabTermSpan, week: number): { startMs: number; endMs: number } {
  const firstMonday = firstWeekdayOnOrAfter(utcDayMs(term.startMs), 1);
  if (week <= 0) return { startMs: firstMonday - WEEK_MS, endMs: firstMonday - DAY_MS };
  const found = labWeeks(term).find((w) => w.week === week);
  if (found) return { startMs: found.startMs, endMs: found.endMs };
  const startMs = firstMonday + (week - 1) * WEEK_MS;
  return { startMs, endMs: startMs + 6 * DAY_MS };
}

export function weekStartMs(term: LabTermSpan, week: number): number {
  return weekRange(term, week).startMs;
}

export function currentTermWeek(todayUtcMs: number, term: LabTermSpan): number | null {
  const today = utcDayMs(todayUtcMs);
  for (let week = 0; week <= 10; week++) {
    const { startMs, endMs } = weekRange(term, week);
    if (today >= startMs && today <= endMs) return week;
  }
  return null;
}

export type SortedTerm = { id: string; sortKey: number };

export function previousTerm<T extends SortedTerm>(term: SortedTerm, terms: T[]): T | null {
  let best: T | null = null;
  for (const t of terms) {
    if (t.sortKey < term.sortKey && (!best || t.sortKey > best.sortKey)) best = t;
  }
  return best;
}

export type PositionedItem = { id: string };

export function renumber<T extends PositionedItem>(items: T[]): { id: string; position: number }[] {
  return items.map((item, position) => ({ id: item.id, position }));
}

export function reorder<T extends PositionedItem>(items: T[], id: string, toIndex: number): T[] {
  const from = items.findIndex((i) => i.id === id);
  if (from === -1) return items;
  const next = items.slice();
  const [moved] = next.splice(from, 1);
  const at = Math.max(0, Math.min(toIndex, next.length));
  next.splice(at, 0, moved);
  return next;
}

export function termLabel(term: { season: string; year: number }): string {
  const names: Record<string, string> = { W: "Winter", S: "Spring", X: "Summer", F: "Fall" };
  return `${names[term.season] ?? term.season} ${String(term.year % 100).padStart(2, "0")}`;
}

export function nextTermLabel(term: { season: string; year: number }): string {
  const order = ["W", "S", "X", "F"];
  const i = order.indexOf(term.season);
  if (i === order.length - 1) return termLabel({ season: "W", year: term.year + 1 });
  return termLabel({ season: order[i + 1], year: term.year });
}

export type MilestoneItem = {
  id: string;
  week: number;
  kind: MilestoneKind;
  title: string;
  notes: string | null;
  position: number;
  showOnProjects: boolean;
  owners: { id: string; name: string }[];
  groups: { id: string; name: string }[];
  projects: { id: string; name: string }[];
  dueOn: string | null;
  notesDoc: unknown[] | null;
  checklist: CoreChecklistItem[];
};

export type ChecklistItem = { id: string; title: string };
export type ProjectChecklistItem = ChecklistItem & { done: boolean };
/** `checkedBy` lists the projects that ticked the item on their timelines. */
export type CoreChecklistItem = ProjectChecklistItem & { checkedBy: string[] };

export type ProjectProgress = { id: string; name: string; done: number; total: number; missing: string[] };

/** Each project the milestone goes to, with how much of the checklist its team has ticked. */
export function projectProgress(
  item: { showOnProjects: boolean; projects: readonly { id: string; name: string }[]; checklist: readonly CoreChecklistItem[] },
  termProjects: readonly { id: string; name: string }[],
): ProjectProgress[] {
  if (item.checklist.length === 0) return [];
  const targets = item.showOnProjects ? termProjects : item.projects;
  return [...targets]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => {
      const missing = item.checklist.filter((c) => !c.checkedBy.includes(p.id)).map((c) => c.title);
      return { id: p.id, name: p.name, done: item.checklist.length - missing.length, total: item.checklist.length, missing };
    });
}

/** Teams tick a project milestone's checklist on their timelines; anything else is ticked on the Core page. */
export function goesToProjects(item: { showOnProjects: boolean; projects: readonly unknown[] }): boolean {
  return item.showOnProjects || item.projects.length > 0;
}
export type ChecklistState = "none" | "open" | "done";

export const MAX_CHECKLIST_TITLE = 200;
export const MAX_CHECKLIST_ITEMS = 30;

export function checklistState(items: readonly { done: boolean }[] | null | undefined): ChecklistState {
  if (!items || items.length === 0) return "none";
  return items.every((i) => i.done) ? "done" : "open";
}

export function checklistProgress(items: readonly { done: boolean }[]): string {
  return `${items.filter((i) => i.done).length} of ${items.length} done`;
}

export const DUE_ON_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDueOn(value: string): boolean {
  if (!DUE_ON_PATTERN.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function notesBlocks(item: Pick<MilestoneItem, "notes" | "notesDoc">): unknown[] {
  if (item.notesDoc && item.notesDoc.length > 0) return item.notesDoc;
  if (!item.notes) return [];
  return item.notes.split("\n").map((line) => ({ type: "paragraph", content: line }));
}

export function itemsFor(items: MilestoneItem[], week: number, kind: MilestoneKind): MilestoneItem[] {
  return items.filter((i) => i.week === week && i.kind === kind);
}

export function weekSummary(items: MilestoneItem[], week: number, maxTitles = 2) {
  const milestones = itemsFor(items, week, "Milestone");
  return {
    titles: milestones.slice(0, maxTitles).map((m) => m.title),
    more: Math.max(0, milestones.length - maxTitles),
    planned: itemsFor(items, week, "Plan").length,
  };
}

export function titleLineClamp(titleCount: number): 2 | 4 {
  return titleCount <= 1 ? 4 : 2;
}

const WEEK_STEP: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

export function stepWeek(week: number, key: string): number | null {
  const first = MILESTONE_WEEKS[0];
  const last = MILESTONE_WEEKS[MILESTONE_WEEKS.length - 1];
  if (key === "Home") return week === first ? null : first;
  if (key === "End") return week === last ? null : last;
  const step = WEEK_STEP[key];
  if (step === undefined) return null;
  const next = week + step;
  return next < first || next > last ? null : next;
}

export type Audience = { ownerIds: string[]; groupIds: string[]; projectIds: string[]; allProjects: boolean };

export const WHOLE_LAB = "lab";
export const ALL_PROJECTS = "all-projects";
const PREFIX = { owner: "user:", group: "group:", project: "project:" } as const;

export const audienceValue = {
  owner: (id: string) => `${PREFIX.owner}${id}`,
  group: (id: string) => `${PREFIX.group}${id}`,
  project: (id: string) => `${PREFIX.project}${id}`,
};

export function isWholeLab(a: Audience): boolean {
  return !a.allProjects && a.ownerIds.length + a.groupIds.length + a.projectIds.length === 0;
}

export function audienceOf(item: Pick<MilestoneItem, "owners" | "groups" | "projects" | "showOnProjects">): Audience {
  return {
    ownerIds: item.owners.map((o) => o.id),
    groupIds: item.groups.map((g) => g.id),
    projectIds: item.projects.map((p) => p.id),
    allProjects: item.showOnProjects,
  };
}

export function audienceValues(a: Audience): string[] {
  if (isWholeLab(a)) return [WHOLE_LAB];
  return [
    ...(a.allProjects ? [ALL_PROJECTS] : []),
    ...a.projectIds.map(audienceValue.project),
    ...a.groupIds.map(audienceValue.group),
    ...a.ownerIds.map(audienceValue.owner),
  ];
}

const strip = (values: string[], prefix: string) =>
  values.filter((v) => v.startsWith(prefix)).map((v) => v.slice(prefix.length));

/** Reads a picker change: Whole lab clears everything, All projects replaces single projects, a single project turns All projects off. */
export function nextAudience(prev: string[], next: string[]): Audience {
  const added = next.find((v) => !prev.includes(v));
  if (added === WHOLE_LAB) return { ownerIds: [], groupIds: [], projectIds: [], allProjects: false };
  let values = next.filter((v) => v !== WHOLE_LAB);
  if (added === ALL_PROJECTS) values = values.filter((v) => !v.startsWith(PREFIX.project));
  if (added?.startsWith(PREFIX.project)) values = values.filter((v) => v !== ALL_PROJECTS);
  return {
    ownerIds: strip(values, PREFIX.owner),
    groupIds: strip(values, PREFIX.group),
    projectIds: strip(values, PREFIX.project),
    allProjects: values.includes(ALL_PROJECTS),
  };
}

export function audienceSummary(a: Audience, names: { owners: string[]; groups: string[]; projects: string[] }): string {
  if (isWholeLab(a)) return "Whole lab";
  const count = (n: number, one: string, many: string, only?: string) => (n === 1 && only ? only : `${n} ${n === 1 ? one : many}`);
  const parts: string[] = [];
  if (a.allProjects) parts.push("All projects");
  if (names.projects.length) parts.push(count(names.projects.length, "project", "projects", names.projects[0]));
  if (names.groups.length) parts.push(count(names.groups.length, "group", "groups", names.groups[0]));
  if (names.owners.length) parts.push(count(names.owners.length, "person", "people", names.owners[0]));
  return parts.join(" · ");
}

const DUE_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDueOn(value: string): string {
  const [, m, d] = value.split("-").map(Number);
  return `Due ${DUE_MONTHS[m - 1]} ${d}`;
}

/** The lab week (0 to 10) a moment falls in, or null outside the term's weeks. */
export function weekOf(term: LabTermSpan, ms: number): number | null {
  for (const w of MILESTONE_WEEKS) {
    const r = weekRange(term, w);
    if (ms >= r.startMs && ms < r.endMs + DAY_MS) return w;
  }
  return null;
}

export type MeetingNoteLink = { id: string; title: string; meetingTitle: string; occurredMs: number; week: number };
