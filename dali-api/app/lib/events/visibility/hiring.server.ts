import { prisma } from "~/lib/db.server";
import { hasCycleAccess, isCore, isCycleAdmin, isDomainLeadForCycle } from "~/lib/roles";
import { confidentialityCleared, getCycleConfidentialityState } from "~/hiring/lib/confidentiality";
import type { EventRow, VisibilityRule } from "../types";
import { keyedBy } from "../visibility-keys";

function cycleIdOf(event: EventRow): string | null {
  const data = event.data as { cycleId?: unknown } | null;
  return typeof data?.cycleId === "string" ? data.cycleId : null;
}

export async function applicantUserIdOf(event: EventRow): Promise<string | null> {
  switch (event.entityType) {
    case "Application": {
      const row = await prisma.application.findUnique({ where: { id: event.entityId }, select: { userId: true } });
      return row?.userId ?? null;
    }
    case "DomainApplication": {
      const row = await prisma.domainApplication.findUnique({
        where: { id: event.entityId },
        select: { application: { select: { userId: true } } },
      });
      return row?.application.userId ?? null;
    }
    case "Interview": {
      const row = await prisma.interview.findUnique({
        where: { id: event.entityId },
        select: { domainApplication: { select: { application: { select: { userId: true } } } } },
      });
      return row?.domainApplication.application.userId ?? null;
    }
    case "Decision": {
      const row = await prisma.decision.findUnique({
        where: { id: event.entityId },
        select: { domainApplication: { select: { application: { select: { userId: true } } } } },
      });
      return row?.domainApplication.application.userId ?? null;
    }
    default:
      return null;
  }
}

async function cleared(userId: string, cycleId: string): Promise<boolean> {
  return confidentialityCleared(await getCycleConfidentialityState(userId, cycleId));
}

const cycleStaff: VisibilityRule = keyedBy(["cycleId"], async (event, viewer) => {
  const cycleId = cycleIdOf(event);
  return cycleId !== null && (await hasCycleAccess(viewer.userId, cycleId)) && (await cleared(viewer.userId, cycleId));
});

const cycleAdmin: VisibilityRule = keyedBy(["cycleId"], async (event, viewer) => {
  const cycleId = cycleIdOf(event);
  return cycleId !== null && (await isCycleAdmin(viewer.userId, cycleId)) && (await cleared(viewer.userId, cycleId));
});

const cycleStaffConfidential: VisibilityRule = cycleStaff;

const applicantOrStaff: VisibilityRule = keyedBy(["cycleId"], async (event, viewer, request) => {
  if ((await applicantUserIdOf(event)) === viewer.userId) return true;
  return cycleStaffConfidential(event, viewer, request);
});

const cycleLead: VisibilityRule = keyedBy(["cycleId"], async (event, viewer) => {
  const cycleId = cycleIdOf(event);
  if (cycleId === null) return false;
  const lead = (await isCycleAdmin(viewer.userId, cycleId)) || (await isDomainLeadForCycle(viewer.userId, cycleId));
  return lead && (await cleared(viewer.userId, cycleId));
});

const applicantOrAdmin: VisibilityRule = keyedBy(["cycleId"], async (event, viewer, request) => {
  if ((await applicantUserIdOf(event)) === viewer.userId) return true;
  return cycleAdmin(event, viewer, request);
});

const reviewOwnerOrAdmin: VisibilityRule = keyedBy(["cycleId"], async (event, viewer, request) => {
  const review = await prisma.applicationReview.findUnique({
    where: { id: event.entityId },
    select: { cycleReviewer: { select: { userId: true } } },
  });
  if (review?.cycleReviewer.userId === viewer.userId) return true;
  return cycleAdmin(event, viewer, request);
});

export const HIRING_VISIBILITY = {
  "hiring-cycle-staff": cycleStaff,
  "hiring-cycle-admin": cycleAdmin,
  "hiring-cycle-staff-confidential": cycleStaffConfidential,
  "hiring-applicant-or-staff": applicantOrStaff,
  "hiring-cycle-lead": cycleLead,
  "hiring-applicant-or-admin": applicantOrAdmin,
  "hiring-review-owner-or-admin": reviewOwnerOrAdmin,
  "hiring-core": async (_event, viewer) => isCore(viewer.userId),
} as const satisfies Record<string, VisibilityRule>;
