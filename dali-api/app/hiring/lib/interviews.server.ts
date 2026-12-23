import type { Interview } from "~/generated/prisma/client";
import { emit, memberActor, withEvents, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { createRoomBooking } from "~/rooms/lib/rooms.server";
import { assignInterviewers, releaseInterviewRoom } from "~/hiring/lib/scheduling";
import { interviewChangeDeadlines } from "~/hiring/lib/interview-time";
import { getInterviewerRecipients } from "~/hiring/lib/interview-emails";
import { getActiveInterviewerUserIds } from "~/hiring/lib/interview-notifications";
import { modeOfInterview } from "~/hiring/lib/applicant-interview.server";

export type InterviewCancelBy = "admin" | "applicant" | "withdrawal" | "rescheduled";

type CancellableInterview = Pick<
  Interview,
  "id" | "applicationCycleId" | "domainApplicationId" | "startTime" | "roomBookingId"
> & { roomBooking?: { userId: string } | null };

export async function cancelInterview(
  args: {
    interview: CancellableInterview;
    by: InterviewCancelBy;
    actorId: string;
    notifyApplicant?: boolean;
    request?: Request;
  },
  tx: EventTx,
): Promise<Interview> {
  const { interview } = args;
  const row = await tx.interview.update({
    where: { id: interview.id },
    data: { status: args.by === "admin" ? "CancelledByAdmin" : "CancelledByApplicant" },
  });
  await tx.interviewAssignment.updateMany({
    where: { interviewId: interview.id, status: "Active" },
    data: { status: "Declined" },
  });
  await releaseInterviewRoom(interview, tx);
  await emit(tx, {
    type: "hiring.interview.cancelled",
    entityId: interview.id,
    actor: memberActor(args.actorId),
    data: { cycleId: interview.applicationCycleId, domainApplicationId: interview.domainApplicationId, by: args.by },
    auditMetadata: {
      startTime: interview.startTime.toISOString(),
      ...(args.notifyApplicant === undefined ? {} : { notifyApplicant: args.notifyApplicant }),
    },
    request: args.request,
  });
  return row;
}

export async function completeInterview(args: {
  interview: Pick<Interview, "id" | "status" | "applicationCycleId" | "domainApplicationId">;
  recommendation: string;
  recommendationNotes: string | null;
  actorId: string;
  request?: Request;
}): Promise<Interview> {
  const { interview } = args;
  return withEventsTx(undefined, async (tx) => {
    const updated = await tx.interview.update({
      where: { id: interview.id },
      data: {
        status: "Completed",
        recommendation: args.recommendation,
        recommendationNotes: args.recommendationNotes,
      },
    });
    if (interview.status !== "Completed") {
      await emit(tx, {
        type: "hiring.interview.completed",
        entityId: interview.id,
        actor: memberActor(args.actorId),
        data: { cycleId: interview.applicationCycleId, domainApplicationId: interview.domainApplicationId },
        auditMetadata: { recommendation: args.recommendation },
        request: args.request,
      });
    }
    return updated;
  });
}

export async function reopenInterview(args: {
  interview: Pick<Interview, "id" | "applicationCycleId" | "domainApplicationId">;
  actorId: string;
  request?: Request;
}): Promise<Interview> {
  const { interview } = args;
  return withEventsTx(undefined, async (tx) => {
    const updated = await tx.interview.update({ where: { id: interview.id }, data: { status: "Scheduled" } });
    await emit(tx, {
      type: "hiring.interview.reopened",
      entityId: interview.id,
      actor: memberActor(args.actorId),
      data: { cycleId: interview.applicationCycleId, domainApplicationId: interview.domainApplicationId },
      request: args.request,
    });
    return updated;
  });
}

export async function reopenInterviewScheduling(args: {
  domainApplicationId: string;
  cycleId: string;
  roundId: string;
  interviewIds: string[];
  actorId: string;
  request?: Request;
}): Promise<void> {
  await withEventsTx(undefined, async (tx) => {
    await tx.interview.updateMany({
      where: { id: { in: args.interviewIds }, status: "CancelledByApplicant" },
      data: { status: "CancelledByAdmin" },
    });
    await emit(tx, {
      type: "hiring.interview.scheduling_reopened",
      entityId: args.domainApplicationId,
      actor: memberActor(args.actorId),
      data: { cycleId: args.cycleId, domainApplicationId: args.domainApplicationId, interviewRoundId: args.roundId },
      auditMetadata: { interviewIds: args.interviewIds },
      request: args.request,
    });
  });
}

export class LocationChangeError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function changeInterviewLocation(args: {
  interview: Pick<Interview, "id" | "applicationCycleId" | "domainApplicationId" | "startTime" | "endTime" | "roomBookingId"> & {
    roomBooking?: { userId: string } | null;
  };
  roomId: string | null;
  actorId: string;
  request?: Request;
}): Promise<Interview> {
  const { interview, roomId } = args;
  return withEvents(
    async (tx) => {
      if (roomId) {
        const room = await tx.room.findUnique({ where: { id: roomId }, select: { id: true, archivedAt: true } });
        if (!room || room.archivedAt) throw new LocationChangeError("Room not found", 404);
        const inCycle = await tx.interviewConfig.findFirst({
          where: { applicationCycleId: interview.applicationCycleId, rooms: { some: { id: roomId } } },
          select: { id: true },
        });
        if (!inCycle) throw new LocationChangeError("Room is not set up for this cycle", 400);
      }

      await releaseInterviewRoom(interview, tx);

      let roomBookingId: string | null = null;
      if (roomId) {
        const assignment = await tx.interviewAssignment.findFirst({
          where: { interviewId: interview.id, role: "InDomain", status: "Active" },
          select: { cycleInterviewer: { select: { userId: true } } },
        });
        if (!assignment) throw new LocationChangeError("No active in-domain interviewer on this interview", 400);
        const booked = await createRoomBooking(
          {
            roomId,
            userId: assignment.cycleInterviewer.userId,
            start: interview.startTime,
            end: interview.endTime,
            title: "Interview",
            source: "Interview",
            applicationCycleId: interview.applicationCycleId,
          },
          tx,
        );
        if (!booked.ok) throw new LocationChangeError(booked.error, booked.status);
        roomBookingId = booked.value.id;
      }

      const updated = await tx.interview.update({ where: { id: interview.id }, data: { roomId, roomBookingId } });
      await emit(tx, {
        type: "hiring.interview.location_changed",
        entityId: interview.id,
        actor: memberActor(args.actorId),
        data: { cycleId: interview.applicationCycleId, domainApplicationId: interview.domainApplicationId },
        request: args.request,
      });
      return updated;
    },
    { isolationLevel: "Serializable" },
  );
}

export const SEAT_CONFLICT = "__CONFLICT__";

export async function reassignInterviewSeat(args: {
  interview: Pick<Interview, "id" | "applicationCycleId" | "interviewRoundId" | "domainApplicationId" | "startTime" | "endTime">;
  assignment: { id: string; interviewId: string; role: "InDomain" | "CrossDomain"; cycleInterviewerId: string };
  newCycleInterviewerId: string;
  newInterviewerUserId: string;
  calendarOverride?: string;
  actorId: string;
  request?: Request;
}): Promise<string> {
  const { interview, assignment } = args;
  return withEvents(
    async (tx) => {
      const config = await tx.interviewConfig.findUnique({
        where: {
          applicationCycleId_interviewRoundId: {
            applicationCycleId: interview.applicationCycleId,
            interviewRoundId: interview.interviewRoundId,
          },
        },
      });
      const bufferMs = (config?.bufferMinutes ?? 15) * 60_000;
      const bufferedStart = new Date(interview.startTime.getTime() - bufferMs);
      const bufferedEnd = new Date(interview.endTime.getTime() + bufferMs);

      const conflict = await tx.interviewAssignment.findFirst({
        where: {
          status: "Active",
          cycleInterviewer: { userId: args.newInterviewerUserId },
          interview: {
            id: { not: interview.id },
            status: "Scheduled",
            startTime: { lt: bufferedEnd },
            endTime: { gt: bufferedStart },
          },
        },
      });
      if (conflict) throw new Error(SEAT_CONFLICT);

      await tx.interviewAssignment.update({ where: { id: assignment.id }, data: { status: "Replaced" } });
      const created = await tx.interviewAssignment.create({
        data: {
          interviewId: assignment.interviewId,
          cycleInterviewerId: args.newCycleInterviewerId,
          role: assignment.role,
          status: "Active",
        },
        select: { id: true },
      });
      await emit(tx, {
        type: "hiring.interview.reassigned",
        entityId: interview.id,
        actor: memberActor(args.actorId),
        data: { cycleId: interview.applicationCycleId, domainApplicationId: interview.domainApplicationId },
        auditMetadata: {
          oldCycleInterviewerId: assignment.cycleInterviewerId,
          newCycleInterviewerId: args.newCycleInterviewerId,
          oldAssignmentId: assignment.id,
          newAssignmentId: created.id,
          ...(args.calendarOverride ? { calendarOverride: args.calendarOverride } : {}),
        },
        request: args.request,
      });
      return created.id;
    },
    { isolationLevel: "Serializable" },
  );
}

export const NO_ACTIVE_INTERVIEW = "__NO_ACTIVE_INTERVIEW__";
export const TOO_LATE_TO_RESCHEDULE = "__TOO_LATE_TO_RESCHEDULE__";
export const TOO_SOON_TO_BOOK = "__TOO_SOON_TO_BOOK__";

export async function rescheduleInterview(args: {
  domainApplicationId: string;
  applicantUserId: string;
  newStart: Date;
  request?: Request;
}) {
  return withEvents(
    async (tx) => {
      const current = await tx.interview.findFirst({
        where: {
          domainApplicationId: args.domainApplicationId,
          domainApplication: { application: { userId: args.applicantUserId } },
          status: "Scheduled",
        },
        include: {
          domainApplication: { select: { domainId: true } },
          roomBooking: { select: { userId: true } },
        },
      });
      if (!current) throw new Error(NO_ACTIVE_INTERVIEW);

      const config = await tx.interviewConfig.findUnique({
        where: {
          applicationCycleId_interviewRoundId: {
            applicationCycleId: current.applicationCycleId,
            interviewRoundId: current.interviewRoundId,
          },
        },
      });
      if (new Date() > interviewChangeDeadlines(current.startTime, config).rescheduleBy) {
        throw new Error(TOO_LATE_TO_RESCHEDULE);
      }

      const bookingNoticeHours = config?.bookingNoticeHours ?? 12;
      const earliestBookable = new Date(Date.now() + bookingNoticeHours * 60 * 60_000);
      if (args.newStart < earliestBookable) throw new Error(TOO_SOON_TO_BOOK);

      const durationMs = config
        ? config.slotDurationMinutes * 60_000
        : current.endTime.getTime() - current.startTime.getTime();
      const newEnd = new Date(args.newStart.getTime() + durationMs);
      const mode = modeOfInterview(current);

      const oldInterviewers = await getInterviewerRecipients(current.id, tx);
      const oldInterviewerUserIds = await getActiveInterviewerUserIds(current.id, tx);

      await cancelInterview(
        { interview: current, by: "rescheduled", actorId: args.applicantUserId, request: args.request },
        tx,
      );

      const created = await assignInterviewers(
        current.applicationCycleId,
        current.interviewRoundId,
        current.domainApplicationId,
        [current.domainApplication.domainId],
        args.newStart,
        newEnd,
        tx,
        mode,
        { userId: args.applicantUserId, request: args.request },
      );

      await emit(tx, {
        type: "hiring.interview.rescheduled",
        entityId: created.id,
        actor: memberActor(args.applicantUserId),
        data: {
          cycleId: created.applicationCycleId,
          domainApplicationId: args.domainApplicationId,
          previousInterviewId: current.id,
        },
        auditMetadata: { startTime: args.newStart.toISOString(), mode },
        request: args.request,
      });

      return {
        newInterview: created,
        oldInterviewId: current.id,
        oldCalendarEventId: current.calendarEventId,
        oldInterviewers,
        oldInterviewerUserIds,
      };
    },
    { isolationLevel: "Serializable" },
  );
}
