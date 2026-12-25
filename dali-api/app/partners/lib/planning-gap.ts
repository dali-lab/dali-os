import type { StatusMeaning } from "~/lib/status-meaning";
import type { ColumnMapping } from "~/projects/lib/slot-roles";

export type PlanningSource = "renewing" | "new";

export type PlanningState =
  | "Continuing"
  | "Undecided"
  | "Accepted"
  | "New"
  | "Interview"
  | "Deciding"
  | "Backlog";

export type PlanningItem = {
  key: string;
  kind: "project" | "application";
  refId: string;
  name: string;
  iconEmoji?: string | null;
  piName?: string | null;
  source: PlanningSource;
  state: PlanningState;
  spotsByDomain: Record<string, number>;
  returning?: boolean;
};

export type PlanningDomain = { id: string; name: string };

export type ReturningPerson = { userId: string; domainIds: string[] };

export type PlanningBreakdownRow = PlanningItem & {
  count: number;
  counted: boolean;
};

export type PlanningDomainRow = {
  domainId: string;
  name: string;
  renewing: number;
  fresh: number;
  spots: number;
  intent: number;
  gap: number;
  items: PlanningBreakdownRow[];
};

export type PlanningGapModel = {
  rows: PlanningDomainRow[];
  empty: PlanningDomainRow[];
  totals: {
    renewing: number;
    fresh: number;
    spots: number;
    intent: number;
    people: number;
    shortfall: number;
    noDomain: number;
  };
};

const POTENTIAL_STATES: ReadonlySet<PlanningState> = new Set(["Undecided", "New", "Interview", "Deciding", "Backlog"]);

export function isPotentialState(state: PlanningState): boolean {
  return POTENTIAL_STATES.has(state);
}

export const PLANNING_STATE_MEANING: Record<PlanningState, StatusMeaning> = {
  Continuing: "done",
  Undecided: "waiting",
  Accepted: "done",
  New: "active",
  Interview: "queued",
  Deciding: "waiting",
  Backlog: "unset",
};

/** The row's state alone: every table that shows it already groups rows under
 *  a Renewing / New heading, so repeating the source here just added noise. */
export function planningStateLabel(item: Pick<PlanningItem, "state" | "returning">): string {
  return item.returning ? `${item.state} (return)` : item.state;
}

export type GapPill = { tone: "bad" | "idle" | "ok"; label: string };

export function gapPill(gap: number): GapPill {
  if (gap > 0) return { tone: "bad", label: `${gap} short` };
  if (gap < 0) return { tone: "ok", label: `${-gap} extra` };
  return { tone: "idle", label: "Even" };
}

export function buildPlanningGap(input: {
  domains: PlanningDomain[];
  items: PlanningItem[];
  returning: ReturningPerson[];
  includePotential: boolean;
  includeBacklog: boolean;
}): PlanningGapModel {
  const { domains, returning, includePotential, includeBacklog } = input;
  const items = input.items.filter((item) => includeBacklog || item.state !== "Backlog");

  const peopleByDomain = new Map<string, Set<string>>();
  const withDomain = new Set<string>();
  const everyone = new Set<string>();
  for (const person of returning) {
    everyone.add(person.userId);
    for (const domainId of person.domainIds) {
      withDomain.add(person.userId);
      const set = peopleByDomain.get(domainId) ?? new Set<string>();
      set.add(person.userId);
      peopleByDomain.set(domainId, set);
    }
  }

  const all: PlanningDomainRow[] = domains.map((domain) => {
    const breakdown: PlanningBreakdownRow[] = items
      .filter((item) => (item.spotsByDomain[domain.id] ?? 0) > 0)
      .map((item) => ({
        ...item,
        count: item.spotsByDomain[domain.id],
        counted: includePotential || !isPotentialState(item.state),
      }))
      .sort(
        (a, b) =>
          Number(a.source === "new") - Number(b.source === "new") ||
          Number(!a.counted) - Number(!b.counted) ||
          a.name.localeCompare(b.name),
      );
    const renewing = sumCounted(breakdown, "renewing");
    const fresh = sumCounted(breakdown, "new");
    const spots = renewing + fresh;
    const intent = peopleByDomain.get(domain.id)?.size ?? 0;
    return {
      domainId: domain.id,
      name: domain.name,
      renewing,
      fresh,
      spots,
      intent,
      gap: spots - intent,
      items: breakdown,
    };
  });

  const rows = all
    .filter((r) => r.spots > 0 || r.intent > 0 || r.items.length > 0)
    .sort((a, b) => b.gap - a.gap || a.name.localeCompare(b.name));
  const empty = all
    .filter((r) => r.spots === 0 && r.intent === 0 && r.items.length === 0)
    .sort((a, b) => a.name.localeCompare(b.name));

  const renewing = rows.reduce((n, r) => n + r.renewing, 0);
  const fresh = rows.reduce((n, r) => n + r.fresh, 0);
  return {
    rows,
    empty,
    totals: {
      renewing,
      fresh,
      spots: renewing + fresh,
      intent: rows.reduce((n, r) => n + r.intent, 0),
      people: withDomain.size,
      shortfall: rows.reduce((n, r) => n + Math.max(r.gap, 0), 0),
      noDomain: everyone.size - withDomain.size,
    },
  };
}

function sumCounted(rows: PlanningBreakdownRow[], source: PlanningSource): number {
  return rows.reduce((n, r) => (r.counted && r.source === source ? n + r.count : n), 0);
}

export type ProjectPlanningInput = {
  id: string;
  name: string;
  iconEmoji?: string | null;
  piName?: string | null;
  termSortKey: number;
  earliestSortKey: number | null;
  inPreviousTerm: boolean;
  decision: boolean | null;
  thisTermSpots: Record<string, number>;
  previousTermSpots: Record<string, number>;
  archived?: boolean;
};

export function hasSpots(item: Pick<PlanningItem, "spotsByDomain">): boolean {
  return Object.values(item.spotsByDomain).some((n) => n > 0);
}

// Spots are not filtered here: an item with none is still part of the term's
// project list, it just contributes nothing to the domain gap.
export function projectToPlanningItem(p: ProjectPlanningInput): PlanningItem | null {
  const placement = placeProject(p);
  if (!placement) return null;
  const item = {
    key: `project:${p.id}`,
    kind: "project" as const,
    refId: p.id,
    name: p.name,
    iconEmoji: p.iconEmoji ?? null,
    piName: p.piName ?? null,
    ...placement,
  };
  return p.archived && !hasSpots(item) ? null : item;
}

function placeProject(p: ProjectPlanningInput): Pick<PlanningItem, "source" | "state" | "spotsByDomain"> | null {
  if (p.earliestSortKey === null || p.earliestSortKey > p.termSortKey) return null;
  if (p.earliestSortKey === p.termSortKey) {
    return { source: "new", state: "Accepted", spotsByDomain: p.thisTermSpots };
  }
  if (p.decision === false) return null;
  if (p.decision === true) {
    return { source: "renewing", state: "Continuing", spotsByDomain: p.thisTermSpots };
  }
  if (hasSpots({ spotsByDomain: p.thisTermSpots })) {
    return { source: "renewing", state: "Undecided", spotsByDomain: p.thisTermSpots };
  }
  return p.inPreviousTerm
    ? { source: "renewing", state: "Undecided", spotsByDomain: p.previousTermSpots }
    : null;
}

// A continuing project keeps its PI until someone sets a new one for a later term.
export function effectivePi<P>(rows: { sortKey: number; pi: P | null }[], termSortKey: number): P | null {
  const latest = rows
    .filter((r) => r.pi !== null && r.sortKey <= termSortKey)
    .sort((a, b) => b.sortKey - a.sortKey)[0];
  return latest?.pi ?? null;
}

export type PlanningProjectRow = PlanningItem & {
  spots: number;
  counted: boolean;
  domains: { domainId: string; name: string; count: number }[];
};

export type PlanningProjectModel = {
  renewing: PlanningProjectRow[];
  fresh: PlanningProjectRow[];
  totals: { renewing: number; fresh: number; spots: number };
};

export function buildPlanningProjects(input: {
  domains: PlanningDomain[];
  items: PlanningItem[];
  listOnlyItems: PlanningItem[];
  includePotential: boolean;
  includeBacklog: boolean;
}): PlanningProjectModel {
  const { domains, items, listOnlyItems, includePotential, includeBacklog } = input;

  const rows = [...items, ...listOnlyItems]
    .filter((item) => includeBacklog || item.state !== "Backlog")
    .map((item): PlanningProjectRow => {
      const spotted = domains
        .map((d) => ({ domainId: d.id, name: d.name, count: item.spotsByDomain[d.id] ?? 0 }))
        .filter((d) => d.count > 0)
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      return {
        ...item,
        spots: spotted.reduce((n, d) => n + d.count, 0),
        counted: includePotential || !isPotentialState(item.state),
        domains: spotted,
      };
    })
    .sort((a, b) => Number(!a.counted) - Number(!b.counted) || a.name.localeCompare(b.name));

  const renewing = rows.filter((r) => r.source === "renewing");
  const fresh = rows.filter((r) => r.source === "new");
  const sum = (group: PlanningProjectRow[]) => group.reduce((n, r) => (r.counted ? n + r.spots : n), 0);
  return {
    renewing,
    fresh,
    totals: { renewing: sum(renewing), fresh: sum(fresh), spots: sum(rows) },
  };
}

export type IntentSetup =
  | { kind: "ready" }
  | { kind: "no-form" }
  | { kind: "unmapped"; submissions: number }
  | { kind: "no-statuses"; submissions: number }
  | { kind: "no-responses" };

// The planning term's own staffing cycle collects its intent, so a status
// column with no term set means this term.
export function intentSetupState(input: {
  bound: boolean;
  mapping: ColumnMapping | null;
  submissions: number;
  replied: number;
}): IntentSetup {
  if (input.replied > 0) return { kind: "ready" };
  if (!input.bound) return { kind: "no-form" };
  const mapped = input.mapping?.entries.some((e) => e.role === "intent-status") ?? false;
  if (!mapped) return { kind: "unmapped", submissions: input.submissions };
  if (input.submissions > 0) return { kind: "no-statuses", submissions: input.submissions };
  return { kind: "no-responses" };
}

// The header for a project popup: a counted or listed row, or a project on a
// maintenance plan (which Planning lists apart and never counts).
export function findPlanningProject(
  projectId: string,
  items: Pick<PlanningItem, "kind" | "refId" | "name" | "iconEmoji">[],
  maintaining: { projectId: string; name: string; iconEmoji: string | null }[],
): { id: string; name: string; iconEmoji: string | null } | null {
  const item = items.find((i) => i.kind === "project" && i.refId === projectId);
  if (item) return { id: item.refId, name: item.name, iconEmoji: item.iconEmoji ?? null };
  const kept = maintaining.find((m) => m.projectId === projectId);
  return kept ? { id: kept.projectId, name: kept.name, iconEmoji: kept.iconEmoji } : null;
}
