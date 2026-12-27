export { canEditProject } from "~/lib/project-access.server";

import { prisma } from "~/lib/db.server";
import { canEditProject } from "~/lib/project-access.server";
import { canReadBoardKind } from "~/projects/lib/board-access.server";
import { McpForbiddenError, McpNotFoundError } from "../errors";

export async function requireEditableEpic(callerId: string, epicId: string): Promise<{ id: string; projectId: string }> {
  const epic = await prisma.epic.findUnique({ where: { id: epicId }, select: { id: true, projectId: true } });
  if (!epic) throw new McpNotFoundError("Epic not found");
  if (!(await canEditProject(callerId, epic.projectId))) throw new McpForbiddenError();
  return epic;
}

export async function requireBoardRead(callerId: string, kind: string | null | undefined): Promise<void> {
  if (!(await canReadBoardKind(callerId, kind))) throw new McpForbiddenError("Forbidden");
}
