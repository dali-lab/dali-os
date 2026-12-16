import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { buildStaffingPlans, type StaffingPlan } from "./staffing-plan";

/** Planning's tentative staffing, PI, partner deal and note for each board project. Core only. */
export async function loadStaffingPlans(args: {
  termId: string;
  projectIds: string[];
  roleRequests: { projectId: string; domainId: string; slots: number }[];
  domainNames: Map<string, string>;
}): Promise<Record<string, StaffingPlan>> {
  if (args.projectIds.length === 0) return {};
  const [projectTerms, deals, notes] = await Promise.all([
    prisma.projectTerm.findMany({
      where: { termId: args.termId, projectId: { in: args.projectIds }, piUserId: { not: null } },
      select: { projectId: true, pi: { select: { firstName: true, lastName: true } } },
    }),
    prisma.partnerApplication.findMany({
      where: {
        OR: [{ resultingProjectId: { in: args.projectIds } }, { continuesProjectId: { in: args.projectIds } }],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { resultingProjectId: true, continuesProjectId: true, fundingType: true, feeCents: true },
    }),
    prisma.planningNote.findMany({
      where: { projectId: { in: args.projectIds } },
      select: { projectId: true, body: true },
    }),
  ]);
  return buildStaffingPlans({
    projectIds: args.projectIds,
    roleRequests: args.roleRequests,
    domainNames: args.domainNames,
    pis: projectTerms.map((pt) => ({ projectId: pt.projectId, name: pt.pi ? fullName(pt.pi) || null : null })),
    deals,
    notes,
  });
}
