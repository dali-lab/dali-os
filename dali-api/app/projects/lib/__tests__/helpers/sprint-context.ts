import { boardSprints, type SprintAnchorKind } from "~/lib/board-sprints.shared";
import type { BoardSprintContext } from "../../task-sprint.server";

export const ms = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));

export function sprintContext(
  overrides: { anchor?: SprintAnchorKind; today?: string; kind?: string; runs?: boolean } = {},
): BoardSprintContext {
  const anchor = overrides.anchor ?? "Monday";
  const span = { startMs: ms("2026-09-14"), endMs: ms("2026-11-27") };
  return {
    projectId: "p1",
    kind: overrides.kind ?? "Standard",
    anchor,
    weekday: null,
    meetingId: null,
    todayMs: ms(overrides.today ?? "2026-10-07"),
    terms: [
      {
        id: "t26f",
        code: "26F",
        ...span,
        runs: overrides.runs ?? true,
        sprints: boardSprints(span, { anchor }),
      },
    ],
  };
}
