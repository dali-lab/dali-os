import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { fullName } from "~/lib/display";
import { USER_NAME_SELECT } from "~/lib/prisma-shapes";
import { taskHref } from "~/lib/task-href";
import { DAY_MS } from "~/lib/lab-weeks.shared";
import { quietDays } from "./attention";
import { moveTask } from "./task-status.server";
import type { TaskStatus } from "./task-board";

export const NUDGE_INTERVAL_DAYS = 3;

export class TaskAttentionError extends Error {
  constructor(
    message: string,
    public status: 400 | 404 | 429,
  ) {
    super(message);
    this.name = "TaskAttentionError";
  }
}

const NUDGEABLE: TaskStatus[] = ["Todo", "InProgress", "InReview"];

export async function nudgeTask(args: { taskId: string; actorId: string; now?: Date }): Promise<{ notified: number }> {
  const now = args.now ?? new Date();
  const task = await prisma.task.findUnique({
    where: { id: args.taskId },
    select: {
      id: true,
      title: true,
      status: true,
      projectId: true,
      archivedAt: true,
      activityAt: true,
      attentionAckAt: true,
      nudgedAt: true,
      project: { select: { kind: true, name: true } },
      assignees: { select: { userId: true } },
    },
  });
  if (!task) throw new TaskAttentionError("Task not found", 404);
  if (task.project.kind === "AlumniOutreach") throw new TaskAttentionError("This board does not send check-ins", 400);
  if (task.archivedAt || !NUDGEABLE.includes(task.status)) {
    throw new TaskAttentionError("Only open tasks can be checked in on", 400);
  }
  const recipients = task.assignees.map((a) => a.userId).filter((id) => id !== args.actorId);
  if (recipients.length === 0) throw new TaskAttentionError("Nobody else is on this task", 400);

  const cutoff = new Date(now.getTime() - NUDGE_INTERVAL_DAYS * DAY_MS);
  const claimed = await prisma.task.updateMany({
    where: { id: task.id, OR: [{ nudgedAt: null }, { nudgedAt: { lt: cutoff } }] },
    data: { nudgedAt: now },
  });
  if (claimed.count === 0) {
    throw new TaskAttentionError(`Someone already checked in on this task in the last ${NUDGE_INTERVAL_DAYS} days`, 429);
  }

  const actor = await prisma.user.findUnique({ where: { id: args.actorId }, select: USER_NAME_SELECT });
  const who = actor ? fullName(actor) : "A teammate";
  const quiet = quietDays(task, now.getTime());
  const where = task.status === "InReview" ? "In review" : task.status === "InProgress" ? "In progress" : "To do";
  try {
    const result = await notify({
      eventType: "task.attention",
      createdByUserId: args.actorId,
      message: {
        vars: {
          itemTitle: task.title,
          itemDetail: `${who} is checking if you're still on this. It has been ${where} for ${quiet} days with no change.`,
        },
        link: taskHref({ id: task.id, projectId: task.projectId, projectKind: task.project.kind }),
      },
      recipients: recipients.map((userId) => ({ userId })),
    });
    return { notified: result.inApp };
  } catch (err) {
    await prisma.task.updateMany({ where: { id: task.id, nudgedAt: now }, data: { nudgedAt: task.nudgedAt } });
    throw err;
  }
}

export async function acknowledgeAttention(args: { taskId: string; now?: Date }): Promise<Date> {
  const now = args.now ?? new Date();
  const { count } = await prisma.task.updateMany({
    where: { id: args.taskId, archivedAt: null, status: { in: NUDGEABLE } },
    data: { attentionAckAt: now },
  });
  if (count === 0) throw new TaskAttentionError("Only open tasks can be marked as still on it", 400);
  return now;
}

export async function undoAutoClose(args: { taskId: string; actorId: string | null }): Promise<void> {
  const task = await prisma.task.findUnique({
    where: { id: args.taskId },
    select: { id: true, status: true, autoClosedAt: true },
  });
  if (!task) throw new TaskAttentionError("Task not found", 404);
  if (!task.autoClosedAt || task.status !== "Cancelled") {
    throw new TaskAttentionError("This task was not closed automatically", 400);
  }
  await moveTask({ taskId: task.id, actorId: args.actorId, status: "Backlog", quiet: true });
  await prisma.task.update({ where: { id: task.id }, data: { autoClosedAt: null, archivedAt: null } });
}
