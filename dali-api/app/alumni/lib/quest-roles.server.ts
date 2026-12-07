import { prisma } from "~/lib/db.server";
import { HISTORY_REVIEWED, listLegacyProjects } from "~/members/lib/legacy-roles.server";

export const ROLES_OVERALL_QUESTION = "which roles did you have at DALI?  pick every one that fits";

export async function reviewHistory(userId: string): Promise<{ done: boolean }> {
  const legacy = await listLegacyProjects(userId);
  if (legacy.length === 0) return { done: true };
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { alumniConfirmedFields: true } });
  if (row && !row.alumniConfirmedFields.includes(HISTORY_REVIEWED)) {
    await prisma.user.update({ where: { id: userId }, data: { alumniConfirmedFields: { push: HISTORY_REVIEWED } } });
  }
  return { done: false };
}
