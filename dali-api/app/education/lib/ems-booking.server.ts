import { prisma } from "~/lib/db.server";
import type { EmsApprovalStatus } from "~/generated/prisma/enums";
import type { EventTx } from "~/lib/events/emit.server";
import { emsSummaryUrl, type EmsCancellationReminderItem, type OfferingEmsBooking } from "./ems-booking";
import { sessionEnd } from "./session-time";

export async function listOfferingEmsBookings(offeringId: string): Promise<Record<string, OfferingEmsBooking>> {
  const rows = await prisma.emsBooking.findMany({
    where: { educationSession: { offeringId } },
    select: {
      id: true,
      educationSessionId: true,
      emsReservationId: true,
      emsSummaryLink: true,
      roomName: true,
      approvalStatus: true,
    },
  });
  return Object.fromEntries(
    rows
      .filter((r) => r.educationSessionId)
      .map((r) => [
        r.educationSessionId!,
        {
          id: r.id,
          emsReservationId: r.emsReservationId,
          summaryUrl: emsSummaryUrl(r.emsSummaryLink),
          roomName: r.roomName,
          approvalStatus: r.approvalStatus,
        },
      ]),
  );
}

export async function setEducationEmsApproval(
  offeringId: string,
  bookingId: string,
  status: EmsApprovalStatus,
): Promise<boolean> {
  const { count } = await prisma.emsBooking.updateMany({
    where: { id: bookingId, educationSession: { offeringId } },
    data: { approvalStatus: status },
  });
  return count > 0;
}

export async function removeEducationEmsBookings(offeringId: string, bookingIds: string[]): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const bookings = await tx.emsBooking.findMany({
      where: { id: { in: bookingIds }, educationSession: { offeringId } },
      select: { id: true, roomName: true, educationSessionId: true },
    });
    if (bookings.length === 0) return 0;
    const { count } = await tx.emsBooking.deleteMany({ where: { id: { in: bookings.map((b) => b.id) } } });
    const sessionsByRoom = new Map<string, string[]>();
    for (const { roomName, educationSessionId } of bookings) {
      if (educationSessionId) sessionsByRoom.set(roomName, [...(sessionsByRoom.get(roomName) ?? []), educationSessionId]);
    }
    for (const [roomName, sessionIds] of sessionsByRoom) {
      await tx.educationSession.updateMany({
        where: { id: { in: sessionIds }, location: roomName },
        data: { location: null },
      });
    }
    return count;
  });
}

/** Leaves a reminder that a deleted session's room is still reserved in EMS. Past sessions and denied rooms have nothing to cancel. */
export async function remindToCancelRoom(
  db: EventTx,
  session: {
    offeringId: string;
    sequence: number;
    title: string | null;
    datetime: Date;
    endsAt: Date;
    emsBooking: {
      emsReservationId: number;
      emsSummaryLink: string | null;
      roomName: string;
      approvalStatus: EmsApprovalStatus;
    } | null;
  },
): Promise<void> {
  const booking = session.emsBooking;
  if (!booking || booking.approvalStatus === "Denied" || sessionEnd(session) <= new Date()) return;
  await db.emsCancellationReminder.create({
    data: {
      offeringId: session.offeringId,
      emsReservationId: booking.emsReservationId,
      emsSummaryLink: booking.emsSummaryLink,
      roomName: booking.roomName,
      sessionTitle: session.title ?? `Session ${session.sequence}`,
      datetime: session.datetime,
      endsAt: session.endsAt,
    },
  });
}

export async function listEmsCancellationReminders(offeringId: string): Promise<EmsCancellationReminderItem[]> {
  const rows = await prisma.emsCancellationReminder.findMany({
    where: { offeringId },
    orderBy: { datetime: "asc" },
    select: {
      id: true,
      emsReservationId: true,
      emsSummaryLink: true,
      roomName: true,
      sessionTitle: true,
      datetime: true,
      endsAt: true,
    },
  });
  return rows.map(({ emsSummaryLink, ...r }) => ({ ...r, summaryUrl: emsSummaryUrl(emsSummaryLink) }));
}

export async function clearEmsCancellationReminder(offeringId: string, reminderId: string): Promise<boolean> {
  const { count } = await prisma.emsCancellationReminder.deleteMany({ where: { id: reminderId, offeringId } });
  return count > 0;
}

export async function replaceEmsBookingsWithTypedRoom(
  db: EventTx,
  offeringId: string,
  sessionIds: string[],
  location: string | null,
): Promise<number[]> {
  const sessions = await db.educationSession.findMany({
    where: { id: { in: sessionIds }, offeringId, emsBooking: { isNot: null } },
    select: {
      offeringId: true,
      sequence: true,
      title: true,
      datetime: true,
      endsAt: true,
      emsBooking: {
        select: { id: true, emsReservationId: true, emsSummaryLink: true, roomName: true, approvalStatus: true },
      },
    },
  });
  const replaced = sessions.filter((s) => s.emsBooking && s.emsBooking.roomName !== location);
  for (const session of replaced) {
    await remindToCancelRoom(db, session);
    await db.emsBooking.delete({ where: { id: session.emsBooking!.id } });
  }
  return [...new Set(replaced.map((s) => s.emsBooking!.emsReservationId))];
}
