import type { BoardSprint } from "~/lib/board-sprints.shared";
import { DAY_MS, utcDayMs } from "~/lib/lab-weeks.shared";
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
  const title = sprintTitle(sprint);
  const isCurrent = sprint.startsOn === currentStart;
  if (isCurrent && todayMs < sprint.startsOn) return `${title} · Starts ${formatDay(sprint.startsOn)}`;
  const base = `${title} · ${formatRange(sprint.startsOn, sprint.endsOn)}`;
  return isCurrent ? `${base} · Current` : base;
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

type LabelSprint = Pick<FlatSprint, "number" | "startsOn" | "endsOn" | "termCode">;

function sprintAt(dayMs: number, sprints: readonly LabelSprint[]): LabelSprint | undefined {
  return sprints.find((s) => dayMs >= s.startsOn && dayMs <= s.endsOn);
}

export function sprintSpanLabel(
  startMs: number | null,
  endMs: number | null,
  sprints: readonly LabelSprint[],
): string {
  if (startMs === null && endMs === null) return "Not scheduled";
  const from = utcDayMs(startMs ?? endMs!);
  const to = Math.max(from, utcDayMs(endMs ?? startMs!));
  const first = sprintAt(from, sprints) ?? sprints.find((s) => s.startsOn > from && s.startsOn <= to);
  const last = sprintAt(to, sprints) ?? [...sprints].reverse().find((s) => s.endsOn < to && s.endsOn >= from);
  if (!first || !last) return from === to ? formatDay(from) : formatRange(from, to);
  if (first.termCode !== last.termCode) {
    return `Sprints ${first.termCode} ${first.number} – ${last.termCode} ${last.number}`;
  }
  if (first.number === last.number) return `Sprint ${first.number}`;
  return `Sprints ${first.number} – ${last.number}`;
}

export type SprintSpan = { startMs: number; endMs: number };

export function sprintAround(dayMs: number, sprints: readonly LabelSprint[]): SprintSpan {
  const day = utcDayMs(dayMs);
  const hit = sprintAt(day, sprints);
  if (hit) return { startMs: hit.startsOn, endMs: hit.endsOn };
  const startMs = day - ((new Date(day).getUTCDay() + 6) % 7) * DAY_MS;
  return { startMs, endMs: startMs + 6 * DAY_MS };
}

export function snapSpanToSprints(
  edge: "start" | "end",
  dayMs: number,
  current: SprintSpan | null,
  sprints: readonly LabelSprint[],
): SprintSpan {
  const s = sprintAround(dayMs, sprints);
  if (edge === "start") return { startMs: s.startMs, endMs: current && current.endMs >= s.startMs ? current.endMs : s.endMs };
  return { startMs: current && current.startMs <= s.endMs ? current.startMs : s.startMs, endMs: s.endMs };
}

export function sprintPickerOptions(
  sprints: readonly FlatSprint[],
  currentStart: number | null,
  todayMs: number,
  noSprintValue: string,
  noSprintLabel = "No sprint",
): { value: string; label: string; description?: string; separatorBefore?: boolean }[] {
  const current = sprints.find((s) => s.startsOn === currentStart) ?? null;
  const next = nextSprintAfter(sprints, currentStart, todayMs);
  const describe = (s: FlatSprint) => `${sprintTitle(s)} · ${formatRange(s.startsOn, s.endsOn)}`;
  const named = [
    ...(current ? [{ value: String(current.startsOn), label: "This sprint", description: describe(current) }] : []),
    ...(next ? [{ value: String(next.startsOn), label: "Next sprint", description: describe(next) }] : []),
  ];
  const shown = new Set(named.map((o) => o.value));
  return [
    ...named,
    { value: noSprintValue, label: noSprintLabel },
    ...sprints
      .filter((s) => !shown.has(String(s.startsOn)))
      .map((s) => ({ value: String(s.startsOn), label: sprintTitle(s), description: formatRange(s.startsOn, s.endsOn) })),
  ];
}
