import type { GoogleEventView } from "~/calendar/lib/google-event-reads.server";
import {
  durationOf,
  exdatesOf,
  normalizeGoogleRule,
  rruleLine,
  unsupportedReason,
} from "~/calendar/lib/google-reconcile-plan";
import { buildRule } from "~/calendar/lib/meeting-occurrences";

export type TrackedSeries = {
  externalEventId: string;
  iCalUID: string | null;
  rule: string;
  start: Date;
  durationMinutes: number;
  organizerEmail: string | null;
  cancelledOccurrences: Date[];
};

export type TrackedSeriesRead = { ok: true; series: TrackedSeries } | { ok: false; reason: string };

const MIN = 60_000;
export const SNAP_TOLERANCE_MS = 36 * 3_600_000;

function cancelledOccurrences(rule: string, start: Date, exdates: Date[]): Date[] {
  const built = buildRule(rule, start);
  if (!built) return [];
  const out = new Map<number, Date>();
  for (const ex of exdates) {
    const hit = built.between(new Date(ex.getTime() - MIN), new Date(ex.getTime() + MIN), true)[0];
    if (hit) out.set(hit.getTime(), hit);
  }
  return [...out.values()].sort((a, b) => a.getTime() - b.getTime());
}

export function trackedSeriesFromMaster(master: GoogleEventView): TrackedSeriesRead {
  if (master.status === "cancelled") return { ok: false, reason: "cancelled" };
  const text = rruleLine(master.recurrence);
  if (!text) return { ok: false, reason: "not_recurring" };
  const unsupported = unsupportedReason(master);
  if (unsupported) return { ok: false, reason: unsupported };
  const duration = durationOf(master);
  if (!master.start || duration === null) return { ok: false, reason: "no_time" };
  const norm = normalizeGoogleRule(text, master.start);
  if (!norm) return { ok: false, reason: "rule_unreadable" };
  return {
    ok: true,
    series: {
      externalEventId: master.id,
      iCalUID: master.iCalUID,
      rule: norm.rule,
      start: master.start,
      durationMinutes: duration,
      organizerEmail: master.organizerEmail,
      cancelledOccurrences: cancelledOccurrences(norm.rule, master.start, exdatesOf(master.recurrence)),
    },
  };
}

export type KeyedRow = { model: string; key: Date };

export type KeyMove = { from: Date; to: Date };

export type KeyMiss = { key: Date; models: string[]; reason: "too_far" | "collision" };

export type TrackedConversionRow = {
  selectedAt: Date | null;
  durationMinutes: number;
  recurrenceRule: string | null;
  googleOrganizerEmail: string | null;
};

export type TrackedConversionPlan =
  | { ok: false; reason: string }
  | {
      ok: true;
      series: TrackedSeries;
      moves: KeyMove[];
      misses: KeyMiss[];
      exceptionsToAdd: Date[];
    };

export function planTrackedConversion(
  row: TrackedConversionRow,
  master: GoogleEventView,
  keyed: KeyedRow[],
  existingExceptions: Date[] = [],
  toleranceMs = SNAP_TOLERANCE_MS,
): TrackedConversionPlan {
  if (row.recurrenceRule) return { ok: false, reason: "already_a_series" };
  const read = trackedSeriesFromMaster(master);
  if (!read.ok) return read;
  const { series } = read;
  const built = buildRule(series.rule, series.start);
  if (!built) return { ok: false, reason: "rule_unreadable" };

  const modelsByKey = new Map<number, string[]>();
  for (const { model, key } of keyed) modelsByKey.set(key.getTime(), [...(modelsByKey.get(key.getTime()) ?? []), model]);
  const taken = new Set(modelsByKey.keys());

  const moves: KeyMove[] = [];
  const misses: KeyMiss[] = [];
  const claimed = new Map<number, number>();
  for (const [ms, models] of [...modelsByKey].sort((a, b) => a[0] - b[0])) {
    const key = new Date(ms);
    const near = built
      .between(new Date(ms - toleranceMs), new Date(ms + toleranceMs), true)
      .sort((a, b) => Math.abs(a.getTime() - ms) - Math.abs(b.getTime() - ms))[0];
    if (!near) {
      misses.push({ key, models: [...new Set(models)], reason: "too_far" });
      continue;
    }
    if (near.getTime() === ms) continue;
    if (taken.has(near.getTime()) || claimed.has(near.getTime())) {
      misses.push({ key, models: [...new Set(models)], reason: "collision" });
      continue;
    }
    claimed.set(near.getTime(), ms);
    moves.push({ from: key, to: near });
  }

  const have = new Set(existingExceptions.map((d) => d.getTime()));
  const movedTo = new Set(moves.map((m) => m.to.getTime()));
  const exceptionsToAdd = series.cancelledOccurrences.filter((d) => !have.has(d.getTime()) && !movedTo.has(d.getTime()));
  return { ok: true, series, moves, misses, exceptionsToAdd };
}
