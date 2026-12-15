import { expandOccurrences } from "~/calendar/lib/meeting-occurrences";
import { weeklyMeetingDays } from "~/calendar/lib/series-end";
import { READ_FAILURES_BEFORE_NOTICE } from "~/calendar/lib/google-read-error";
import { UNREACHABLE_OTHER_TEXT, UNREACHABLE_RECONNECT_TEXT } from "~/calendar/lib/google-sync-copy";
import { APPLICATION_TZ, formatInTimeZone } from "~/lib/timezone";

export const UPDATED_WINDOW_MS = 7 * 24 * 3_600_000;

export type ContinuationRow = {
  selectedAt: Date | null;
  recurrenceRule: string | null;
  durationMinutes: number;
  exceptions?: { originalStart: Date; overrideStart: Date | null; overrideDurationMin: number | null; cancelled: boolean }[];
};

export type ContinuationNote = { text: string; linkLabel: string; id: string };

const plain = (s: string) => s.replace(/\s/g, " ");
const dayLabel = (d: Date) => formatInTimeZone(d, APPLICATION_TZ, { month: "short", day: "numeric" });
const clock = (d: Date) => plain(formatInTimeZone(d, APPLICATION_TZ, { hour: "numeric", minute: "2-digit" }));

function joinList(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

type Cadence = { days: string; time: string };

function cadenceOf(row: ContinuationRow): Cadence | null {
  if (!row.selectedAt || !row.recurrenceRule) return null;
  const days = weeklyMeetingDays(row.recurrenceRule, row.selectedAt);
  if (!days) return null;
  return { days: joinList(days.map((d) => `${d}s`)), time: clock(row.selectedAt) };
}

function lastDayBefore(parent: ContinuationRow, cut: Date): Date | null {
  if (!parent.selectedAt) return null;
  const occurrences = expandOccurrences(
    parent,
    parent.exceptions ?? [],
    new Date(parent.selectedAt.getTime() - 24 * 3_600_000),
    cut,
  ).filter((o) => o.start < cut);
  return occurrences.length > 0 ? occurrences[occurrences.length - 1]!.start : parent.selectedAt;
}

export function describeContinuation(args: {
  side: "parent" | "continuation";
  parent: ContinuationRow;
  continuation: ContinuationRow;
  otherId: string;
}): ContinuationNote | null {
  const { side, parent, continuation, otherId } = args;
  const cut = continuation.selectedAt;
  if (!cut) return null;
  const last = lastDayBefore(parent, cut);
  const from = dayLabel(cut);
  const until = last ? dayLabel(last) : null;
  const before = cadenceOf(parent);
  const after = cadenceOf(continuation);
  const changed = before && after && (before.days !== after.days || before.time !== after.time);

  if (side === "parent") {
    return {
      id: otherId,
      linkLabel: "Open series",
      text: changed ? `Moved to ${after.days} at ${after.time} from ${from}.` : `Continues as a new series from ${from}.`,
    };
  }
  return {
    id: otherId,
    linkLabel: "Earlier weeks",
    text:
      changed && until
        ? `Until ${until} this met on ${before.days} at ${before.time}.`
        : until
          ? `Continues an earlier series that ended ${until}.`
          : "Continues an earlier series.",
  };
}

export type UpdateLog = { kind: string; runId: string; after: unknown; createdAt: Date };
export type UpdateSummary = { what: "Time" | "Title" | "Guests" | null; at: Date };

function changedFields(log: UpdateLog): ("Time" | "Title" | "Guests")[] {
  const after = (log.after && typeof log.after === "object" ? log.after : {}) as Record<string, unknown>;
  switch (log.kind) {
    case "restart_in_place":
    case "clear_exception":
      return ["Time"];
    case "exception":
      return after.cancelled === true ? [] : ["Time"];
    case "guests":
      return ["Guests"];
    case "fields":
      return [...("title" in after ? (["Title"] as const) : []), ...("recurrenceRule" in after ? (["Time"] as const) : [])];
    default:
      return [];
  }
}

export function summarizeGoogleUpdate(logs: UpdateLog[], now: Date): UpdateSummary | null {
  const recent = logs
    .filter((l) => now.getTime() - l.createdAt.getTime() <= UPDATED_WINDOW_MS && changedFields(l).length > 0)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const latest = recent[0];
  if (!latest) return null;
  const what = new Set(recent.filter((l) => l.runId === latest.runId).flatMap(changedFields));
  return { what: what.size === 1 ? [...what][0]! : null, at: latest.createdAt };
}

export function unreachableText(args: {
  failures: number;
  canAct: boolean;
  viewerOwnsRevokedLink: boolean;
}): { kind: "reconnect" | "other"; text: string } | null {
  if (!args.canAct || args.failures < READ_FAILURES_BEFORE_NOTICE) return null;
  return args.viewerOwnsRevokedLink
    ? { kind: "reconnect", text: UNREACHABLE_RECONNECT_TEXT }
    : { kind: "other", text: UNREACHABLE_OTHER_TEXT };
}

export function maybeDeletedVisible(row: {
  isOrganizer: boolean;
  status: string;
  flaggedAt: Date | null;
  dismissedAt: Date | null;
}): boolean {
  if (!row.isOrganizer || row.status === "Cancelled" || !row.flaggedAt) return false;
  return !row.dismissedAt || row.flaggedAt > row.dismissedAt;
}

export function maybeDeletedUpdate(current: Date | null, readOk: boolean, flagged: boolean, now: Date): { googleMaybeDeletedAt?: Date | null } {
  if (flagged) return current ? {} : { googleMaybeDeletedAt: now };
  if (readOk && current) return { googleMaybeDeletedAt: null };
  return {};
}
