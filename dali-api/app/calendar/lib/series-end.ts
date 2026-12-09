import { buildRule } from "~/calendar/lib/meeting-occurrences";
import {
  APPLICATION_TZ,
  ymdDayStartUtc,
  ymdFromDate,
  zonedDateTimeLocalToUtc,
  zonedDayEndUtc,
} from "~/lib/timezone";

export type TermLite = { code: string; startDate: string | Date; endDate: string | Date };

export const termYmd = (v: string | Date): string =>
  typeof v === "string" ? v.slice(0, 10) : v.toISOString().slice(0, 10);

export function formatDay(ymd: string, withWeekday = true): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    ...(withWeekday ? { weekday: "short" } : {}),
    month: "short",
    day: "numeric",
  }).format(new Date(`${ymd}T12:00:00Z`));
}

const dayEnd = (ymd: string): Date => {
  const [y, m, d] = ymd.split("-").map(Number);
  return zonedDayEndUtc(y!, m!, d!, APPLICATION_TZ);
};

export function termForStart(terms: TermLite[], startYmd: string): TermLite | null {
  const containing = terms.find((t) => termYmd(t.startDate) <= startYmd && startYmd <= termYmd(t.endDate));
  if (containing) return containing;
  const upcoming = terms
    .filter((t) => termYmd(t.startDate) > startYmd)
    .sort((a, b) => termYmd(a.startDate).localeCompare(termYmd(b.startDate)));
  return upcoming[0] ?? null;
}

export type TermEndHint = { count: number; breakCount: number; lastYmd: string; text: string };

/** `rule` is the repeat rule without an end; the count runs through the term's last day. */
export function termEndHint(input: { rule: string; anchorLocal: string; term: TermLite }): TermEndHint | null {
  const dtstart = zonedDateTimeLocalToUtc(input.anchorLocal, APPLICATION_TZ);
  if (!dtstart) return null;
  const built = buildRule(input.rule, dtstart);
  if (!built) return null;
  const endYmd = termYmd(input.term.endDate);
  const occurrences = built.between(new Date(dtstart.getTime() - 1000), dayEnd(endYmd), true);
  if (occurrences.length === 0) return null;
  const termStart = ymdDayStartUtc(termYmd(input.term.startDate), APPLICATION_TZ);
  const breakCount = termStart ? occurrences.filter((o) => o < termStart).length : 0;
  const lastYmd = ymdFromDate(occurrences[occurrences.length - 1]!, APPLICATION_TZ);
  const count = occurrences.length;
  const parts = [
    `${count} ${count === 1 ? "meeting" : "meetings"}, the last on ${formatDay(lastYmd)}.`,
    `${input.term.code} ends ${formatDay(endYmd, false)}.`,
  ];
  if (breakCount > 0) {
    parts.push(breakCount === 1 ? "The first one falls in the break." : `The first ${breakCount} fall in the break.`);
  }
  return { count, breakCount, lastYmd, text: parts.join(" ") };
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const RRULE_DAY_INDEX: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

const joinList = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

function ruleParts(rule: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of rule.trim().replace(/^RRULE:/i, "").split(";")) {
    const [k, v] = part.split("=");
    if (k && v !== undefined) map.set(k.toUpperCase(), v);
  }
  return map;
}

export const ruleHasEnd = (rule: string): boolean => {
  const parts = ruleParts(rule);
  return parts.has("UNTIL") || parts.has("COUNT");
};

export type Cadence = { label: string; phrase: string };

function weeklyDayNames(parts: Map<string, string>, start: Date): string[] {
  const startDay = new Date(`${ymdFromDate(start, APPLICATION_TZ)}T12:00:00Z`).getUTCDay();
  const days = (parts.get("BYDAY") ?? "")
    .split(",")
    .map((d) => RRULE_DAY_INDEX[d.replace(/^[+-]?\d+/, "").toUpperCase()])
    .filter((d): d is number => d !== undefined)
    .sort((a, b) => a - b);
  return (days.length > 0 ? days : [startDay]).map((d) => WEEKDAYS[d]!);
}

export function weeklyMeetingDays(rule: string, start: Date): string[] | null {
  const parts = ruleParts(rule);
  const interval = Math.max(1, Number(parts.get("INTERVAL") ?? "1") || 1);
  if ((parts.get("FREQ")?.toUpperCase() ?? "WEEKLY") !== "WEEKLY" || interval !== 1) return null;
  return weeklyDayNames(parts, start);
}

export function describeCadence(rule: string, start: Date): Cadence {
  const parts = ruleParts(rule);
  const freq = parts.get("FREQ")?.toUpperCase() ?? "WEEKLY";
  const interval = Math.max(1, Number(parts.get("INTERVAL") ?? "1") || 1);
  if (freq === "WEEKLY") {
    const names = joinList(weeklyDayNames(parts, start));
    return interval === 1
      ? { label: `Weekly on ${names}`, phrase: `every ${names}` }
      : { label: `Every ${interval} weeks on ${names}`, phrase: `every ${interval} weeks on ${names}` };
  }
  const unit = freq === "DAILY" ? "day" : freq === "MONTHLY" ? "month" : "year";
  const adverb = freq === "DAILY" ? "Daily" : freq === "MONTHLY" ? "Monthly" : "Yearly";
  return interval === 1
    ? { label: adverb, phrase: `every ${unit}` }
    : { label: `Every ${interval} ${unit}s`, phrase: `every ${interval} ${unit}s` };
}

export function repeatLine(rule: string, start: Date): string {
  const { label } = describeCadence(rule, start);
  const parts = ruleParts(rule);
  const until = parts.get("UNTIL");
  if (until) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2}))?Z?$/.exec(until);
    if (m) {
      const instant = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)));
      return `${label} · until ${formatDay(ymdFromDate(instant, APPLICATION_TZ), false)}`;
    }
  }
  const count = Number(parts.get("COUNT"));
  if (count > 0) return `${label} · ${count} ${count === 1 ? "meeting" : "meetings"}`;
  return `${label} · no end date`;
}

export type EndNotice = { termCode: string; termEndLabel: string; message: string };

export function endNoticeFor(input: {
  recurrenceRule: string | null;
  selectedAt: Date | null;
  snoozedUntil: Date | null;
  terms: TermLite[];
  now: Date;
  canManage: boolean;
}): EndNotice | null {
  const { recurrenceRule, selectedAt, snoozedUntil, terms, now, canManage } = input;
  if (!canManage || !recurrenceRule || !selectedAt || ruleHasEnd(recurrenceRule)) return null;
  if (snoozedUntil && snoozedUntil > now) return null;
  const term = termForStart(terms, ymdFromDate(selectedAt, APPLICATION_TZ));
  if (!term) return null;
  const endYmd = termYmd(term.endDate);
  if (dayEnd(endYmd) >= now) return null;
  const termEndLabel = formatDay(endYmd, false);
  const { phrase } = describeCadence(recurrenceRule, selectedAt);
  return {
    termCode: term.code,
    termEndLabel,
    message: `${term.code} ended ${termEndLabel}, and this series is still on everyone's calendar ${phrase}.`,
  };
}

const SNOOZE_FALLBACK_MS = 120 * 24 * 60 * 60_000;

export function snoozeUntil(terms: TermLite[], now: Date): Date {
  const next = terms
    .map((t) => dayEnd(termYmd(t.endDate)))
    .filter((end) => end > now)
    .sort((a, b) => a.getTime() - b.getTime())[0];
  return next ?? new Date(now.getTime() + SNOOZE_FALLBACK_MS);
}

export type EndChoice = "term" | "today" | "date";

export function keepThroughFor(
  choice: EndChoice,
  input: { termEndYmd: string | null; todayYmd: string; dateYmd: string | null },
): Date | null {
  const ymd = choice === "term" ? input.termEndYmd : choice === "today" ? input.todayYmd : input.dateYmd;
  return ymd && /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? dayEnd(ymd) : null;
}

export type LockReason = "notes" | "a recording" | "attendance marked";
export type LockedOccurrence = { at: Date; reason: LockReason };

export type SeriesEndPlan = {
  lastBeforeChoice: Date | null;
  bumpedTo: Date | null;
  bumpReason: LockReason | null;
  lastKept: Date | null;
  firstRemoved: Date | null;
};

const LOOKAHEAD_MS = 800 * 24 * 60 * 60_000;

export function planSeriesEnd(input: {
  rule: string;
  start: Date;
  cancelledStarts: Date[];
  keepThrough: Date;
  locked: LockedOccurrence[];
}): SeriesEndPlan | null {
  const built = buildRule(input.rule, input.start);
  if (!built) return null;
  const cancelled = new Set(input.cancelledStarts.map((d) => d.getTime()));
  const from = new Date(input.start.getTime() - 1000);
  const keptThrough = (until: Date) =>
    built.between(from, until, true).filter((d) => !cancelled.has(d.getTime()));

  const lastBeforeChoice = keptThrough(input.keepThrough).at(-1) ?? null;
  const latestLocked = input.locked
    .filter((l) => l.at > input.keepThrough)
    .sort((a, b) => b.at.getTime() - a.at.getTime() || (a.reason === "notes" ? -1 : 1))[0];
  const effective = latestLocked ? latestLocked.at : input.keepThrough;
  const lastKept = keptThrough(effective).at(-1) ?? null;
  const firstRemoved = built.between(effective, new Date(effective.getTime() + LOOKAHEAD_MS), false)[0] ?? null;
  return {
    lastBeforeChoice,
    bumpedTo: latestLocked?.at ?? null,
    bumpReason: latestLocked?.reason ?? null,
    lastKept,
    firstRemoved,
  };
}

export type EndChoicePreview = {
  choice: EndChoice;
  lastLabel: string | null;
  bumpedLabel: string | null;
  bumpReason: string | null;
  nothingToEnd: boolean;
};

export type EndSeriesPreview = {
  title: string;
  isCoreMeeting: boolean;
  repeatLabel: string;
  sinceLabel: string;
  guestCount: number;
  termCode: string | null;
  options: EndChoicePreview[];
};
