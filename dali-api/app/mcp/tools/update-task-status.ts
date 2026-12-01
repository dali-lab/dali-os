// Permission: the web board endpoint (`api.tasks.$id.move.ts`) gates moves to
// project editors (Core or a project member). MCP matches that and additionally
// allows a task's own assignees to update status — the "list my tasks, mark
// mine done" flow — even when they aren't otherwise project editors. Anyone
// else is rejected. Requires the `mcp:write` scope. With the product-tracking
// flag on, moving an unassigned task to InProgress assigns the caller.

import { prisma } from "~/lib/db.server";
import { moveTask, TaskMoveError } from "~/projects/lib/task-status.server";
import { canEditProject } from "./access";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { getUserRoles } from "~/lib/roles";
import {
  TASK_STATUSES,
  type TaskStatus,
  isTaskStatus,
} from "~/projects/lib/task-board";

export const UPDATE_TASK_STATUS_PROPERTIES = {
  taskId: {
    type: "string",
    minLength: 1,
    description: "Task.id, as returned by `list_my_tasks`.",
  },
  status: {
    type: "string",
    enum: TASK_STATUSES as unknown as string[],
    description: "Target status column.",
  },
};

type Input = { taskId: string; status: string };

export class UpdateTaskStatusError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "UpdateTaskStatusError";
  }
}

export async function runUpdateTaskStatus(callerId: string, input: Input) {
  if (!isTaskStatus(input.status)) {
    throw new UpdateTaskStatusError("Invalid status", 400);
  }
  const newStatus: TaskStatus = input.status;

  const task = await prisma.task.findUnique({
    where: { id: input.taskId },
    select: {
      id: true,
      status: true,
      projectId: true,
      assignees: { select: { userId: true } },
    },
  });
  if (!task) throw new UpdateTaskStatusError("Task not found", 404);

  const isAssignee = task.assignees.some((a) => a.userId === callerId);
  const allowed =
    isAssignee || (await canEditProject(callerId, task.projectId));
  if (!allowed) {
    throw new UpdateTaskStatusError("Forbidden", 403);
  }

  const autoAssign =
    newStatus === "InProgress" &&
    task.assignees.length === 0 &&
    (await isFeatureEnabled("product-tracking", callerId, await getUserRoles(callerId)));

  let moved: { autoAssigned?: boolean } | undefined;
  try {
    moved = await moveTask({
      taskId: input.taskId,
      actorId: callerId,
      status: newStatus,
      ...(autoAssign ? { autoAssign: true } : {}),
    });
  } catch (err) {
    if (err instanceof TaskMoveError) throw new UpdateTaskStatusError(err.message, err.status);
    throw err;
  }

  return {
    ok: true,
    taskId: input.taskId,
    previousStatus: task.status,
    newStatus,
    autoAssigned: autoAssign && moved?.autoAssigned === true,
  };
}
