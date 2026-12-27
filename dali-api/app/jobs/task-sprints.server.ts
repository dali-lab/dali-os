import { prisma } from "~/lib/db.server";
import { currentSprint, defaultDeadline } from "~/lib/board-sprints.shared";
import { easternToday, utcDayMs } from "~/lib/lab-weeks.shared";
import {
  BOARD_GRID_SELECT,
  BOARD_KINDS,
  boardTermSprints,
  type BoardGridRow,
} from "~/jobs/board-sprint-grid.server";
import { withEvents } from "~/lib/events/emit.server";
import { moveTasksToSprint, snapToSprints } from "~/projects/lib/task-sprint.server";
import { jobFailures, type JobFailures } from "~/lib/job-failures.server";
import { runTermEndCleanup } from "~/jobs/term-end-cleanup.server";
import type { JobContext, JobResult } from "~/jobs/registry";

export const BACKFILL_BATCH = 500;
const BACKFILL_MAX_ROUNDS = 5;
const BOARD_PAGE = 100;
const TIME_BUDGET_MS = 3 * 60 * 1000;
const OPEN_STATUSES = ["Todo", "InProgress", "InReview"] as const;

const boardWhere = { kind: { in: [...BOARD_KINDS] }, sprintAnchor: { not: "None" as const } };

async function backfill(): Promise<number> {
  const unresolved: string[] = [];
  let done = 0;
  for (let round = 0; round < BACKFILL_MAX_ROUNDS && done < BACKFILL_BATCH; round++) {
    const tasks = await prisma.task.findMany({
      where: {
        sprintStartsOn: null,
        status: { not: "Backlog" },
        OR: [{ dueAt: { not: null } }, { startsAt: { not: null } }],
        project: { is: { ...boardWhere, projectTerms: { some: {} } } },
        ...(unresolved.length > 0 ? { projectId: { notIn: unresolved } } : {}),
      },
      select: { id: true, projectId: true, dueAt: true, startsAt: true },
      orderBy: { id: "asc" },
      take: BACKFILL_BATCH - done,
    });
    if (tasks.length === 0) break;

    const projectIds = [...new Set(tasks.map((t) => t.projectId))];
    const boards = (await prisma.project.findMany({
      where: { id: { in: projectIds }, ...boardWhere },
      select: BOARD_GRID_SELECT,
    })) as unknown as BoardGridRow[];
    const gridByProject = new Map<string, Awaited<ReturnType<typeof boardTermSprints>>>();
    for (const board of boards) gridByProject.set(board.id, await boardTermSprints(board));

    const groups = new Map<string, string[]>();
    for (const task of tasks) {
      const date = task.dueAt ?? task.startsAt;
      const grid = gridByProject.get(task.projectId);
      const start = date && grid ? snapToSprints(grid.flatMap((t) => t.sprints), date.getTime()) : null;
      if (start === null) {
        if (!unresolved.includes(task.projectId)) unresolved.push(task.projectId);
        continue;
      }
      const key = `${task.projectId}:${start}`;
      groups.set(key, [...(groups.get(key) ?? []), task.id]);
    }
    for (const [key, ids] of groups) {
      const start = Number(key.slice(key.lastIndexOf(":") + 1));
      const res = await prisma.task.updateMany({
        where: { id: { in: ids }, sprintStartsOn: null },
        data: { sprintStartsOn: new Date(start) },
      });
      done += res.count;
    }
  }
  return done;
}

async function rolloverBoard(board: BoardGridRow, today: number, now: Date): Promise<number> {
  const current = currentSprint(today, await boardTermSprints(board));
  if (!current || today < current.sprint.startsOn) return 0;
  const start = new Date(current.sprint.startsOn);
  const dueAt = new Date(utcDayMs(defaultDeadline(current.sprint)));
  const where = {
    projectId: board.id,
    archivedAt: null,
    status: { in: [...OPEN_STATUSES] },
    sprintStartsOn: { lt: start },
  };
  const moved = { sprintStartsOn: start, carryCount: { increment: 1 }, carriedAt: now };
  return withEvents(async (tx) => {
    const hand = await moveTasksToSprint(
      { projectId: board.id, where: { ...where, dueAtDefault: false }, data: moved, reason: "rollover" },
      tx,
    );
    const defaulted = await moveTasksToSprint(
      { projectId: board.id, where: { ...where, dueAtDefault: true }, data: { ...moved, dueAt }, reason: "rollover" },
      tx,
    );
    return hand + defaulted;
  });
}

async function rollover(today: number, now: Date, deadline: number, failures: JobFailures) {
  let boards = 0;
  let moved = 0;
  let truncated = false;
  let cursor: string | undefined;
  for (;;) {
    const page = (await prisma.project.findMany({
      where: { status: "Active", ...boardWhere },
      select: BOARD_GRID_SELECT,
      orderBy: { id: "asc" },
      take: BOARD_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    })) as unknown as BoardGridRow[];
    if (page.length === 0) break;
    cursor = page[page.length - 1]!.id;
    for (const board of page) {
      if (Date.now() > deadline) {
        truncated = true;
        break;
      }
      try {
        const count = await rolloverBoard(board, today, now);
        moved += count;
        if (count > 0) boards++;
      } catch (err) {
        failures.record(`board ${board.id} rollover`, err);
      }
    }
    if (truncated || page.length < BOARD_PAGE) break;
  }
  return { boards, moved, truncated };
}

export async function runTaskSprints({ now }: JobContext): Promise<JobResult> {
  const deadline = Date.now() + TIME_BUDGET_MS;
  const filled = await backfill();
  const failures = jobFailures("task-sprints");
  const result = await rollover(easternToday(now), now, deadline, failures);
  const cleanup = await runTermEndCleanup(now, deadline, failures);
  const parts: string[] = [];
  if (filled > 0) parts.push(`placed ${filled} task(s) in sprints`);
  if (result.moved > 0) parts.push(`rolled ${result.moved} task(s) over on ${result.boards} board(s)`);
  if (cleanup.tasksClosed > 0) parts.push(`closed ${cleanup.tasksClosed} untouched backlog task(s)`);
  if (cleanup.epicsArchived > 0) parts.push(`archived ${cleanup.epicsArchived} finished epic(s)`);
  if (failures.count > 0) parts.push(`${failures.count} board(s) failed`);
  if (result.truncated || cleanup.truncated) parts.push("stopped at the time budget, resumes next run");
  return {
    items: filled + result.moved + cleanup.tasksClosed + cleanup.epicsArchived,
    ...failures.result(),
    note: parts.length > 0 ? parts.join("; ") : undefined,
  };
}
