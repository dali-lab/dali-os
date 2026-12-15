import { buildRule, followingRule, rruleWithUntil } from "~/calendar/lib/meeting-occurrences";

const DAY = 24 * 3_600_000;
const HORIZON_MS = 5 * 365 * DAY;
const SAME_DAY_SLACK_MS = 12 * 3_600_000;

export type SeriesCut = {
  cut: Date;
  newFirst: Date;
  shiftMs: number;
  parentRule: string;
  continuedRule: string;
};

export function planSeriesCut(input: {
  rule: string | null;
  selectedAt: Date | null;
  newRule: string | null;
  seriesStart: Date | null;
  durationMinutes: number;
  newDurationMinutes: number;
  now: Date;
}): SeriesCut | null {
  const { rule, selectedAt, newRule, seriesStart, now } = input;
  if (!rule || !selectedAt || !newRule || !seriesStart) return null;
  const changed =
    seriesStart.getTime() !== selectedAt.getTime() ||
    input.newDurationMinutes !== input.durationMinutes ||
    newRule !== rule;
  if (!changed) return null;

  const built = buildRule(rule, selectedAt);
  if (!built) return null;
  const cut = built.between(now, new Date(now.getTime() + HORIZON_MS), false)[0];
  if (!cut || cut.getTime() === selectedAt.getTime()) return null;

  const parentRule = rruleWithUntil(rule, new Date(cut.getTime() - 1000));
  const continuedRule = followingRule(newRule, selectedAt, cut);
  if (!parentRule || !continuedRule) return null;

  const shifted = new Date(cut.getTime() + (seriesStart.getTime() - selectedAt.getTime()));
  const newFirst = buildRule(continuedRule, shifted)?.between(
    new Date(shifted.getTime() - SAME_DAY_SLACK_MS),
    new Date(shifted.getTime() + HORIZON_MS),
    true,
  )[0];
  if (!newFirst) return null;
  return { cut, newFirst, shiftMs: newFirst.getTime() - cut.getTime(), parentRule, continuedRule };
}
