import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

export class TaskFileError extends Error {
  constructor(
    message: string,
    public status: 400 | 404,
  ) {
    super(message);
    this.name = "TaskFileError";
  }
}

type FileLinkArgs = { taskId: string; fileId: string; actorId: string; request?: Request };

export async function linkTaskFile(a: FileLinkArgs, tx?: EventTx) {
  const task = await prisma.task.findUnique({
    where: { id: a.taskId },
    select: { id: true, projectId: true },
  });
  if (!task) throw new TaskFileError("Task not found", 404);

  const file = await prisma.projectFile.findUnique({
    where: { id: a.fileId },
    select: {
      id: true,
      title: true,
      projectId: true,
      archivedAt: true,
      _count: { select: { versions: true } },
    },
  });
  if (!file || file.archivedAt !== null || file.projectId !== task.projectId) {
    throw new TaskFileError("File not found", 404);
  }

  const count = await withEventsTx(tx, async (db) => {
    const { count } = await db.taskFileLink.createMany({
      data: [{ taskId: task.id, fileId: file.id }],
      skipDuplicates: true,
    });
    if (count > 0) {
      await db.task.update({ where: { id: task.id }, data: { activityAt: new Date() } });
      await emit(db, {
        type: "task.file.linked",
        entityId: task.id,
        actor: memberActor(a.actorId),
        data: { projectId: task.projectId, fileId: file.id },
        request: a.request,
      });
    }
    return count;
  });

  return { linked: count > 0, file: { id: file.id, title: file.title, versionCount: file._count.versions } };
}

export async function unlinkTaskFile(a: FileLinkArgs, tx?: EventTx) {
  const task = await prisma.task.findUnique({ where: { id: a.taskId }, select: { projectId: true } });
  const count = await withEventsTx(tx, async (db) => {
    const { count } = await db.taskFileLink.deleteMany({
      where: { taskId: a.taskId, fileId: a.fileId },
    });
    if (count > 0) {
      await db.task.update({ where: { id: a.taskId }, data: { activityAt: new Date() } });
      await emit(db, {
        type: "task.file.unlinked",
        entityId: a.taskId,
        actor: memberActor(a.actorId),
        data: { projectId: task?.projectId ?? "", fileId: a.fileId },
        request: a.request,
      });
    }
    return count;
  });
  return { unlinked: count > 0 };
}
