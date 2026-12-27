import { prisma } from "~/lib/db.server";
import { canManageCycle } from "./cycle-access.server";

type DelibsSessionRef = { applicationCycleId: string; domainId: string; status: string };

/** Managers read any board; a domain's reviewers read its live board (the My work → Delibs mirror). */
export async function canReadDelibsSession(userId: string, session: DelibsSessionRef): Promise<boolean> {
  if (await canManageCycle(userId, session.applicationCycleId, session.domainId)) return true;
  if (session.status !== "Active") return false;
  const reviewer = await prisma.cycleReviewer.findFirst({
    where: { userId, applicationCycleId: session.applicationCycleId, domainId: session.domainId },
    select: { id: true },
  });
  return reviewer !== null;
}

export async function readableDelibsSessions<T extends DelibsSessionRef>(userId: string, sessions: T[]): Promise<T[]> {
  const allowed = await Promise.all(sessions.map((s) => canReadDelibsSession(userId, s)));
  return sessions.filter((_, i) => allowed[i]);
}
