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
};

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
