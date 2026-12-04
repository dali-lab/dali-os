import { keyedBy } from "~/lib/events/visibility-keys";
import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { isOfferingManager } from "~/lib/offering-manager.server";
import type { EventRow, VisibilityRule } from "../types";

async function managerOrEnrolled(offeringId: string, userId: string): Promise<boolean> {
  if (await isOfferingManager(userId, offeringId)) return true;
  const application = await prisma.educationApplication.findUnique({
    where: { applicantUserId_offeringId: { applicantUserId: userId, offeringId } },
    select: { status: true },
  });
  return application?.status === "Approved";
}

const actorOrCore = async (event: EventRow, userId: string, request: Request) =>
  (event.actorId !== null && event.actorId === userId) || (await isCore(userId, request));

export const EDUCATION_VISIBILITY = {
  "education-offering-manager": (event, viewer) => isOfferingManager(viewer.userId, event.entityId),
  "education-core": (event, viewer, request) => isCore(viewer.userId, request),
  "education-core-or-actor": (event, viewer, request) => actorOrCore(event, viewer.userId, request),
  "education-session-enrolled": async (event, viewer) => {
    const row = await prisma.educationSession.findUnique({ where: { id: event.entityId }, select: { offeringId: true } });
    return row ? managerOrEnrolled(row.offeringId, viewer.userId) : false;
  },
  "education-session-manager": async (event, viewer) => {
    const row = await prisma.educationSession.findUnique({ where: { id: event.entityId }, select: { offeringId: true } });
    return row ? isOfferingManager(viewer.userId, row.offeringId) : false;
  },
  "education-application-self": async (event, viewer) => {
    const row = await prisma.educationApplication.findUnique({
      where: { id: event.entityId },
      select: { applicantUserId: true, offeringId: true },
    });
    if (!row) return false;
    return row.applicantUserId === viewer.userId || isOfferingManager(viewer.userId, row.offeringId);
  },
  "education-application-manager": async (event, viewer) => {
    const row = await prisma.educationApplication.findUnique({ where: { id: event.entityId }, select: { offeringId: true } });
    return row ? isOfferingManager(viewer.userId, row.offeringId) : false;
  },
  "education-announcement": async (event, viewer) => {
    const row = await prisma.educationAnnouncement.findUnique({ where: { id: event.entityId }, select: { offeringId: true } });
    return row ? managerOrEnrolled(row.offeringId, viewer.userId) : false;
  },
  "education-discussion": async (event, viewer) => {
    const row = await prisma.educationDiscussionPost.findUnique({ where: { id: event.entityId }, select: { offeringId: true } });
    return row ? managerOrEnrolled(row.offeringId, viewer.userId) : false;
  },
  "education-assignment": async (event, viewer) => {
    const row = await prisma.educationAssignment.findUnique({
      where: { id: event.entityId },
      select: { offeringId: true, session: { select: { offeringId: true } } },
    });
    const offeringId = row?.offeringId ?? row?.session?.offeringId;
    return offeringId ? managerOrEnrolled(offeringId, viewer.userId) : false;
  },
  "education-submission": async (event, viewer) => {
    const row = await prisma.educationSubmission.findUnique({
      where: { id: event.entityId },
      select: {
        studentId: true,
        assignment: { select: { offeringId: true, session: { select: { offeringId: true } } } },
      },
    });
    if (!row) return false;
    if (row.studentId === viewer.userId) return true;
    const offeringId = row.assignment.offeringId ?? row.assignment.session?.offeringId;
    return offeringId ? isOfferingManager(viewer.userId, offeringId) : false;
  },
  "education-certificate": async (event, viewer, request) => {
    const row = await prisma.educationCertificate.findUnique({
      where: { id: event.entityId },
      select: { application: { select: { applicantUserId: true, offeringId: true } } },
    });
    if (!row) return false;
    if (row.application.applicantUserId === viewer.userId) return true;
    return (await isCore(viewer.userId, request)) || isOfferingManager(viewer.userId, row.application.offeringId);
  },
  "education-offering-manager-of-data": keyedBy(["offeringId"], async (event, viewer) => {
    const offeringId = (event.data as { offeringId?: unknown } | null)?.offeringId;
    return typeof offeringId === "string" && (await isOfferingManager(viewer.userId, offeringId));
  }),
  "education-cecredit": keyedBy(["userId"], async (event, viewer, request) => {
    if ((event.data as { userId?: unknown } | null)?.userId === viewer.userId) return true;
    const row = await prisma.cECredit.findUnique({ where: { id: event.entityId }, select: { userId: true } });
    if (row?.userId === viewer.userId) return true;
    return actorOrCore(event, viewer.userId, request);
  }),
} as const satisfies Record<string, VisibilityRule>;
