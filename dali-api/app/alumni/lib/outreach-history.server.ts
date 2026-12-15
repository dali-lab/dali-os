import { prisma } from "~/lib/db.server";
import type { TaskStatus } from "~/projects/lib/task-board";
import type { AlumHistory } from "./outreach-model";

export async function loadAlumHistory(taskId: string): Promise<AlumHistory | null> {
  const card = await prisma.task.findUnique({
    where: { id: taskId },
    select: { id: true, alumId: true, projectId: true, project: { select: { kind: true } } },
  });
  if (!card || card.project.kind !== "AlumniOutreach") return null;
  const [changes, others] = await Promise.all([
    prisma.taskStatusChange.findMany({
      where: { taskId },
      orderBy: { changedAt: "desc" },
      take: 50,
      select: { fromStatus: true, toStatus: true, changedAt: true },
    }),
    card.alumId
      ? prisma.task.findMany({
          where: { projectId: card.projectId, alumId: card.alumId, id: { not: taskId } },
          orderBy: { createdAt: "desc" },
          take: 50,
          select: {
            id: true,
            status: true,
            archivedAt: true,
            epic: { select: { title: true } },
            story: { select: { title: true } },
          },
        })
      : [],
  ]);
  return {
    statusChanges: changes.map((c) => ({ from: c.fromStatus as TaskStatus, to: c.toStatus as TaskStatus, at: c.changedAt.toISOString() })),
    others: others.map((o) => ({
      id: o.id,
      initiative: o.epic?.title ?? null,
      role: o.story?.title ?? null,
      status: o.status as TaskStatus,
      archived: o.archivedAt !== null,
    })),
  };
}
