import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";

export function boardTaskReadFilter(viewerIsCore: boolean): Prisma.TaskWhereInput {
  return viewerIsCore ? {} : { project: { kind: { notIn: ["CoreBoard"] } } };
}

export async function canReadBoardKind(
  userId: string,
  kind: string | null | undefined,
  request?: Request,
): Promise<boolean> {
  switch (kind) {
    case "CoreBoard":
      return isCore(userId, request);
    default:
      return true;
  }
}

export async function canReadBoardProject(
  userId: string,
  projectId: string,
  request?: Request,
): Promise<boolean> {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { kind: true } });
  if (!project) return false;
  return canReadBoardKind(userId, project.kind, request);
}

export async function canReadBoardTask(
  userId: string,
  taskId: string,
  request?: Request,
): Promise<boolean> {
  const task = await prisma.task.findUnique({ where: { id: taskId }, select: { projectId: true } });
  if (!task) return false;
  return canReadBoardProject(userId, task.projectId, request);
}
