import { prisma } from "~/lib/db.server";
import type { TaskStatus } from "./task-board";
import { closeIssueForTask, syncIssueForTask } from "./github-task-sync";
import { boardPolicy, rejectedStatusMessage } from "./board-policy";
import { nextColumnPosition } from "./task-position.server";
import { notifyTaskStatusChanged } from "./task-notifications.server";
import {
  isProductTrackingOn,
  loadBoardSprintContext,
  resolveTaskDeadline,
  resolveSprintStart,
} from "./task-sprint.server";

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
  actorId: string;
  status: TaskStatus;
  orderedIds?: string[];
  position?: number;
  request?: Request;
};

export type MoveTaskResult = {
  taskId: string;
  projectId: string;
  previousStatus: TaskStatus;
  newStatus: TaskStatus;
  position: number;
  autoAssignedUserId: string | null;
};

export async function moveTask(args: MoveTaskArgs): Promise<MoveTaskResult> {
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

  let position: number;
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
    const draggedData = changed ? { status, activityAt: new Date() } : {};
    await prisma.$transaction(
      orderedIds.map((id, index) =>
        prisma.task.update({
          where: { id },
          data: id === taskId ? { ...draggedData, position: index } : { position: index },
        }),
      ),
    );
    position = orderedIds.indexOf(taskId);
  } else {
    position = args.position ?? (await nextColumnPosition(task.projectId, status));
    await prisma.task.update({
      where: { id: taskId },
      data: { status, position, ...(changed ? { activityAt: new Date() } : {}) },
    });
  }

  let autoAssignedUserId: string | null = null;
  if (changed) {
    autoAssignedUserId = await applyPlanningSideEffects(task, task.project.kind, status, actorId, args.request);
    void notifyTaskStatusChanged(taskId, actorId, status).catch((err) =>
      console.error(`task ${taskId}: status notify failed`, err),
    );
  }

  if (task.githubIssueNumber !== null) {
    if (status === "Done") {
      void closeIssueForTask(taskId, "completed").catch((err) =>
        console.error(`task ${taskId}: github close failed`, err),
      );
    } else if (status === "Cancelled") {
      void closeIssueForTask(taskId, "not_planned").catch((err) =>
        console.error(`task ${taskId}: github close failed`, err),
      );
    } else {
      void syncIssueForTask(taskId).catch((err) =>
        console.error(`task ${taskId}: github sync failed`, err),
      );
    }
  }

  return { taskId, projectId: task.projectId, previousStatus: task.status as TaskStatus, newStatus: status, position, autoAssignedUserId };
}

async function applyPlanningSideEffects(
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
  actorId: string,
  request?: Request,
): Promise<string | null> {
  const policy = boardPolicy(boardKind);
  const data: { sprintStartsOn?: Date | null; dueAt?: Date | null; dueAtDefault?: boolean } = {};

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
      if (!task.dueAt && policy.deadlineRequired && (await isProductTrackingOn(actorId, request))) {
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
  if (Object.keys(data).length > 0) await prisma.task.update({ where: { id: task.id }, data });

  if (
    status === "InProgress" &&
    task.assignees.length === 0 &&
    (policy.autoAssignOnProgress || (await isProductTrackingOn(actorId, request)))
  ) {
    await prisma.taskAssignee.createMany({
      data: [{ taskId: task.id, userId: actorId }],
      skipDuplicates: true,
    });
    return actorId;
  }
  return null;
}
