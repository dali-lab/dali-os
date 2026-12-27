import { prisma } from "~/lib/db.server";
import { hasCycleAccess, isCore, isCycleAdmin, isDomainLeadForCycle } from "~/lib/roles";
import { confidentialityCleared, getCycleConfidentialityState } from "~/hiring/lib/confidentiality";
import type { EventRedactor, EventRow, VisibilityRule } from "../types";
import { keyedBy } from "../visibility-keys";
import { applicationBlindLabel } from "~/hiring/lib/anonymization.server";
import { seesAllCycleDomains } from "~/hiring/lib/cycle-access.server";

function cycleIdOf(event: EventRow): string | null {
  const data = event.data as { cycleId?: unknown } | null;
  return typeof data?.cycleId === "string" ? data.cycleId : null;
}

type Applicant = { applicationId: string; userId: string };
const APPLICANT = { application: { select: { id: true, userId: true } } } as const;

async function applicantOf(event: EventRow): Promise<Applicant | null> {
  const from = (application: { id: string; userId: string } | undefined) =>
    application ? { applicationId: application.id, userId: application.userId } : null;
  switch (event.entityType) {
    case "Application": {
      const row = await prisma.application.findUnique({ where: { id: event.entityId }, select: { id: true, userId: true } });
      return from(row ?? undefined);
    }
    case "DomainApplication": {
      const row = await prisma.domainApplication.findUnique({
        where: { id: event.entityId },
        select: APPLICANT,
      });
      return from(row?.application);
    }
    case "Interview": {
      const row = await prisma.interview.findUnique({
        where: { id: event.entityId },
        select: { domainApplication: { select: APPLICANT } },
      });
      return from(row?.domainApplication.application);
    }
    case "Decision": {
      const row = await prisma.decision.findUnique({
        where: { id: event.entityId },
        select: { domainApplication: { select: APPLICANT } },
      });
      return from(row?.domainApplication.application);
    }
    default:
      return null;
  }
}

export async function applicantUserIdOf(event: EventRow): Promise<string | null> {
  return (await applicantOf(event))?.userId ?? null;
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

/** During blind review, takes out what says who the applicant is, and the domains a reviewer doesn't review. The applicant sees their own events in full. */
const blindApplicant: EventRedactor = async (event, viewer, request) => {
  const applicant = await applicantOf(event);
  if (applicant?.userId === viewer.userId) return event;
  const byApplicant = !applicant || event.actorId === applicant.userId;
  const data = { ...(event.data as Record<string, unknown> | null) };
  if (!byApplicant && !("applicantUserId" in data) && !("domainIds" in data)) return event;

  const cycleId = cycleIdOf(event);
  if (applicant && cycleId && !(await applicationBlindLabel({ cycleId, applicationId: applicant.applicationId }))) {
    return event;
  }
  if ("applicantUserId" in data) data.applicantUserId = "";
  if (Array.isArray(data.domainIds) && !(cycleId && (await seesAllCycleDomains(viewer.userId, cycleId, request)))) {
    const reviewed = await prisma.cycleReviewer.findMany({
      where: { userId: viewer.userId, applicationCycleId: cycleId ?? "" },
      select: { domainId: true },
    });
    data.domainIds = data.domainIds.filter((id) => reviewed.some((r) => r.domainId === id));
  }
  return { ...event, actorId: byApplicant ? null : event.actorId, data };
};

export const HIRING_REDACTION: Record<string, EventRedactor> = {
  "hiring-applicant-or-staff": blindApplicant,
  "hiring-applicant-or-admin": blindApplicant,
};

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
