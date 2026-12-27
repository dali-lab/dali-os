import { prisma } from "~/lib/db.server";
import type { BookingSave } from "./booking-request";
import type { EmsBookingSource } from "./sources/types";

export type SaveEmsBookingsResult =
  | { ok: true; saved: string[]; skipped: string[] }
  | { ok: false; status: 404; error: string };

export async function saveEmsBookings(
  source: EmsBookingSource,
  id: string,
  body: BookingSave,
  userId: string,
): Promise<SaveEmsBookingsResult> {
  const sessionIds = body.sessions.map((s) => s.sessionId);
  if (!(await source.sessionIdsBelongTo(id, sessionIds))) {
    return { ok: false, status: 404, error: "A session isn't part of this offering." };
  }
  const field = source.linkField;

  return prisma.$transaction(async (tx) => {
    const existing = await tx.emsBooking.findMany({
      where: { [field]: { in: sessionIds } },
      select: { id: true, approvalStatus: true, [field]: true },
    });
    const bySession = new Map(existing.map((b) => [(b as Record<string, unknown>)[field] as string, b]));

    const saved: string[] = [];
    const skipped: string[] = [];
    for (const s of body.sessions) {
      const prior = bySession.get(s.sessionId);
      if (prior && prior.approvalStatus !== "Denied") {
        skipped.push(s.sessionId);
        continue;
      }
      const data = {
        emsReservationId: body.emsReservationId,
        emsSummaryLink: body.emsSummaryLink,
        emsRoomId: s.emsRoomId,
        roomName: s.roomName,
        approvalStatus: s.approvalStatus,
        bookedById: userId,
      };
      if (prior) {
        await tx.emsBooking.update({ where: { id: prior.id }, data });
      } else {
        await tx.emsBooking.create({ data: { ...data, [field]: s.sessionId } });
      }
      await source.applyRoom(tx, s.sessionId, s.roomName);
      saved.push(s.sessionId);
    }
    return { ok: true as const, saved, skipped };
  });
}
