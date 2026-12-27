export type HistoryEvent = {
  key: string;
  /** ISO date, or null when only the term is known. */
  date: string | null;
  /** The date is a calendar day (a term's first day), not a moment. */
  isDay?: boolean;
  verb: string;
  title: string;
  meta: string;
  /** Project events: the level, kept apart so an inline level editor can stand in for it. */
  level?: string;
  /** Joining a project or the lab reads heavier than courses. */
  strong: boolean;
  /** Project events: the assignment, so Core can change its level inline. */
  assignmentId?: string;
  href?: string;
};

export type HistoryTerm = { code: string; sortKey: number; startDate: string; endDate: string };

export type HistoryGroup = { termCode: string; events: HistoryEvent[] };

/** Heading for events that fall before the first term, or have no date yet. */
export const NO_TERM = "Other";

type Placed = HistoryEvent & { termCode?: string };

/** The term a date falls in, or the last one that started before it. */
export function termForDate(date: string, terms: HistoryTerm[]): HistoryTerm | null {
  const t = new Date(date).getTime();
  const sorted = [...terms].sort((a, b) => a.sortKey - b.sortKey);
  let hit: HistoryTerm | null = null;
  for (const term of sorted) {
    if (new Date(term.startDate).getTime() <= t) hit = term;
  }
  return hit;
}

/** Newest term first; within a term, newest dated event first, undated last. */
export function groupHistory(events: Placed[], terms: HistoryTerm[]): HistoryGroup[] {
  const sortKey = new Map(terms.map((t) => [t.code, t.sortKey]));
  const groups = new Map<string, HistoryEvent[]>();
  for (const e of events) {
    const code = e.termCode ?? (e.date ? termForDate(e.date, terms)?.code : undefined) ?? NO_TERM;
    const { termCode: _ignored, ...event } = e;
    groups.set(code, [...(groups.get(code) ?? []), event]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (sortKey.get(b) ?? 0) - (sortKey.get(a) ?? 0))
    .map(([termCode, list]) => ({
      termCode,
      events: list.sort((a, b) => {
        if (a.date && b.date) return b.date.localeCompare(a.date);
        return a.date ? -1 : b.date ? 1 : 0;
      }),
    }));
}
