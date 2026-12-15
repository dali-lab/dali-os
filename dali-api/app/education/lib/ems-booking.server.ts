import { prisma } from "~/lib/db.server";
import type { EmsApprovalStatus } from "~/generated/prisma/enums";
import { EMS_ORIGIN, type OfferingEmsBooking } from "./ems-booking";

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
          summaryUrl: r.emsSummaryLink ? `${EMS_ORIGIN}${r.emsSummaryLink}` : null,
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

export async function removeEducationEmsBooking(offeringId: string, bookingId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const booking = await tx.emsBooking.findFirst({
      where: { id: bookingId, educationSession: { offeringId } },
      select: { id: true, roomName: true, educationSessionId: true },
    });
    if (!booking) return false;
    await tx.emsBooking.delete({ where: { id: booking.id } });
    if (booking.educationSessionId) {
      await tx.educationSession.updateMany({
        where: { id: booking.educationSessionId, location: booking.roomName },
        data: { location: null },
      });
    }
    return true;
  });
}
