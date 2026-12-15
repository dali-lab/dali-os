import {
  currentSprint,
  sprintContaining,
  type BoardSprint,
} from "~/lib/board-sprints.shared";
import { DAY_MS, easternToday, labWeeks, utcDayMs } from "~/lib/lab-weeks.shared";
import { loadBoardSprintContext, type BoardSprintContext } from "~/projects/lib/task-sprint.server";
import { McpInvalidError } from "../errors";

export type BoardGrid = BoardSprintContext;
export type GridTerm = BoardGrid["terms"][number];
export type GridSprint = BoardSprint & { term: string; termId: string };

export async function loadBoardGrid(projectId: string, now: Date = new Date()): Promise<BoardGrid | null> {
  const ctx = await loadBoardSprintContext(projectId, now);
  return ctx ? { ...ctx, terms: ctx.terms.filter((t) => t.runs) } : null;
}

export function gridSprints(grid: BoardGrid): GridSprint[] {
  return grid.terms.flatMap((t) => t.sprints.map((s) => ({ ...s, term: t.code, termId: t.id })));
}

export function currentGridSprint(grid: BoardGrid, now?: Date): GridSprint | null {
  if (grid.anchor === "None") return null;
  const hit = currentSprint(now ? easternToday(now) : grid.todayMs, grid.terms);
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
  now?: Date,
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
