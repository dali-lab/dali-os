import { prisma } from "~/lib/db.server";
import { afterCommit, emit, emitMany, memberActor, SYSTEM, withEvents, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import type { TaskStatus } from "./task-board";
import { closeIssueForTask, syncIssueForTask } from "./github-task-sync";
import { boardPolicy, rejectedStatusMessage } from "./board-policy";
import { applyTaskAssignees } from "./task-assignees.server";
import { nextColumnPosition } from "./task-position.server";
import { notifyTaskStatusChanged } from "./task-notifications.server";
import {
  loadBoardSprintContext,
  resolveTaskDeadline,
  resolveSprintStart,
} from "./task-sprint.server";

type PlanData = { sprintStartsOn?: Date | null; dueAt?: Date | null; dueAtDefault?: boolean };

const PLANNED_STATUSES: TaskStatus[] = ["Todo", "InProgress", "InReview"];

export class TaskMoveError extends Error {
  constructor(
    message: string,
    public status: 400 | 404,
  ) {
    super(message);
    this.name = "TaskMoveError";
  }
}

export type MoveTaskArgs = {
  taskId: string;
  actorId: string | null;
  status: TaskStatus;
  orderedIds?: string[];
  position?: number;
  request?: Request;
  quiet?: boolean;
  /** Puts a finished task back as it was, so nothing is filled in on the way. */
  undoDone?: boolean;
};

export type MoveTaskResult = {
  taskId: string;
  projectId: string;
  previousStatus: TaskStatus;
  newStatus: TaskStatus;
  position: number;
  autoAssignedUserId: string | null;
};

export async function moveTask(args: MoveTaskArgs, tx?: EventTx): Promise<MoveTaskResult> {
  const { taskId, actorId, status, orderedIds } = args;
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      githubIssueNumber: true,
      projectId: true,
      status: true,
      sprintStartsOn: true,
      dueAt: true,
      dueAtDefault: true,
      offeringId: true,
      project: { select: { kind: true } },
      assignees: { select: { userId: true }, take: 1 },
    },
  });
  if (!task) throw new TaskMoveError("Task not found", 404);
  const rejected = rejectedStatusMessage(task.project.kind, status);
  if (rejected) throw new TaskMoveError(rejected, 400);
  const changed = status !== task.status;

  if (orderedIds !== undefined) {
    if (!orderedIds.includes(taskId)) {
      throw new TaskMoveError("orderedIds must include the moved task", 400);
    }
    const listed = await prisma.task.findMany({
      where: { id: { in: orderedIds } },
      select: { id: true, projectId: true },
    });
    if (listed.length !== orderedIds.length || listed.some((t) => t.projectId !== task.projectId)) {
      throw new TaskMoveError("orderedIds must be tasks of this project", 400);
    }
  }
  const position =
    orderedIds !== undefined
      ? orderedIds.indexOf(taskId)
      : (args.position ?? (await nextColumnPosition(task.projectId, status)));
  const undoing = args.undoDone === true && task.status === "Done";
  const planned = changed && !undoing ? await planPlanningSideEffects(task, task.project.kind, status, actorId !== null) : null;

  let autoAssignedUserId: string | null = null;
  await withEventsTx(tx, async (db) => {
    if (orderedIds !== undefined) {
      const draggedData = changed ? { status, activityAt: new Date() } : {};
      for (const [index, id] of orderedIds.entries()) {
        await db.task.update({
          where: { id },
          data: id === taskId ? { ...draggedData, position: index } : { position: index },
        });
      }
    } else {
      await db.task.update({
        where: { id: taskId },
        data: { status, position, ...(changed ? { activityAt: new Date() } : {}) },
      });
    }
    if (!changed) return;
    if (planned && Object.keys(planned.data).length > 0) await db.task.update({ where: { id: taskId }, data: planned.data });
    const actor = actorId === null ? SYSTEM : memberActor(actorId);
    const assignActorId = planned?.assignActor ? actorId : null;
    if (assignActorId !== null) {
      const { added } = await applyTaskAssignees(db, {
        taskId,
        projectId: task.projectId,
        actor,
        request: args.request,
        add: [assignActorId],
        prior: [],
        offTeam: "skip",
      });
      autoAssignedUserId = added[0] ?? null;
    }
    await emit(db, {
      type: "task.status.changed",
      entityId: taskId,
      actor,
      data: { from: task.status, to: status, projectId: task.projectId },
      request: args.request,
    });
  });

  afterCommit(() => {
    if (args.quiet) return;
    if (changed) {
      void notifyTaskStatusChanged(taskId, actorId, status).catch((err) =>
        console.error(`task ${taskId}: status notify failed`, err),
      );
    }
    syncLinkedIssue(taskId, task.githubIssueNumber, status);
  });

  return {
    taskId,
    projectId: task.projectId,
    previousStatus: task.status as TaskStatus,
    newStatus: status,
    position,
    autoAssignedUserId,
  };
}

function syncLinkedIssue(taskId: string, issueNumber: number | null, status: TaskStatus): void {
  if (issueNumber === null) return;
  const closing = status === "Done" || status === "Cancelled";
  const work = closing
    ? closeIssueForTask(taskId, status === "Done" ? "completed" : "not_planned")
    : syncIssueForTask(taskId);
  void work.catch((err) => console.error(`task ${taskId}: github ${closing ? "close" : "sync"} failed`, err));
}

async function planPlanningSideEffects(
  task: {
    id: string;
    projectId: string;
    status: string;
    sprintStartsOn: Date | null;
    dueAt: Date | null;
    dueAtDefault: boolean;
    offeringId?: string | null;
    assignees: { userId: string }[];
  },
  boardKind: string,
  status: TaskStatus,
  canAssign: boolean,
): Promise<{ data: PlanData; assignActor: boolean }> {
  const policy = boardPolicy(boardKind);
  const data: PlanData = {};

  if (status === "Backlog") {
    if (task.sprintStartsOn) data.sprintStartsOn = null;
    if (task.dueAtDefault) {
      data.dueAt = null;
      data.dueAtDefault = false;
    }
  } else if (PLANNED_STATUSES.includes(status) && (task.sprintStartsOn === null || !task.dueAt)) {
    const ctx = await loadBoardSprintContext(task.projectId);
    if (ctx) {
      const start =
        task.sprintStartsOn?.getTime() ?? resolveSprintStart(ctx, { status, dueAt: task.dueAt });
      if (task.sprintStartsOn === null && start !== null) data.sprintStartsOn = new Date(start);
      if (!task.dueAt && policy.deadlineRequired) {
        const deadline = await resolveTaskDeadline(ctx, {
          status,
          dueAt: null,
          sprintStart: start,
          fill: true,
          offeringId: task.offeringId,
        });
        if (deadline.dueAt) {
          data.dueAt = deadline.dueAt;
          data.dueAtDefault = true;
        }
      }
    }
  }
  return { data, assignActor: canAssign && status === "InProgress" && task.assignees.length === 0 };
}

export async function autoCloseStaleBacklog(
  rows: { id: string; projectId: string }[],
  untouchedBefore: Date,
  now: Date,
): Promise<number> {
  return withEvents(async (tx) => {
    const res = await tx.task.updateMany({
      where: { id: { in: rows.map((r) => r.id) }, status: "Backlog", activityAt: { lt: untouchedBefore } },
      data: { status: "Cancelled", autoClosedAt: now },
    });
    await emitMany(
      tx,
      rows.map((r) => ({
        type: "task.status.changed" as const,
        entityId: r.id,
        actor: SYSTEM,
        data: { from: "Backlog", to: "Cancelled", projectId: r.projectId },
      })),
    );
    return res.count;
  });
}
