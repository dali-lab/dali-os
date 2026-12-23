// "New member" cohort: accepted (a Released Accepted decision) in any Students
// or Interns cycle, with no Core or non-intern project staffing before the term.
// Staffing on an intern-program domain doesn't count, so an intern who joins
// the lab is still new in their first full term.

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { effectiveStartTermId } from "~/hiring/lib/start-terms";
import type { CycleApplicants } from "~/generated/prisma/enums";

const NEW_MEMBER_GROUPS: CycleApplicants[] = ["Students", "Interns"];

const ACCEPTED_APPLICATION = {
  applicationCycle: { applicants: { in: NEW_MEMBER_GROUPS } },
  domainApplications: {
    some: { selected: true, decisions: { some: { stage: "Released", type: "Accepted" } } },
  },
} as const;

async function termSortKey(termId: string | undefined): Promise<number | null> {
  if (termId) {
    const term = await prisma.term.findUnique({ where: { id: termId }, select: { sortKey: true } });
    return term?.sortKey ?? null;
  }
  return (await currentTerm())?.sortKey ?? null;
}

function earlierStaffingWhere(sortKey: number | null) {
  const term = sortKey === null ? {} : { term: { sortKey: { lt: sortKey } } };
  return {
    OR: [
      { projectAssignments: { some: { ...term, domain: { isInternProgram: false } } } },
      { coreAssignments: { some: term } },
    ],
  };
}

// The userIds who are new members in `termId` (the current term when omitted).
export async function getNewMemberCohortIds(termId?: string): Promise<Set<string>> {
  const [sortKey, apps] = await Promise.all([
    termSortKey(termId),
    prisma.application.findMany({
      where: ACCEPTED_APPLICATION,
      select: { userId: true },
      distinct: ["userId"],
    }),
  ]);
  if (apps.length === 0) return new Set();
  const returning = await prisma.user.findMany({
    where: { id: { in: apps.map((a) => a.userId) }, ...earlierStaffingWhere(sortKey) },
    select: { id: true },
  });
  const returningIds = new Set(returning.map((u) => u.id));
  return new Set(apps.map((a) => a.userId).filter((id) => !returningIds.has(id)));
}

// The cohort members who belong to `termId` itself: they start in it or are staffed in it.
export async function getNewMemberIdsForTerm(termId: string): Promise<string[]> {
  const cohort = await getNewMemberCohortIds(termId);
  if (cohort.size === 0) return [];
  const userId = { in: [...cohort] };
  const [apps, project, core] = await Promise.all([
    prisma.application.findMany({
      where: { userId, ...ACCEPTED_APPLICATION },
      select: {
        userId: true,
        startTermId: true,
        applicationCycle: { select: { termId: true, startTermIds: true } },
      },
    }),
    prisma.projectAssignment.findMany({ where: { termId, userId }, select: { userId: true } }),
    prisma.coreAssignment.findMany({ where: { termId, userId }, select: { userId: true } }),
  ]);
  const starting = apps.filter((a) => effectiveStartTermId(a, a.applicationCycle) === termId);
  return [...new Set([...starting, ...project, ...core].map((r) => r.userId))];
}

export async function isNewMemberCohort(userId: string, termId?: string): Promise<boolean> {
  const [sortKey, app] = await Promise.all([
    termSortKey(termId),
    prisma.application.findFirst({ where: { userId, ...ACCEPTED_APPLICATION }, select: { id: true } }),
  ]);
  if (!app) return false;
  const returning = await prisma.user.findFirst({
    where: { id: userId, ...earlierStaffingWhere(sortKey) },
    select: { id: true },
  });
  return returning === null;
}
