import type { BoardSprint } from "~/lib/board-sprints.shared";
import type { ProgressBoardData } from "./types";

export type FlatSprint = BoardSprint & { termId: string; termCode: string };

export function flattenSprints(terms: ProgressBoardData["terms"]): FlatSprint[] {
  return terms
    .filter((t) => t.runs)
    .flatMap((t) => t.sprints.map((s) => ({ ...s, termId: t.id, termCode: t.code })))
    .sort((a, b) => a.startsOn - b.startsOn);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function formatDay(ms: number): string {
  const d = new Date(ms);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function formatWeekdayDay(ms: number): string {
  return `${WEEKDAYS[new Date(ms).getUTCDay()]}, ${formatDay(ms)}`;
}

export function formatRange(startMs: number, endMs: number): string {
  return `${formatDay(startMs)} – ${formatDay(endMs)}`;
}

export function sprintTitle(sprint: Pick<BoardSprint, "number">): string {
  return `Sprint ${sprint.number}`;
}

export function sprintCaption(sprint: BoardSprint, currentStart: number | null, todayMs: number): string {
  const base = `${sprintTitle(sprint)} · ${formatRange(sprint.startsOn, sprint.endsOn)}`;
  if (sprint.startsOn !== currentStart) return base;
  return todayMs < sprint.startsOn ? `${base} · Starts ${formatDay(sprint.startsOn)}` : `${base} · Current`;
}

export function nextSprintAfter(sprints: readonly FlatSprint[], currentStart: number | null, todayMs: number) {
  const from = currentStart ?? todayMs;
  return sprints.find((s) => s.startsOn > from) ?? null;
}

export function sprintSettingsFooter(
  anchor: ProgressBoardData["anchor"],
  next: { startsOn: number } | null,
): string[] {
  const lines: string[] = [];
  lines.push(next ? `Next sprint starts ${formatWeekdayDay(next.startsOn)}.` : "No later sprint is scheduled.");
  lines.push(
    anchor === "Meeting"
      ? "New tasks are due at the next meeting."
      : "New tasks are due on the last day of the sprint.",
  );
  return lines;
}

export const WEEKDAY_OPTIONS = WEEKDAYS.map((_, value) => ({ value: String(value), label: fullWeekday(value) }));

function fullWeekday(i: number): string {
  return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][i]!;
}
