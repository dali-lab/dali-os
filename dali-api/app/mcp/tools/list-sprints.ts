// MCP `list_sprints` — a board's sprints. Sprints are per board: the board's
// anchor (Monday, a weekday, a recurring meeting, or None) cuts each term it
// runs into sprints, the same boundaries the task board and rollover use.

import { prisma } from "~/lib/db.server";
import { DAY_MS, easternToday } from "~/lib/lab-weeks.shared";
import { requireBoardRead } from "./access";
import {
  currentGridSprint,
  gridSprints,
  isoDay,
  loadBoardGrid,
  sprintPhase,
  termLabWeeks,
} from "./_board-sprints";

export const LIST_SPRINTS_TOOL = {
  name: "list_sprints",
  description:
    "List a board's sprints. Each board sets when its week starts (Monday, a chosen weekday, the day after a recurring meeting, or None), so sprints are real date ranges that can differ in length: number, startsOn, endsOn (inclusive), dueDefault (the default deadline for tasks planned in it), phase, current (false for every sprint between terms), and task counts (taskCount, doneCount, carriedCount). A task is planned in a sprint through its sprintStartsOn. Boards with anchor None have no sprints and return an empty list with a note. Also returns labWeeks per term (the lab-wide Monday weeks). Pass the project id of the Core board to read Core's sprints (Core members only). Read-only.",
  inputSchema: {
    type: "object" as const,
    properties: {
      projectId: { type: "string", minLength: 1 },
    },
    required: ["projectId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Input = { projectId: string };

export async function runListSprints(callerId: string, input: Input) {
  const grid = await loadBoardGrid(input.projectId);
  if (!grid) return { sprints: [] };
  await requireBoardRead(callerId, grid.kind);

  if (grid.anchor === "None") {
    return {
      anchor: grid.anchor,
      sprints: [],
      labWeeks: termLabWeeks(grid),
      note: "This board has no sprints (anchor None). Tasks use deadlines only.",
    };
  }

  const today = easternToday(new Date());
  const current = currentGridSprint(grid);
  const planned = await prisma.task.findMany({
    where: { projectId: input.projectId, archivedAt: null, sprintStartsOn: { not: null } },
    select: { sprintStartsOn: true, status: true, carryCount: true },
  });
  const counts = new Map<number, { taskCount: number; doneCount: number; carriedCount: number }>();
  for (const t of planned) {
    const key = t.sprintStartsOn!.getTime();
    const c = counts.get(key) ?? { taskCount: 0, doneCount: 0, carriedCount: 0 };
    c.taskCount += 1;
    if (t.status === "Done") c.doneCount += 1;
    if (t.carryCount > 0) c.carriedCount += 1;
    counts.set(key, c);
  }

  const sprints = gridSprints(grid).map((s) => ({
    term: s.term,
    number: s.number,
    label: `Sprint ${s.number}`,
    startsOn: isoDay(s.startsOn)!,
    endsOn: isoDay(s.endsOn)!,
    dueDefault: isoDay(s.dueDefault)!,
    startsAt: new Date(s.startsOn).toISOString(),
    endsAt: new Date(s.endsOn + DAY_MS).toISOString(),
    phase: sprintPhase(s, today),
    current: sprintPhase(s, today) === "current" && !!current && current.termId === s.termId && current.number === s.number,
    ...(counts.get(s.startsOn) ?? { taskCount: 0, doneCount: 0, carriedCount: 0 }),
  }));

  return { anchor: grid.anchor, sprints, labWeeks: termLabWeeks(grid) };
}
