import type { StatusMeaning } from "~/lib/status-meaning";
import type { Slot } from "./form-slots";

export type TermFormSlot = Slot;
export type TermFormStateName = "not-open" | "scheduled" | "open" | "closed";

export type CopyRow = {
  slot: Slot;
  term: { id: string; code: string } | null;
  termStarted: boolean;
  state: TermFormStateName;
  stillOpen: boolean;
  binding: { opensAt: string | null; closesAt: string | null; openedAt: string | null; closedAt: string | null } | null;
  counts: {
    responded: number;
    expected: number | null;
    levelUp: { decided: number; pending: number; unmapped: number } | null;
  } | null;
};

export const TERM_FORM_SLOT_ORDER: TermFormSlot[] = ["intent-to-work", "level-up", "project-bids"];

export const TERM_SLOT_CONFIG: Record<
  TermFormSlot,
  { label: string; emptyLabel: string; countNoun: string; hasMissing: boolean }
> = {
  "intent-to-work": { label: "Intent to work", emptyLabel: "intent", countNoun: "Responses", hasMissing: true },
  "level-up": { label: "Level up", emptyLabel: "Level Up", countNoun: "Requests", hasMissing: false },
  "project-bids": { label: "Project bids", emptyLabel: "bid", countNoun: "Responses", hasMissing: true },
};

export const isTermFormSlot = (value: string): value is TermFormSlot => value in TERM_SLOT_CONFIG;

const SEASONS: Record<string, string> = { W: "Winter", S: "Spring", X: "Summer", F: "Fall" };

/** "27W" reads as "Winter 2027". Anything else is shown as given. */
export function termLabel(code: string): string {
  const m = /^(\d{2})([WSXF])$/.exec(code);
  return m ? `${SEASONS[m[2]]} 20${m[1]}` : code;
}

export function seasonName(code: string): string {
  const m = /^(\d{2})([WSXF])$/.exec(code);
  return m ? SEASONS[m[2]].toLowerCase() : code;
}

export function shortDate(iso: string, timeZone?: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone });
}

export function longDate(iso: string, timeZone?: string): string {
  return new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone });
}

export function termFormHref(slot: Slot, termId?: string | null, extra?: Record<string, string>): string {
  const params = new URLSearchParams();
  if (termId) params.set("term", termId);
  for (const [k, v] of Object.entries(extra ?? {})) params.set(k, v);
  const qs = params.toString();
  return `/core/term-forms/${slot}${qs ? `?${qs}` : ""}`;
}

/** Where a slot's board lives: the Term forms page with the flag on, the old page otherwise. */
export function slotBoardPath(slot: Slot, termFormsOn: boolean): string {
  return termFormsOn ? `/core/term-forms/${slot}` : `/core/${slot}`;
}

export function slotBoardHref(slot: Slot, termFormsOn: boolean, query?: URLSearchParams | string): string {
  const qs = query ? query.toString() : "";
  return `${slotBoardPath(slot, termFormsOn)}${qs ? `?${qs}` : ""}`;
}

export function rowDetail(row: CopyRow, opts: { reusesFrom?: string | null } = {}): string {
  if (!row.term) return "Next term isn't set up yet";
  const base = `For ${termLabel(row.term.code)}`;
  const b = row.binding;
  if (row.state === "closed") return `${base} · ${b?.closedAt ? `Closed ${shortDate(b.closedAt)}` : "Closed"}`;
  if (row.state === "scheduled") return `${base} · ${b?.opensAt ? `Opens ${shortDate(b.opensAt)}` : "Opens soon"}`;
  if (row.state === "open") {
    if (row.stillOpen) return `${base} · Still open, no close date`;
    return `${base} · ${b?.closesAt ? `Open until ${shortDate(b.closesAt)}` : "Open, no close date"}`;
  }
  return opts.reusesFrom ? `${base} · Reuses the ${opts.reusesFrom} form` : base;
}

export function rowChip(row: CopyRow): { label: string; tone: StatusMeaning } {
  if (row.state === "closed") return { label: "Closed", tone: "unset" };
  if (row.state === "open") return { label: "Open", tone: "done" };
  if (row.state === "scheduled") return { label: "Scheduled", tone: "queued" };
  return { label: "Not open", tone: "unset" };
}

export function rowProgress(row: CopyRow): { text: string; pct: number | null } {
  const c = row.counts;
  if (!row.binding || !c) return { text: "Not open yet", pct: null };
  if (c.levelUp) {
    const total = c.responded;
    return {
      text: total === 0 ? "No requests yet" : `${c.levelUp.decided} of ${total} decided`,
      pct: total === 0 ? null : Math.round((c.levelUp.decided / total) * 100),
    };
  }
  if (c.expected === null) return { text: `${c.responded} responded`, pct: null };
  if (c.responded > c.expected) return { text: `${c.responded} responded · ${c.expected} expected`, pct: 100 };
  return {
    text: `${c.responded} of ${c.expected} responded`,
    pct: c.expected === 0 ? null : Math.round((c.responded / c.expected) * 100),
  };
}

export type RowAction =
  | { kind: "open"; label: string; primary: boolean }
  | { kind: "close"; label: string; primary: false }
  | { kind: "link"; label: string; primary: false }
  | null;

/** One action per row. Only the first not-open form gets the primary button,
 *  and only while nothing before it is still open or scheduled. */
export function rowActions(rows: CopyRow[]): RowAction[] {
  let primaryTaken = false;
  let earlierLive = false;
  return rows.map((row) => {
    const live = row.state === "open" || row.state === "scheduled";
    let action: RowAction;
    if (!row.term) action = null;
    else if (row.state === "not-open") {
      const primary = !primaryTaken && !earlierLive;
      primaryTaken = true;
      action = { kind: "open", label: `Open for ${seasonName(row.term.code)}`, primary };
    } else if (row.state === "open" && row.stillOpen) {
      action = { kind: "close", label: "Close", primary: false };
    } else if (row.state === "scheduled") {
      action = { kind: "link", label: "Form", primary: false };
    } else {
      action = { kind: "link", label: TERM_SLOT_CONFIG[row.slot].countNoun, primary: false };
    }
    if (live) earlierLive = true;
    return action;
  });
}

export const PAST_TERM_LOCKED = "Only the newest term's form can be changed.";

export function formsSummary(rows: CopyRow[]): string {
  const open = rows.filter((r) => r.state === "open").length;
  if (open > 0) return `${open} open`;
  const closed = rows.filter((r) => r.state === "closed").length;
  return `${closed} of ${rows.length} closed`;
}

export function pageSubtitle(
  row: CopyRow,
  formName: string | null,
): string {
  const b = row.binding;
  if (!b || !formName) return "";
  const parts: string[] = [];
  if (b.openedAt) parts.push(`Opened ${shortDate(b.openedAt)}`);
  if (row.state === "closed" && b.closedAt) parts.push(`closed ${shortDate(b.closedAt)}`);
  else if (row.state === "open") parts.push(b.closesAt ? `closes ${shortDate(b.closesAt)}` : "no close date");
  else if (row.state === "scheduled" && b.opensAt) parts.push(`opens ${shortDate(b.opensAt)}`);
  const dates = parts.join(", ");
  const text = dates ? dates.charAt(0).toUpperCase() + dates.slice(1) : "";
  return text ? `${formName} · ${text}` : formName;
}

export function pickerCount(c: { responded: number; expected: number | null; levelUp: { decided: number } | null }): string {
  if (c.levelUp) return `${c.responded} ${c.responded === 1 ? "request" : "requests"}`;
  return c.expected === null ? `${c.responded}` : `${c.responded} of ${c.expected}`;
}

export const toast = {
  open: (label: string, closesAtIso: string | null, scheduledIso: string | null) =>
    scheduledIso
      ? `${label} opens ${longDate(scheduledIso)}.`
      : closesAtIso
        ? `${label} is open until ${longDate(closesAtIso)}.`
        : `${label} is open.`,
  closed: (label: string) => `${label} is closed.`,
  reminded: (n: number) => `Reminder sent to ${n} ${n === 1 ? "person" : "people"}.`,
  dismissed: (name: string) => `Dismissed ${name}'s request.`,
};

export function nameList(names: string[]): string {
  if (names.length <= 3) {
    if (names.length <= 1) return names[0] ?? "";
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  }
  const rest = names.length - 3;
  return `${names.slice(0, 3).join(", ")} and ${rest} ${rest === 1 ? "other" : "others"}`;
}

export function dayBefore(iso: string): string {
  return new Date(new Date(iso).getTime() - 24 * 60 * 60_000).toISOString();
}

/** Local date ("2026-11-21") and time ("23:59") parts to an ISO instant; empty date means no date. */
export function combineLocal(date: string, time: string): string | null {
  if (!date) return null;
  const d = new Date(`${date}T${time || "00:00"}:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function splitLocal(iso: string | null, fallbackTime: string): { date: string; time: string } {
  if (!iso) return { date: "", time: fallbackTime };
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
    time: `${p(d.getHours())}:${p(d.getMinutes())}`,
  };
}

export function changeFormWarning(responded: number, formName: string): string {
  const who = responded === 1 ? "1 member already responded. Their answers stay" : `${responded} members already responded. Their answers stay`;
  return `${who} under ${formName}'s questions. Members who haven't responded get the new form.`;
}

export function lockMissingNote(missing: number | null): string | null {
  if (!missing) return null;
  return missing === 1 ? "1 member hasn't responded yet." : `${missing} members haven't responded yet.`;
}

export function undoOpeningDescription(formName: string): string {
  return `Nobody has responded yet. ${formName} goes back to not open and leaves members' Paperwork. You can open it again later.`;
}

const LOCK_WHO: Record<string, string> = {
  Group: "everyone active",
  Members: "returning members",
  NewMembers: "new members",
  Mentors: "mentors",
};

export function lockPillLabel(gateAudience: string | null): string | null {
  const who = gateAudience ? LOCK_WHO[gateAudience] : undefined;
  return who ? `Required for ${who}` : null;
}
