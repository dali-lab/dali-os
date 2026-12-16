import { prisma } from "~/lib/db.server";
import { resolvePhotoUrl } from "~/lib/photo";
import { listActiveWaitlistEntries } from "~/hiring/lib/waitlist.server";
import type { BoardWaitlistEntry } from "./staffing-board";
import type { DomainLevel } from "./staffing-assign.server";

export async function listBoardWaitlist(termId: string): Promise<BoardWaitlistEntry[]> {
  const entries = (await listActiveWaitlistEntries()).filter(
    (e) => e.cycle.applicants === "Students" && e.startTermId === termId,
  );
  return Promise.all(
    entries.map(async (e) => ({
      domainApplicationId: e.domainApplicationId,
      userId: e.applicant.userId,
      firstName: e.applicant.firstName ?? "",
      lastName: e.applicant.lastName ?? "",
      email: e.applicant.dartmouthEmail,
      photoUrl: await resolvePhotoUrl(e.applicant.photoUrl),
      domainId: e.domain.id,
      domainName: e.domain.displayName ?? e.domain.name,
      rank: e.rank,
      cycleName: e.cycle.name,
    })),
  );
}

export async function nonMemberIds(userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const members = await prisma.dALIMember.findMany({
    where: { userId: { in: userIds } },
    select: { userId: true },
  });
  const memberIds = new Set(members.map((m) => m.userId));
  return new Set(userIds.filter((id) => !memberIds.has(id)));
}

export async function possibleHireProblem(a: {
  userId: string;
  termId: string;
  domains: DomainLevel[];
}): Promise<string | null> {
  if ((await nonMemberIds([a.userId])).size === 0) return null;
  const entries = (await listBoardWaitlist(a.termId)).filter((e) => e.userId === a.userId);
  if (entries.length === 0) {
    return "Only members and people on this term's waitlist can be staffed.";
  }
  for (const d of a.domains) {
    if (!entries.some((e) => e.domainId === d.domainId)) {
      return "A possible hire can only be placed in a domain they're waitlisted for.";
    }
    if (d.level !== "P1") return "A possible hire is placed at P1.";
  }
  return null;
}

export async function possibleHireBlockers(cycleId: string, projectId: string): Promise<string[]> {
  const rows = await prisma.staffingAssignment.findMany({
    where: { staffingCycleId: cycleId, projectId, status: { in: ["Proposed", "Confirmed"] } },
    select: { userId: true },
    distinct: ["userId"],
  });
  const ids = [...(await nonMemberIds(rows.map((r) => r.userId)))];
  if (ids.length === 0) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { firstName: true, lastName: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  return users.map((u) => `${u.firstName} ${u.lastName}`.trim());
}
