import type { Prisma } from "~/generated/prisma/client";
import type { ProjectKind } from "~/generated/prisma/enums";
import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";

const HIDDEN_KINDS: ProjectKind[] = ["CoreBoard"];

export function boardTaskReadFilter(viewerIsCore: boolean): Prisma.TaskWhereInput {
  return viewerIsCore ? {} : { project: { kind: { notIn: HIDDEN_KINDS } } };
}

export async function canReadBoardProject(
  userId: string,
  projectId: string,
  request?: Request,
): Promise<boolean> {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { kind: true } });
  if (!project) return false;
  if (!HIDDEN_KINDS.includes(project.kind)) return true;
  return isCore(userId, request);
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
