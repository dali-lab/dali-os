import { utcDayMs } from "~/lib/lab-weeks.shared";
import { prisma } from "~/lib/db.server";
import { isTaskStatus, type TaskStatus } from "./task-board";
import { moveTask, TaskMoveError } from "./task-status.server";
import { TaskUpdateError, updateTask, type TaskPatch } from "./task-update.server";
import { defaultDeadlineForSprint, loadBoardSprintContext } from "./task-sprint.server";

export const BULK_MAX_TASKS = 200;

export type BulkOp =
  | { op: "status"; status: TaskStatus }
  | { op: "sprint"; sprintStartsOn: Date | null }
  | { op: "deadline"; dueAt: Date | null }
  | { op: "deadline"; sprintEnd: true }
  | { op: "owner"; userId: string | null }
  | { op: "story"; storyId: string | null }
  | { op: "backlog" };

export class BulkRequestError extends Error {
  constructor(
    message: string,
    public status: 400 | 404,
  ) {
    super(message);
    this.name = "BulkRequestError";
  }
}

export type BulkTaskResult = { taskId: string; ok: boolean; error?: string };
export type BulkResult = { results: BulkTaskResult[]; updated: number; failed: number };

function parseDate(raw: unknown, label: string): Date {
  if (typeof raw !== "string") throw new BulkRequestError(`Invalid ${label}`, 400);
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) throw new BulkRequestError(`Invalid ${label}`, 400);
  return d;
}

export function parseBulkOp(op: unknown, value: unknown): BulkOp {
  switch (op) {
    case "status":
      if (typeof value !== "string" || !isTaskStatus(value)) throw new BulkRequestError("Invalid status", 400);
      return { op: "status", status: value };
    case "backlog":
      return { op: "backlog" };
    case "sprint":
      return { op: "sprint", sprintStartsOn: value === null ? null : parseDate(value, "sprint") };
    case "deadline": {
      if (value === null) return { op: "deadline", dueAt: null };
      if (!value || typeof value !== "object") throw new BulkRequestError("Invalid deadline", 400);
      const v = value as { mode?: unknown; dueAt?: unknown };
      if (v.mode === "sprintEnd") return { op: "deadline", sprintEnd: true };
      if (v.mode === "date") return { op: "deadline", dueAt: v.dueAt === null ? null : parseDate(v.dueAt, "deadline") };
      throw new BulkRequestError("Invalid deadline", 400);
    }
    case "owner":
      if (value !== null && (typeof value !== "string" || !value)) throw new BulkRequestError("Invalid owner", 400);
      return { op: "owner", userId: value as string | null };
    case "story":
      if (value !== null && (typeof value !== "string" || !value)) throw new BulkRequestError("Invalid story", 400);
      return { op: "story", storyId: value as string | null };
    default:
      throw new BulkRequestError("Invalid op", 400);
  }
}

export function parseTaskIds(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.some((x) => typeof x !== "string" || !x)) {
    throw new BulkRequestError("taskIds must be a non-empty list of task ids", 400);
  }
  const ids = [...new Set(raw as string[])];
  if (ids.length > BULK_MAX_TASKS) throw new BulkRequestError(`Select at most ${BULK_MAX_TASKS} tasks`, 400);
  return ids;
}

type TaskRow = { id: string; sprintStartsOn: Date | null };

async function applyOne(
  task: TaskRow,
  op: BulkOp,
  ctx: { actorId: string; request?: Request; sprintCtx: Awaited<ReturnType<typeof loadBoardSprintContext>> },
): Promise<void> {
  const base = { taskId: task.id, actorId: ctx.actorId, request: ctx.request };
  const patch = (p: TaskPatch) => updateTask({ ...base, patch: p });
  switch (op.op) {
    case "status":
      await moveTask({ ...base, status: op.status });
      return;
    case "backlog":
      await moveTask({ ...base, status: "Backlog" });
      return;
    case "sprint":
      await patch({ sprintStartsOn: op.sprintStartsOn });
      return;
    case "owner":
      await patch({ assigneeUserIds: op.userId ? [op.userId] : [] });
      return;
    case "story":
      await patch({ storyId: op.storyId });
      return;
    case "deadline": {
      if ("sprintEnd" in op) {
        const start = task.sprintStartsOn?.getTime() ?? null;
        const due = ctx.sprintCtx && start !== null ? defaultDeadlineForSprint(ctx.sprintCtx, start) : null;
        if (!due) throw new TaskUpdateError("Task has no sprint", 400);
        await patch({ dueAt: due, dueAtDefault: true });
        return;
      }
      const start = task.sprintStartsOn?.getTime() ?? null;
      const sprintDue = op.dueAt && ctx.sprintCtx && start !== null ? defaultDeadlineForSprint(ctx.sprintCtx, start) : null;
      const isDefault = !!op.dueAt && !!sprintDue && utcDayMs(sprintDue.getTime()) === utcDayMs(op.dueAt.getTime());
      await patch({ dueAt: op.dueAt, dueAtDefault: isDefault });
      return;
    }
  }
}

export async function bulkEditTasks(args: {
  projectId: string;
  taskIds: string[];
  op: BulkOp;
  actorId: string;
  request?: Request;
}): Promise<BulkResult> {
  const { projectId, taskIds, op, actorId, request } = args;

  const rows = await prisma.task.findMany({
    where: { id: { in: taskIds } },
    select: { id: true, projectId: true, sprintStartsOn: true },
  });
  if (rows.length !== taskIds.length) throw new BulkRequestError("Task not found", 404);
  if (rows.some((r) => r.projectId !== projectId)) {
    throw new BulkRequestError("Tasks must belong to this project", 400);
  }

  if (op.op === "owner" && op.userId) {
    const user = await prisma.user.findUnique({ where: { id: op.userId }, select: { id: true } });
    if (!user) throw new BulkRequestError("Owner not found", 400);
  }
  if (op.op === "story" && op.storyId) {
    const story = await prisma.userStory.findUnique({
      where: { id: op.storyId },
      select: { archivedAt: true, epic: { select: { projectId: true, archivedAt: true } } },
    });
    if (!story || story.epic.projectId !== projectId) {
      throw new BulkRequestError("Story is not part of this project", 400);
    }
    if (story.archivedAt || story.epic.archivedAt) throw new BulkRequestError("Story is archived", 400);
  }

  const needsSprintCtx = op.op === "deadline";
  const sprintCtx = needsSprintCtx ? await loadBoardSprintContext(projectId) : null;

  const byId = new Map(rows.map((r) => [r.id, r]));
  const results: BulkTaskResult[] = [];
  for (const id of taskIds) {
    try {
      await applyOne(byId.get(id)!, op, { actorId, request, sprintCtx });
      results.push({ taskId: id, ok: true });
    } catch (err) {
      if (err instanceof TaskUpdateError || err instanceof TaskMoveError) {
        results.push({ taskId: id, ok: false, error: err.message });
      } else {
        console.error(`bulk ${op.op}: task ${id} failed`, err);
        results.push({ taskId: id, ok: false, error: "Update failed" });
      }
    }
  }
  const failed = results.filter((r) => !r.ok).length;
  return { results, updated: results.length - failed, failed };
}
