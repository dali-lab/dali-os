import { emit, memberActor, withEvents, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";
import { closedDomainIdsForCycle } from "~/hiring/lib/application-lock.server";
import { cancelInterview } from "~/hiring/lib/interviews.server";
import { getInterviewerRecipients, sendInterviewCancelEmails } from "~/hiring/lib/interview-emails";
import { deprovisionInterviewMeet } from "~/hiring/lib/interview-meet";
import { getActiveInterviewerUserIds, notifyInterviewCancelled } from "~/hiring/lib/interview-notifications";

export async function submitApplication(args: {
  applicationId: string;
  cycleId: string;
  userId: string;
  domainIds: string[];
  request?: Request;
}, outer?: EventTx): Promise<{ firstSubmission: boolean }> {
  return withEventsTx(outer, async (tx) => {
    const latest = await tx.applicationStatusUpdate.findFirst({
      where: { applicationId: args.applicationId },
      orderBy: { createdAt: "desc" },
      select: { newStatus: true },
    });
    const existing =
      latest?.newStatus !== "Draft" &&
      (await tx.applicationStatusUpdate.findFirst({
        where: { applicationId: args.applicationId, newStatus: "Submitted" },
      }));
    if (existing) return { firstSubmission: false };
    await tx.applicationStatusUpdate.create({
      data: { applicationId: args.applicationId, newStatus: "Submitted", userId: args.userId },
    });
    await emit(tx, {
      type: "hiring.application.submitted",
      entityId: args.applicationId,
      actor: memberActor(args.userId),
      data: { cycleId: args.cycleId, domainIds: args.domainIds },
      request: args.request,
    });
    return { firstSubmission: true };
  });
}

export async function withdrawApplication(args: {
  applicationId: string;
  cycleId: string;
  userId: string;
  request?: Request;
}): Promise<{ withdrawn: boolean }> {
  const cancelled = await withEvents(async (tx) => {
    const latest = await tx.applicationStatusUpdate.findFirst({
      where: { applicationId: args.applicationId },
      orderBy: { createdAt: "desc" },
      select: { newStatus: true },
    });
    if (latest?.newStatus === "Withdrawn") return null;
    await tx.applicationStatusUpdate.create({
      data: { applicationId: args.applicationId, userId: args.userId, newStatus: "Withdrawn" },
    });

    const scheduled = await tx.interview.findMany({
      where: {
        status: "Scheduled",
        applicationCycleId: args.cycleId,
        domainApplication: { applicationId: args.applicationId },
      },
      select: {
        id: true,
        applicationCycleId: true,
        domainApplicationId: true,
        startTime: true,
        calendarEventId: true,
        roomBookingId: true,
        roomBooking: { select: { userId: true } },
      },
    });

    const cancelledInterviews = [];
    for (const iv of scheduled) {
      cancelledInterviews.push({
        ...iv,
        interviewers: await getInterviewerRecipients(iv.id, tx),
        interviewerUserIds: await getActiveInterviewerUserIds(iv.id, tx),
      });
    }
    for (const iv of scheduled) {
      await cancelInterview({ interview: iv, by: "withdrawal", actorId: args.userId, request: args.request }, tx);
    }

    await emit(tx, {
      type: "hiring.application.withdrawn",
      entityId: args.applicationId,
      actor: memberActor(args.userId),
      data: { cycleId: args.cycleId, cancelledInterviews: cancelledInterviews.length },
      request: args.request,
    });
    return cancelledInterviews;
  });

  if (!cancelled) return { withdrawn: false };

  for (const { id, domainApplicationId, calendarEventId, interviewers, interviewerUserIds } of cancelled) {
    await deprovisionInterviewMeet({ id, calendarEventId });
    sendInterviewCancelEmails(id, domainApplicationId, interviewers).catch(() => {});
    notifyInterviewCancelled({
      interviewId: id,
      interviewerUserIds,
      reason: "applicant",
      createdByUserId: args.userId,
    }).catch(() => {});
  }
  return { withdrawn: true };
}

/** Reopening starts the application over: a domain counts again once it is sent again. */
export async function reopenApplication(args: { applicationId: string; cycleId: string; userId: string }): Promise<void> {
  const cycle = await prisma.applicationCycle.findUniqueOrThrow({
    where: { id: args.cycleId },
    select: { closeDate: true },
  });
  const closedDomainIds = await closedDomainIdsForCycle(args.cycleId, cycle);
  await withEventsTx(undefined, async (tx) => {
    const withdrawal = await tx.applicationStatusUpdate.findFirst({
      where: { applicationId: args.applicationId, newStatus: "Withdrawn" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    await tx.applicationStatusUpdate.create({
      data: { applicationId: args.applicationId, newStatus: "Draft", userId: args.userId },
    });
    await tx.domainApplication.updateMany({
      where: {
        applicationId: args.applicationId,
        domainId: { notIn: [...closedDomainIds] },
        decisions: { none: { stage: "Released" } },
        OR: [{ closureReason: null }, { closureReason: "WithdrawnByApplicant" }],
      },
      data: { submittedAt: null, closureReason: null, closedAt: null },
    });
    if (withdrawal) {
      // Only interviews the withdrawal itself cancelled; one the applicant cancelled before that still needs a lead.
      await tx.interview.updateMany({
        where: {
          domainApplication: { applicationId: args.applicationId },
          status: "CancelledByApplicant",
          updatedAt: { gte: withdrawal.createdAt },
        },
        data: { status: "CancelledByAdmin" },
      });
    }
  });
}

export async function setApplicationHiringNote(args: {
  applicationId: string;
  cycleId: string;
  note: string | null;
  actorId: string;
  request?: Request;
}): Promise<void> {
  await withEvents(async (tx) => {
    await tx.application.update({ where: { id: args.applicationId }, data: { hiringNote: args.note } });
    await emit(tx, {
      type: "hiring.application.note.updated",
      entityId: args.applicationId,
      actor: memberActor(args.actorId),
      data: { cycleId: args.cycleId },
      request: args.request,
    });
  });
}
