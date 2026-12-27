import { prisma } from "~/lib/db.server";
import { bookRoomsForEvent, claimEventRoomBookings, truncateEventRoomBookings } from "~/rooms/lib/rooms.server";

export type HoldMove = {
  sourceEventId: string;
  continuationEventId: string;
  cut: Date;
  start: Date;
  end: Date;
  recurrenceRule: string | null;
  title: string;
};

export async function moveHoldsToContinuation(move: HoldMove): Promise<void> {
  const { sourceEventId, continuationEventId, cut } = move;
  await prisma.roomBooking.updateMany({
    where: { sourceEventId, cancelledAt: null, recurrenceRule: null, start: { gte: cut } },
    data: { sourceEventId: continuationEventId },
  });
  const holds = await prisma.roomBooking.findMany({
    where: { sourceEventId, cancelledAt: null, recurrenceRule: { not: null }, seriesEnd: { gte: cut } },
    select: { id: true, userId: true, roomId: true, title: true, recurrenceRule: true, seriesEnd: true },
  });
  const byUser = new Map<string, typeof holds>();
  for (const hold of holds) byUser.set(hold.userId, [...(byUser.get(hold.userId) ?? []), hold]);

  for (const [userId, owned] of byUser) {
    const truncated = await truncateEventRoomBookings(userId, sourceEventId, cut, owned.map((h) => h.id));
    if (!truncated.ok) {
      console.error(`room holds for ${sourceEventId} not moved: ${truncated.error}`);
      continue;
    }
    const booked = await bookRoomsForEvent({
      roomIds: [...new Set(owned.map((h) => h.roomId))],
      userId,
      start: move.start,
      end: move.end,
      title: owned[0]!.title ?? move.title,
      recurrenceRule: move.recurrenceRule,
    });
    if (!booked.ok) {
      console.error(`room holds for ${sourceEventId} not moved to ${continuationEventId}: ${booked.error}`);
      for (const hold of owned) {
        await prisma.roomBooking.update({
          where: { id: hold.id },
          data: { recurrenceRule: hold.recurrenceRule, seriesEnd: hold.seriesEnd, cancelledAt: null, cancelledByUserId: null },
        });
      }
      continue;
    }
    await claimEventRoomBookings(booked.value, continuationEventId);
  }
}

export async function moveHoldsAfterCommit(moves: (HoldMove | null | undefined)[]): Promise<void> {
  for (const move of moves) {
    if (!move) continue;
    try {
      await moveHoldsToContinuation(move);
    } catch (err) {
      console.error(`room holds for ${move.sourceEventId} not moved`, err);
    }
  }
}
