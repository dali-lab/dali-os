// Pure helpers for the staffing board. Keeping these in lib/ + unit-tested
// means the route loader/action stay thin and we can iterate on board shape
// without dragging Prisma + React in.

import type { StatusMeaning } from "~/lib/status-meaning";
import type { Level } from "~/lib/level";
export type { Level };

export type Preference = {
  projectId: string;
  domainId: string;
  level: Level;
  preferenceRank: number;
  notes: string | null;
};

// A domain the member is eligible in, with their level there. Sourced from
// DomainEligibility (one row per user+domain). Shown on every card; domainId
// also lets the board infer a non-bidding member's assignment domain.
export type DomainLevel = {
  domainId: string;
  domainName: string;
  level: Level;
};

export type BidField = {
  label: string;
  value: string;
};

export type BoardWaitlistEntry = {
  domainApplicationId: string;
  userId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  photoUrl: string | null;
  domainId: string;
  domainName: string;
  rank: number;
  cycleName: string;
};

export type PossibleHire = {
  entries: Pick<BoardWaitlistEntry, "domainApplicationId" | "domainId" | "domainName" | "rank" | "cycleName">[];
  staleDomainIds: string[];
};

export type MemberInput = {
  userId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  photoUrl: string | null;
  isAdmin: boolean;
  coreTitles: string[];
  preferences: Preference[];
  bidFields: BidField[];
  domainLevels: DomainLevel[];
  // True when the member submitted a project-bids form for this cycle but it
  // produced no usable preference (e.g. the bid projects have no open role in
  // an eligibility domain). They still belong on the board — flagged — so a
  // staffing lead notices, rather than vanishing. Derived in the loader; never
  // set for members whose preferences resolved normally.
  unresolvedBid?: boolean;
  // True when a staffing lead manually placed this member on the board (no bid)
  // via StaffingBoardMember. Drives the card's remove (×) affordance. A member
  // who also bid is sourced from their preferences instead, so this stays false.
  manuallyAdded?: boolean;
  possibleHire?: PossibleHire;
};

export type Assignment = {
  userId: string;
  projectId: string;
  domainId: string;
  level: Level;
  status: "Proposed" | "Confirmed";
};

export type MemberCardModel = {
  userId: string;
  // The column this card sits in: UNASSIGNED or a projectId. A member staffed on
  // multiple projects has one card (with a distinct columnKey) per project, so
  // card identity on the board is (userId, columnKey), not userId alone.
  columnKey: string;
  firstName: string;
  lastName: string;
  email: string | null;
  photoUrl: string | null;
  isAdmin: boolean;
  coreTitles: string[];
  // Every domain the member is eligible in + their level there. Shown as
  // chips on the card regardless of column.
  domainLevels: DomainLevel[];
  // Level to display on the card. For Unassigned, the top-preference level.
  // For an assigned column, the highest assignment level (P3 > P2 > P1) among
  // selected domains — drives the default Mentor badge.
  level: Level | null;
  // Domain ids selected for the live staffing assignment on this project.
  // Empty when Unassigned. Clicking a domain chip toggles membership here.
  assignmentDomainIds: string[];
  // Member's top 3 project preferences in rank order. Always shown on the card.
  // Projects only — the bid's domains are deliberately dropped: a bid submitted
  // against the wrong domain (or none) gets corrected later on the assignment,
  // so the card's domain chips are the source of truth, not the bid. Deduped by
  // (projectId, rank) so a project bid at one rank in several domains is one line.
  topPreferences: { projectId: string; rank: number }[];
  // Mirrors MemberInput.unresolvedBid — the card renders a badge so the member
  // is visibly distinguished from one who simply hasn't been placed yet.
  unresolvedBid: boolean;
  // Mirrors MemberInput.manuallyAdded — drives the card's remove (×) button.
  manuallyAdded: boolean;
  // Set for synthetic external-mentor cards (see ExternalMentor): a non-roster
  // mentor placed on a project column. Rendered distinctly, not draggable, and
  // removed via its placement id rather than board-member APIs.
  isExternalMentor?: boolean;
  externalMentorId?: string;
  possibleHire?: PossibleHire;
};

export const UNASSIGNED = "__unassigned__";

/**
 * A member can hold both a Proposed and a Confirmed StaffingAssignment on the
 * same project in a cycle: dragging after finalize writes a fresh Proposed row
 * without touching the audit-trail Confirmed one. The board (and finalize) treat
 * a member's LIVE assignment(s) on a project as their Proposed rows if any, else
 * Confirmed — so an in-progress re-edit wins over the already-finalized position.
 * Declined rows are audit only and must be filtered out before calling this.
 *
 * A member can be staffed on multiple projects at once (one card per project),
 * so dedup is scoped per (userId, projectId): Proposed wins over Confirmed within
 * a single (user, project), and rows on OTHER projects are never dropped. Within
 * a (user, project), once any Proposed row exists it is the live roster, so
 * leftover Confirmed domains for that project are dropped (re-edit wins).
 */
export function dedupeLiveAssignments<
  T extends { userId: string; projectId: string; status: string; domainId?: string },
>(rows: T[]): T[] {
  const byKey = new Map<string, T>();
  for (const r of rows) {
    const key = `${r.userId}|${r.projectId}|${r.domainId ?? ""}`;
    const existing = byKey.get(key);
    if (!existing || (existing.status === "Confirmed" && r.status === "Proposed")) {
      byKey.set(key, r);
    }
  }
  const collapsed = Array.from(byKey.values());
  const proposedByProject = new Set(
    collapsed
      .filter((r) => r.status === "Proposed")
      .map((r) => `${r.userId}|${r.projectId}`),
  );
  return collapsed.filter(
    (r) =>
      r.status === "Proposed" || !proposedByProject.has(`${r.userId}|${r.projectId}`),
  );
}

// `pending` counts distinct members, not rows: a member assigned in two domains
// who hasn't been finalized is one pending change.
export function projectFinalizeState(
  assignments: Assignment[],
  projectId: string,
): { state: "none" | "unfinalized" | "drifted" | "finalized"; pending: number } {
  const rows = assignments.filter((a) => a.projectId === projectId);
  if (rows.length === 0) return { state: "none", pending: 0 };

  const hasProposed = rows.some((a) => a.status === "Proposed");
  const hasConfirmed = rows.some((a) => a.status === "Confirmed");
  const state: "unfinalized" | "drifted" | "finalized" =
    hasProposed && hasConfirmed ? "drifted" : hasProposed ? "unfinalized" : "finalized";

  const pending = new Set(
    rows.filter((a) => a.status === "Proposed").map((a) => a.userId),
  ).size;

  return { state, pending };
}

/**
 * Build the board's column→cards index from raw data. The output is stable
 * across re-renders: members sort by lastName, firstName; columns are not
 * pre-keyed here (the renderer iterates `projectIds` in display order and
 * looks up each).
 */
export function buildBoard(args: {
  projectIds: string[];
  members: MemberInput[];
  assignments: Assignment[];
  // Manual card-order rows. A row applies only when its columnKey matches the
  // card's resolved column, so a stale order from before a move is ignored.
  // Cards with an applicable row sort first (ascending sortKey); the rest fall
  // back to last-name.
  cardOrder?: { userId: string; columnKey: string; sortKey: number }[];
}): Record<string, MemberCardModel[]> {
  const { projectIds, members, assignments, cardOrder = [] } = args;

  // (columnKey → (userId → sortKey)) for column-scoped lookup.
  const orderByColumn = new Map<string, Map<string, number>>();
  for (const o of cardOrder) {
    let m = orderByColumn.get(o.columnKey);
    if (!m) {
      m = new Map();
      orderByColumn.set(o.columnKey, m);
    }
    m.set(o.userId, o.sortKey);
  }

  const projectSet = new Set(projectIds);
  // userId → (projectId → that project's assignment rows). Rows on a project that
  // isn't a board column (e.g. an archived project a member bid) are ignored here
  // so the card falls back to Unassigned.
  const byUserProject = new Map<string, Map<string, Assignment[]>>();
  for (const a of assignments) {
    if (!projectSet.has(a.projectId)) continue;
    let projects = byUserProject.get(a.userId);
    if (!projects) {
      projects = new Map();
      byUserProject.set(a.userId, projects);
    }
    const list = projects.get(a.projectId) ?? [];
    list.push(a);
    projects.set(a.projectId, list);
  }

  // Initialise columns even when empty so the UI can render placeholders.
  const columns: Record<string, MemberCardModel[]> = { [UNASSIGNED]: [] };
  for (const pid of projectIds) columns[pid] = [];

  for (const m of members) {
    const projects = byUserProject.get(m.userId);
    if (!projects || projects.size === 0) {
      // No live assignment on any board column → sits in the Unassigned pool.
      columns[UNASSIGNED].push(toCard(m, UNASSIGNED, []));
      continue;
    }
    // One card per project the member is staffed on.
    for (const [projectId, rows] of projects) {
      columns[projectId].push(toCard(m, projectId, rows));
    }
  }

  // Order within each column: cards with a manual sortKey lead (ascending),
  // then the rest alphabetically by last, first name. A card whose order was
  // saved in a different column has no entry here (the loader keys order by
  // user, not column), so it just falls into the alphabetical tail — correct,
  // since its old position no longer applies.
  const byName = (a: MemberCardModel, b: MemberCardModel) =>
    a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName);
  for (const key of Object.keys(columns)) {
    const order = orderByColumn.get(key);
    columns[key].sort((a, b) => {
      if (key === UNASSIGNED) {
        const ra = waitlistRank(a);
        const rb = waitlistRank(b);
        if (ra !== rb) return ra - rb;
      }
      const oa = order?.get(a.userId);
      const ob = order?.get(b.userId);
      if (oa != null && ob != null) return oa - ob;
      if (oa != null) return -1;
      if (ob != null) return 1;
      return byName(a, b);
    });
  }

  return columns;
}

// Build the card for a member in one column. `columnAssignments` are that
// column's live rows for the member (empty for the Unassigned pool).
function toCard(
  member: MemberInput,
  columnKey: string,
  columnAssignments: Assignment[],
): MemberCardModel {
  const prefsByProject = new Map(member.preferences.map((p) => [p.projectId, p]));
  const rank = { P1: 1, P2: 2, P3: 3 } as const;

  let level: Level | null;
  if (columnKey === UNASSIGNED) {
    level = topPreference(member.preferences)?.level ?? null;
  } else if (columnAssignments.length > 0) {
    level = columnAssignments.reduce<Level>(
      (best, a) => (rank[a.level] > rank[best] ? a.level : best),
      columnAssignments[0].level,
    );
  } else {
    level = prefsByProject.get(columnKey)?.level ?? null;
  }

  return {
    userId: member.userId,
    columnKey,
    firstName: member.firstName,
    lastName: member.lastName,
    email: member.email,
    photoUrl: member.photoUrl,
    isAdmin: member.isAdmin,
    coreTitles: member.coreTitles,
    domainLevels: member.domainLevels,
    level,
    assignmentDomainIds: columnAssignments.map((a) => a.domainId),
    topPreferences: topPreferences(member.preferences),
    unresolvedBid: member.unresolvedBid ?? false,
    manuallyAdded: member.manuallyAdded ?? false,
    ...(member.possibleHire ? { possibleHire: member.possibleHire } : {}),
  };
}

// Top 3 project picks in rank order, deduped by (projectId, rank) — a member who
// bids the same project at the same rank in several domains gets one entry. The
// 3-item cap counts distinct (project, rank) entries, not raw preference rows.
function topPreferences(prefs: Preference[]): { projectId: string; rank: number }[] {
  const byKey = new Map<string, { projectId: string; rank: number }>();
  for (const p of [...prefs].sort((a, b) => a.preferenceRank - b.preferenceRank)) {
    const key = `${p.projectId}::${p.preferenceRank}`;
    if (!byKey.has(key)) {
      byKey.set(key, { projectId: p.projectId, rank: p.preferenceRank });
    }
  }
  return Array.from(byKey.values()).slice(0, 3);
}

function topPreference(prefs: Preference[]): Preference | null {
  if (prefs.length === 0) return null;
  return prefs.reduce((best, cur) =>
    cur.preferenceRank < best.preferenceRank ? cur : best,
  );
}

/**
 * Resolve which (domainId, level) rows to record when a member is dragged into
 * a project column. Preference order:
 *   1. All of the member's preferences for that project (multi-domain bids →
 *      multi-domain assignment).
 *   2. The member's top-ranked preference overall (fallback when they didn't
 *      bid on this project but a lead is staffing them anyway).
 *   3. DomainEligibility: every eligibility when they have one or more — with
 *      multiple domains the board seeds the first and the lead clicks chips to
 *      add/remove. (Returning null only when there is nothing to infer.)
 */
export function resolveAssignmentDomains(
  member: MemberInput,
  targetProjectId: string,
): { domainId: string; level: Level }[] | null {
  const matching = member.preferences.filter((p) => p.projectId === targetProjectId);
  if (matching.length > 0) {
    const rank = { P1: 1, P2: 2, P3: 3 } as const;
    const byDomain = new Map<string, Level>();
    for (const p of matching) {
      const prev = byDomain.get(p.domainId);
      if (!prev || rank[p.level] > rank[prev]) byDomain.set(p.domainId, p.level);
    }
    return [...byDomain.entries()].map(([domainId, level]) => ({ domainId, level }));
  }
  const top = topPreference(member.preferences);
  if (top) return [{ domainId: top.domainId, level: top.level }];
  if (member.domainLevels.length === 1) {
    const only = member.domainLevels[0];
    return [{ domainId: only.domainId, level: only.level }];
  }
  if (member.domainLevels.length > 1) {
    // Ambiguous: seed with the first eligibility so the card can land on the
    // column; the lead clicks other domain chips to add (or deselect).
    const first = member.domainLevels[0];
    return [{ domainId: first.domainId, level: first.level }];
  }
  return null;
}

/**
 * Does this member belong on the board while it's filtered to one domain?
 *
 * The question the filter answers is "who works in this domain", so the answer
 * comes from DomainEligibility (the member's hired role) — NOT from their bids.
 * A bid's domainId is not a claim about the bidder: bid-validation assigns one
 * per ranked project purely to satisfy the row's unique key, falling back to the
 * project's first declared domain when the member is eligible in none of them.
 * Matching on it meant ranking a project was enough to appear under that
 * project's domain, which with a handful of bids each let nearly everyone
 * through every filter.
 *
 * A live assignment still counts. That one IS a domain decision — a lead put
 * them there — and dropping it would make a real placement vanish from the
 * column it's sitting in.
 */
export function matchesDomainFilter(
  member: MemberInput,
  domainId: string,
  assignedUserIds: ReadonlySet<string>,
): boolean {
  return (
    member.domainLevels.some((d) => d.domainId === domainId) ||
    assignedUserIds.has(member.userId)
  );
}

/**
 * Client-side board search predicate. The board loads every member's full data
 * (name, email, eligibility domains, and the complete Project Bids answers +
 * preference notes), so filtering is a pure in-memory match — no server call.
 *
 * Token-AND, case-insensitive: the query is split on whitespace and EVERY token
 * must appear in at least one searchable field, so "ada design" narrows to Ada
 * in the Design domain. Mirrors the server board-member search's token behaviour.
 *
 * Searchable fields: full name, email, every eligibility domain name, and the
 * full application text (each bid answer's label + value, and every preference
 * note). Role/status labels are deliberately excluded. Empty query matches all.
 */
export function matchesBoardSearch(member: MemberInput, query: string): boolean {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  const haystack: string = [
    `${member.firstName} ${member.lastName}`,
    member.email ?? "",
    ...member.domainLevels.map((d) => d.domainName),
    ...member.bidFields.flatMap((f) => [f.label, f.value]),
    ...member.preferences.map((p) => p.notes ?? ""),
  ]
    .join("\n")
    .toLowerCase();

  return tokens.every((t) => haystack.includes(t));
}

export function projectsInView<P extends { id: string }>(projects: P[], projectId: string | null): P[] {
  if (!projectId) return projects;
  const match = projects.filter((p) => p.id === projectId);
  return match.length > 0 ? match : projects;
}

export function countStaffed(assignments: readonly Pick<Assignment, "userId" | "projectId">[]): Record<string, number> {
  const people = new Map<string, Set<string>>();
  for (const a of assignments) {
    const set = people.get(a.projectId) ?? new Set<string>();
    set.add(a.userId);
    people.set(a.projectId, set);
  }
  return Object.fromEntries([...people].map(([projectId, set]) => [projectId, set.size]));
}

function waitlistRank(card: MemberCardModel): number {
  if (!card.possibleHire) return Number.POSITIVE_INFINITY;
  return Math.min(...card.possibleHire.entries.map((e) => e.rank));
}

export const POSSIBLE_HIRE_LEVEL: Level = "P1";

export function waitlistMember(entries: BoardWaitlistEntry[], staleDomainIds: string[] = []): MemberInput {
  const first = entries[0];
  const sorted = [...entries].sort((a, b) => a.rank - b.rank);
  return {
    userId: first.userId,
    firstName: first.firstName,
    lastName: first.lastName,
    email: first.email,
    photoUrl: first.photoUrl,
    isAdmin: false,
    coreTitles: [],
    preferences: [],
    bidFields: [],
    domainLevels: sorted
      .map((e) => ({ domainId: e.domainId, domainName: e.domainName, level: POSSIBLE_HIRE_LEVEL }))
      .sort((a, b) => a.domainName.localeCompare(b.domainName)),
    possibleHire: {
      entries: sorted.map(({ domainApplicationId, domainId, domainName, rank, cycleName }) => ({
        domainApplicationId,
        domainId,
        domainName,
        rank,
        cycleName,
      })),
      staleDomainIds,
    },
  };
}

export function groupWaitlistByUser(entries: BoardWaitlistEntry[]): Map<string, BoardWaitlistEntry[]> {
  const byUser = new Map<string, BoardWaitlistEntry[]>();
  for (const e of entries) {
    const list = byUser.get(e.userId) ?? [];
    list.push(e);
    byUser.set(e.userId, list);
  }
  return byUser;
}

export function waitlistMembersInView(
  entries: BoardWaitlistEntry[],
  view: { domainId: string | null; query: string; onBoardUserIds: ReadonlySet<string> },
): MemberInput[] {
  const query = view.query.trim();
  if (!view.domainId && !query) return [];
  const out: MemberInput[] = [];
  for (const [userId, list] of groupWaitlistByUser(entries)) {
    if (view.onBoardUserIds.has(userId)) continue;
    const member = waitlistMember(list);
    const inDomain = !!view.domainId && list.some((e) => e.domainId === view.domainId);
    const matched = query ? matchesBoardSearch(member, query) : true;
    if ((view.domainId ? inDomain : true) && matched) out.push(member);
  }
  return out;
}

export function possibleHireNames(
  members: Pick<MemberInput, "userId" | "firstName" | "lastName" | "possibleHire">[],
  assignments: Pick<Assignment, "userId" | "projectId">[],
  projectId: string,
): string[] {
  const onProject = new Set(assignments.filter((a) => a.projectId === projectId).map((a) => a.userId));
  return members
    .filter((m) => m.possibleHire && onProject.has(m.userId))
    .map((m) => `${m.firstName} ${m.lastName}`.trim())
    .sort((a, b) => a.localeCompare(b));
}

type PossibleHirePerson = Pick<MemberInput, "userId" | "firstName" | "lastName" | "possibleHire">;

/** Pass every possible hire, not only the ones the board's search or filter shows. */
export function columnRoster(
  possibleHires: PossibleHirePerson[],
  assignments: Pick<Assignment, "userId" | "projectId">[],
  projectId: string,
): { assigned: number; possibleHires: string[] } {
  const people = [...new Map(possibleHires.map((p) => [p.userId, p])).values()];
  const names = possibleHireNames(people, assignments, projectId);
  return { assigned: (countStaffed(assignments)[projectId] ?? 0) - names.length, possibleHires: names };
}

export function takeOffConfirm(a: {
  name: string;
  projectName: string;
  toProjectName: string | null;
  finalized: boolean;
}): { title: string; description: string; confirmLabel: string; tone: "destructive" } {
  const { name, projectName, toProjectName } = a;
  return {
    title: toProjectName
      ? `Move ${name} from ${projectName} to ${toProjectName}?`
      : `Take ${name} off ${projectName}?`,
    description: a.finalized
      ? `${name} was already finalized on ${projectName}. They come off its roster now. If they were added to its Slack channel, GitHub team or email group, remove them there yourself.`
      : "Their staffing assignment on this project is removed. Other projects they're staffed on are untouched.",
    confirmLabel: toProjectName ? "Move" : "Remove",
    tone: "destructive",
  };
}

export function listNames(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export type FinalizeStatus = {
  label: string;
  dot: StatusMeaning;
  /** Set when a possible hire has to be accepted or removed first. */
  blocked: string | null;
  /** Ticked by default when finalizing several projects. */
  due: boolean;
  finalized: boolean;
};

export function finalizeStatus(
  assignments: Assignment[],
  projectId: string,
  possibleHires: string[],
): FinalizeStatus {
  if (possibleHires.length > 0) {
    const n = possibleHires.length;
    return {
      label: `${n} possible hire${n === 1 ? "" : "s"}`,
      dot: "waiting",
      blocked: `Accept or remove ${listNames(possibleHires)} to finalize`,
      due: false,
      finalized: false,
    };
  }
  const { state, pending } = projectFinalizeState(assignments, projectId);
  if (state === "finalized") {
    return { label: "Finalized", dot: "done", blocked: null, due: false, finalized: true };
  }
  if (state === "drifted") {
    return {
      label: `${pending} change${pending === 1 ? "" : "s"} to finalize`,
      dot: "waiting",
      blocked: null,
      due: true,
      finalized: false,
    };
  }
  return { label: "Not finalized", dot: "unset", blocked: null, due: state === "unfinalized", finalized: false };
}

/** Undo one member's failed save without touching anyone else's rows, which may have changed since. */
export function restoreMemberRows<T extends { userId: string; projectId: string }>(
  current: T[],
  before: T[],
  userId: string,
  projectIds: readonly (string | null)[],
): T[] {
  const affected = (a: T) => a.userId === userId && projectIds.includes(a.projectId);
  return [...current.filter((a) => !affected(a)), ...before.filter(affected)];
}

type OrderRow = { userId: string; columnKey: string; sortKey: number };

export function restoreColumnOrder(
  current: OrderRow[],
  before: OrderRow[],
  userId: string,
  fromColumn: string,
  toColumn: string,
): OrderRow[] {
  const affected = (o: OrderRow) =>
    o.columnKey === toColumn || (o.userId === userId && o.columnKey === fromColumn);
  return [...current.filter((o) => !affected(o)), ...before.filter(affected)];
}
