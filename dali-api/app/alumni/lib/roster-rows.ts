import { ROSTER_STAGES, stageCanBeInvited, stageNeedsNewLink, type RosterStage } from "./roster-stage";

export type RosterRow = {
  id: string;
  name: string;
  classYear: number | null;
  city: string | null;
  stage: RosterStage;
  contactEmail: string | null;
  dartmouthOnly: boolean;
  batch: string | null;
  inviteSentAt: string | null;
  inviteUsedAt: string | null;
  inviteExpiresAt: string | null;
  lastActiveAt: string | null;
};

export type RosterFilters = { stage: RosterStage | null; classYear: number | null; query: string };

export const NO_ROSTER_FILTERS: RosterFilters = { stage: null, classYear: null, query: "" };

export type RosterColumn = "stage" | "contact" | "invite" | "lastSignIn";
export const ROSTER_COLUMNS: readonly RosterColumn[] = ["stage", "contact", "invite", "lastSignIn"];
export const ROSTER_COLUMN_LABELS: Record<RosterColumn, string> = {
  stage: "Stage",
  contact: "Contact email",
  invite: "Invite",
  lastSignIn: "Last sign-in",
};

export type RosterSortKey = "name" | RosterColumn;
export type RosterSort = { key: RosterSortKey; dir: "asc" | "desc" };
export const DEFAULT_ROSTER_SORT: RosterSort = { key: "name", dir: "asc" };

export function parseRosterStage(raw: string | null | undefined): RosterStage | null {
  return ROSTER_STAGES.find((s) => s === raw) ?? null;
}

export function parseClassYear(raw: string | null | undefined): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 1900 && n < 2200 ? n : null;
}

export function filterRosterRows(rows: readonly RosterRow[], filters: RosterFilters): RosterRow[] {
  const q = filters.query.trim().toLowerCase();
  return rows.filter((r) => {
    if (filters.stage && r.stage !== filters.stage) return false;
    if (filters.classYear !== null && r.classYear !== filters.classYear) return false;
    if (q && !`${r.name} ${r.contactEmail ?? ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

export function classYearOptions(rows: readonly RosterRow[]): number[] {
  return [...new Set(rows.map((r) => r.classYear).filter((y): y is number => y !== null))].sort((a, b) => b - a);
}

function time(iso: string | null): number | null {
  return iso ? new Date(iso).getTime() : null;
}

function sortValue(r: RosterRow, key: RosterSortKey): string | number | null {
  switch (key) {
    case "name":
      return r.name.toLowerCase();
    case "stage":
      return ROSTER_STAGES.indexOf(r.stage);
    case "contact":
      return r.contactEmail;
    case "invite":
      return time(r.inviteSentAt);
    case "lastSignIn":
      return time(r.lastActiveAt);
  }
}

export function sortRosterRows(rows: readonly RosterRow[], sort: RosterSort): RosterRow[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const av = sortValue(a, sort.key);
    const bv = sortValue(b, sort.key);
    if (av === null && bv === null) return a.name.localeCompare(b.name);
    if (av === null) return 1;
    if (bv === null) return -1;
    const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
    return cmp === 0 ? a.name.localeCompare(b.name) : sign * cmp;
  });
}

export function nextRosterSort(current: RosterSort, key: RosterSortKey): RosterSort {
  return current.key === key ? { key, dir: current.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" };
}

export type SelectionPlan = { invite: string[]; newLink: string[]; skipped: number };

export function planSelection(rows: readonly RosterRow[]): SelectionPlan {
  const invite = rows.filter((r) => stageCanBeInvited(r.stage)).map((r) => r.id);
  const newLink = rows.filter((r) => stageNeedsNewLink(r.stage)).map((r) => r.id);
  return { invite, newLink, skipped: rows.length - invite.length - newLink.length };
}

export function copyableEmails(rows: readonly RosterRow[]): string[] {
  return [...new Set(rows.map((r) => r.contactEmail).filter((e): e is string => !!e))];
}
