// Find the best meeting times for a set of participants from their free/busy.
//
// This is the single-meeting counterpart to the MCP `optimize_group_meetings`
// tool (~/lib/meeting-optimizer): that one jointly places SEVERAL meetings so
// people on more than one group aren't double-booked; here there's just one
// meeting (the scheduling grid), so all we need is to rank candidate slots by
// how many participants are free and surface the best distinct options.
//
// It runs client-side on purpose. The scheduling grid already fetches every
// participant's free intervals (/api/calendar/group-availability), so ranking
// needs no extra round-trip and stays perfectly consistent with the grid's
// gradient and the selected-slot "X/N free" badge — same "a known participant's
// free time covers the whole slot" test (see slotIsFree). Only participants
// with a real busy source are passed in; unknown-availability members are
// excluded upstream, exactly as the grid excludes them, so they never inflate a
// slot's count. Pure and framework-free so it can be unit-tested in isolation.

export type MsInterval = { startMs: number; endMs: number };

export type RankedSlot = {
  startMs: number;
  endMs: number;
  /** Known participants free for the whole slot. */
  freeCount: number;
};

/**
 * True iff the union of `free` (sorted ascending by start) covers the whole
 * [startMs, endMs) window. Mirrors the grid's selected-slot coverage walk so a
 * suggested slot's count matches what the user sees once it's applied: advance
 * a cursor through the intervals, bailing the moment a gap opens before the
 * cursor reaches the slot end.
 */
export function slotIsFree(free: MsInterval[], startMs: number, endMs: number): boolean {
  let cursor = startMs;
  for (const iv of free) {
    if (iv.endMs <= cursor) continue;
    if (iv.startMs > cursor) break; // a gap opens before coverage is continuous
    cursor = Math.max(cursor, iv.endMs);
    if (cursor >= endMs) break;
  }
  return cursor >= endMs;
}

/**
 * Business-hours grid of candidate meeting slots across the given local days.
 * `dayMinuteMs[i](minute)` is the epoch ms of that wall-clock minute on grid day
 * i, so a day with a clock change keeps its hours; starts step every
 * `stepMinutes` within [bandStartHour, bandEndHour) and a meeting must end
 * within the band. The band keeps "optimal" to sensible daytime/evening hours —
 * without it a 3am slot where everyone's calendar is empty would rank as
 * "everyone free".
 *
 * Slots that start before `minStartMs` are skipped, so when the grid is showing
 * the current week the ranking never suggests a time that's already past (pass
 * `Date.now()`). Defaults to 0 (no cut-off) for future weeks and unit tests.
 */
export function candidateSlots(
  dayMinuteMs: ((minute: number) => number)[],
  bandStartHour: number,
  bandEndHour: number,
  stepMinutes: number,
  durationMinutes: number,
  minStartMs = 0,
): MsInterval[] {
  const out: MsInterval[] = [];
  const durMs = durationMinutes * 60_000;
  const firstStartMin = bandStartHour * 60;
  const lastStartMin = bandEndHour * 60 - durationMinutes; // must end by band end
  for (const atMinute of dayMinuteMs) {
    for (let min = firstStartMin; min <= lastStartMin; min += stepMinutes) {
      const startMs = atMinute(min);
      if (startMs < minStartMs) continue; // never suggest a time in the past
      out.push({ startMs, endMs: startMs + durMs });
    }
  }
  return out;
}

/**
 * Rank candidate slots by how many known participants are free for the whole
 * slot (desc), earliest first on ties, keeping one per day. When only one day
 * has any, its slots that don't overlap are kept instead.
 */
export function rankSlots(
  candidates: MsInterval[],
  perUserFree: MsInterval[][],
  maxResults: number,
  dayOf: (startMs: number) => number = () => 0,
): RankedSlot[] {
  const scored: RankedSlot[] = [];
  for (const c of candidates) {
    let freeCount = 0;
    for (const free of perUserFree) {
      if (slotIsFree(free, c.startMs, c.endMs)) freeCount++;
    }
    if (freeCount > 0) scored.push({ startMs: c.startMs, endMs: c.endMs, freeCount });
  }
  scored.sort((a, b) => b.freeCount - a.freeCount || a.startMs - b.startMs);
  const oneDay = new Set(scored.map((s) => dayOf(s.startMs))).size === 1;

  const kept: RankedSlot[] = [];
  for (const s of scored) {
    if (kept.length >= maxResults) break;
    const clashes = (k: RankedSlot) =>
      oneDay ? s.startMs < k.endMs && k.startMs < s.endMs : dayOf(k.startMs) === dayOf(s.startMs);
    if (!kept.some(clashes)) kept.push(s);
  }
  return kept;
}

/** Build candidate slots over the days/band and return the best distinct ones. */
export function findOptimalSlots(opts: {
  dayMinuteMs: ((minute: number) => number)[];
  perUserFree: MsInterval[][];
  bandStartHour: number;
  bandEndHour: number;
  stepMinutes: number;
  durationMinutes: number;
  maxResults: number;
  /** Drop slots starting before this (pass Date.now() to hide past times). */
  minStartMs?: number;
}): RankedSlot[] {
  const candidates = candidateSlots(
    opts.dayMinuteMs,
    opts.bandStartHour,
    opts.bandEndHour,
    opts.stepMinutes,
    opts.durationMinutes,
    opts.minStartMs ?? 0,
  );
  const dayStarts = opts.dayMinuteMs.map((atMinute) => atMinute(0));
  return rankSlots(candidates, opts.perUserFree, opts.maxResults, (startMs) =>
    dayStarts.filter((dayStart) => dayStart <= startMs).length,
  );
}
