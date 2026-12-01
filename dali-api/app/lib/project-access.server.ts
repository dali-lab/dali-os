import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { isCurrentTermInstructor } from "~/projects/lib/education-board.server";

export async function canEditProject(
  userId: string,
  projectId: string,
  request?: Request,
): Promise<boolean> {
  const rest = request ? [request] : [];
  const [core, member] = await Promise.all([
    isCore(userId, ...(rest as [Request?])),
    isProjectMember(userId, projectId, ...(rest as [Request?])),
  ]);
  if (core || member) return true;
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { kind: true } });
  return project?.kind === "EducationBoard" && isCurrentTermInstructor(userId, request);
}
