import { prisma } from "~/lib/db.server";
import { afterCommit, emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { notifyTaskComment } from "./task-notifications.server";

export const TASK_COMMENT_BODY_MAX = 10_000;

export async function addTaskComment(
  a: { taskId: string; authorId: string; body: string; quiet?: boolean },
  tx?: EventTx,
) {
  const task = await prisma.task.findUnique({ where: { id: a.taskId }, select: { projectId: true } });
  const comment = await withEventsTx(tx, async (db) => {
    const created = await db.taskComment.create({
      data: { taskId: a.taskId, authorId: a.authorId, body: a.body },
      select: {
        id: true,
        body: true,
        createdAt: true,
        author: { select: { id: true, firstName: true, lastName: true, photoUrl: true } },
      },
    });
    await db.task.update({ where: { id: a.taskId }, data: { activityAt: new Date() } });
    await emit(db, {
      type: "task.comment.created",
      entityId: a.taskId,
      actor: memberActor(a.authorId),
      data: { projectId: task?.projectId ?? "", commentId: created.id },
    });
    return created;
  });

  afterCommit(() => {
    if (a.quiet) return;
    void notifyTaskComment({ taskId: a.taskId, authorId: a.authorId, body: a.body }).catch((err) =>
      console.error(`task ${a.taskId}: comment notify failed`, err),
    );
  });

  return comment;
}
