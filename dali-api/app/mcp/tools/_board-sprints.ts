import { prisma } from "~/lib/db.server";
import {
  boardSprints,
  currentSprint,
  sprintContaining,
  type BoardSprint,
  type SprintAnchorKind,
  type TermSprints,
} from "~/lib/board-sprints.shared";
import { DAY_MS, easternToday, labWeeks, utcDayMs } from "~/lib/lab-weeks.shared";
import { APPLICATION_TZ, zonedDayEndUtc } from "~/lib/timezone";
import { loadMeetingDates } from "~/projects/lib/sprint-boundaries.server";
import { McpInvalidError } from "../errors";

export type GridTerm = TermSprints & { code: string };

export type BoardGrid = {
  projectId: string;
  kind: string;
  anchor: SprintAnchorKind;
  terms: GridTerm[];
};

export type GridSprint = BoardSprint & { term: string; termId: string };

const TERM_SELECT = { id: true, code: true, startDate: true, endDate: true, sortKey: true } as const;

export async function loadBoardGrid(projectId: string): Promise<BoardGrid | null> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      kind: true,
      sprintAnchor: true,
      sprintWeekday: true,
      sprintMeetingId: true,
      projectTerms: { select: { term: { select: TERM_SELECT } } },
    },
  });
  if (!project) return null;
  const rawTerms =
    project.kind === "CoreBoard"
      ? await prisma.term.findMany({ select: TERM_SELECT, orderBy: { sortKey: "asc" } })
      : (project.projectTerms ?? []).map((pt) => pt.term);
  const ordered = [...rawTerms].sort((a, b) => a.sortKey - b.sortKey);

  const anchor = (project.sprintAnchor ?? "Monday") as SprintAnchorKind;
  let meetingDates: number[] = [];
  if (anchor === "Meeting" && project.sprintMeetingId && ordered.length > 0) {
    meetingDates = await loadMeetingDates(
      project.sprintMeetingId,
      Math.min(...ordered.map((t) => t.startDate.getTime())),
      Math.max(...ordered.map((t) => t.endDate.getTime())),
    );
  }

  const terms: GridTerm[] = ordered.map((t) => {
    const span = { startMs: t.startDate.getTime(), endMs: t.endDate.getTime() };
    const inTerm = meetingDates.filter((d) => d >= utcDayMs(span.startMs) && d <= utcDayMs(span.endMs));
    return {
      id: t.id,
      code: t.code,
      ...span,
      runs: true,
      sprints: boardSprints(span, { anchor, weekday: project.sprintWeekday, meetingDates: inTerm }),
    };
  });
  return { projectId: project.id, kind: project.kind, anchor, terms };
}

export function gridSprints(grid: BoardGrid): GridSprint[] {
  return grid.terms.flatMap((t) => t.sprints.map((s) => ({ ...s, term: t.code, termId: t.id })));
}

export function currentGridSprint(grid: BoardGrid, now: Date = new Date()): GridSprint | null {
  if (grid.anchor === "None") return null;
  const hit = currentSprint(easternToday(now), grid.terms);
  if (!hit) return null;
  const term = grid.terms.find((t) => t.id === hit.termId);
  return { ...hit.sprint, term: term?.code ?? "", termId: hit.termId };
}

export function sprintForDay(grid: BoardGrid, day: Date): GridSprint | null {
  const dayMs = utcDayMs(day.getTime());
  return gridSprints(grid).find((s) => dayMs >= s.startsOn && dayMs <= s.endsOn) ?? null;
}

export function sprintByStart(grid: BoardGrid, startsOn: Date | number | null | undefined): GridSprint | null {
  if (startsOn == null) return null;
  const ms = typeof startsOn === "number" ? startsOn : startsOn.getTime();
  return gridSprints(grid).find((s) => s.startsOn === utcDayMs(ms)) ?? null;
}

export type SprintInput = { sprintStartsOn?: string | null; sprintNumber?: number | null };

/**
 * undefined: caller said nothing. null: caller asked for Backlog (no sprint).
 * Otherwise the sprint the board really has.
 */
export function resolveSprintInput(
  grid: BoardGrid,
  input: SprintInput,
  now: Date = new Date(),
): GridSprint | null | undefined {
  const date = input.sprintStartsOn;
  const number = input.sprintNumber;
  if (date === undefined && (number === undefined || number === null)) return undefined;
  if (date === "" || date === null) return null;
  if (grid.anchor === "None") throw new McpInvalidError("This board has no sprints");

  if (date !== undefined) {
    const ms = Date.parse(`${date.slice(0, 10)}T00:00:00.000Z`);
    if (!Number.isFinite(ms)) throw new McpInvalidError("Invalid sprintStartsOn");
    const hit = sprintByStart(grid, ms);
    if (!hit) throw new McpInvalidError("sprintStartsOn is not the first day of a sprint on this board; call list_sprints");
    if (number !== undefined && number !== null && number !== hit.number) {
      throw new McpInvalidError("sprintStartsOn and sprintNumber point at different sprints");
    }
    return hit;
  }

  const current = currentGridSprint(grid, now);
  const term = grid.terms.find((t) => t.id === current?.termId);
  const hit = term?.sprints.find((s) => s.number === number);
  if (!term || !hit) throw new McpInvalidError(`No sprint ${number} in the board's current term; call list_sprints`);
  return { ...hit, term: term.code, termId: term.id };
}

export function sprintDueAt(sprint: BoardSprint): Date {
  const d = new Date(sprint.dueDefault);
  return zonedDayEndUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), APPLICATION_TZ);
}

export function isoDay(ms: number | Date | null | undefined): string | null {
  if (ms == null) return null;
  return new Date(typeof ms === "number" ? ms : ms.getTime()).toISOString().slice(0, 10);
}

export function termLabWeeks(grid: BoardGrid) {
  return grid.terms.map((t) => ({
    term: t.code,
    weeks: labWeeks({ startMs: t.startMs, endMs: t.endMs }).map((w) => ({
      week: w.week,
      startsOn: isoDay(w.startMs)!,
      endsOn: isoDay(w.endMs)!,
    })),
  }));
}

export function sprintPhase(sprint: BoardSprint, todayMs: number): "past" | "current" | "upcoming" {
  return todayMs >= sprint.startsOn && todayMs <= sprint.endsOn
    ? "current"
    : todayMs > sprint.endsOn
      ? "past"
      : "upcoming";
}

export { DAY_MS, sprintContaining };
