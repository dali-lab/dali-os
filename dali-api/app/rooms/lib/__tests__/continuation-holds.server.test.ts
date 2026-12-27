import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  prisma: { roomBooking: { findMany: vi.fn(), updateMany: vi.fn(), update: vi.fn() } },
  truncate: vi.fn(),
  book: vi.fn(),
  claim: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: h.prisma }));
vi.mock("~/rooms/lib/rooms.server", () => ({
  truncateEventRoomBookings: h.truncate,
  bookRoomsForEvent: h.book,
  claimEventRoomBookings: h.claim,
}));

import { moveHoldsAfterCommit, moveHoldsToContinuation, type HoldMove } from "~/rooms/lib/continuation-holds.server";

const move: HoldMove = {
  sourceEventId: "evt1",
  continuationEventId: "evt1_R20261020T140000",
  cut: new Date("2026-10-20T14:00:00Z"),
  start: new Date("2026-10-20T15:00:00Z"),
  end: new Date("2026-10-20T16:00:00Z"),
  recurrenceRule: "FREQ=WEEKLY;BYDAY=TU",
  title: "Weekly sync",
};
const hold = (id: string, userId: string, roomId: string) => ({
  id,
  userId,
  roomId,
  title: null,
  recurrenceRule: "FREQ=WEEKLY;BYDAY=TU",
  seriesEnd: new Date("2026-12-01T00:00:00Z"),
});

beforeEach(() => {
  vi.resetAllMocks();
  h.truncate.mockResolvedValue({ ok: true, value: null });
  h.book.mockResolvedValue({ ok: true, value: ["new1"] });
});

describe("moveHoldsToContinuation", () => {
  it("only looks at live series holds that still have occurrences at or after the cut", async () => {
    h.prisma.roomBooking.findMany.mockResolvedValue([]);
    await moveHoldsToContinuation(move);
    expect(h.prisma.roomBooking.findMany.mock.calls[0]![0].where).toMatchObject({
      sourceEventId: "evt1",
      cancelledAt: null,
      recurrenceRule: { not: null },
      seriesEnd: { gte: move.cut },
    });
  });

  it("re-tags single holds at or after the cut", async () => {
    h.prisma.roomBooking.findMany.mockResolvedValue([]);
    await moveHoldsToContinuation(move);
    expect(h.prisma.roomBooking.updateMany).toHaveBeenCalledWith({
      where: { sourceEventId: "evt1", cancelledAt: null, recurrenceRule: null, start: { gte: move.cut } },
      data: { sourceEventId: "evt1_R20261020T140000" },
    });
  });

  it("truncates a user's holds at the cut, books the same rooms on the continuation and claims them", async () => {
    h.prisma.roomBooking.findMany.mockResolvedValue([hold("h1", "u1", "r1"), hold("h2", "u1", "r2")]);
    await moveHoldsToContinuation(move);
    expect(h.truncate).toHaveBeenCalledWith("u1", "evt1", move.cut, ["h1", "h2"]);
    expect(h.book).toHaveBeenCalledWith({
      roomIds: ["r1", "r2"],
      userId: "u1",
      start: move.start,
      end: move.end,
      title: "Weekly sync",
      recurrenceRule: move.recurrenceRule,
    });
    expect(h.claim).toHaveBeenCalledWith(["new1"], "evt1_R20261020T140000");
  });

  it("puts the old holds back when the new time is taken", async () => {
    h.prisma.roomBooking.findMany.mockResolvedValue([hold("h1", "u1", "r1")]);
    h.book.mockResolvedValue({ ok: false, error: "taken", status: 409 });
    await moveHoldsToContinuation(move);
    expect(h.prisma.roomBooking.update).toHaveBeenCalledWith({
      where: { id: "h1" },
      data: { recurrenceRule: "FREQ=WEEKLY;BYDAY=TU", seriesEnd: new Date("2026-12-01T00:00:00Z"), cancelledAt: null, cancelledByUserId: null },
    });
    expect(h.claim).not.toHaveBeenCalled();
  });

  it("leaves the holds alone when truncating fails", async () => {
    h.prisma.roomBooking.findMany.mockResolvedValue([hold("h1", "u1", "r1")]);
    h.truncate.mockResolvedValue({ ok: false, error: "x", status: 400 });
    await moveHoldsToContinuation(move);
    expect(h.book).not.toHaveBeenCalled();
  });
});

describe("moveHoldsAfterCommit", () => {
  it("skips empty moves and keeps going when one throws", async () => {
    h.prisma.roomBooking.updateMany.mockRejectedValueOnce(new Error("boom"));
    h.prisma.roomBooking.findMany.mockResolvedValue([]);
    await moveHoldsAfterCommit([null, undefined, move, move]);
    expect(h.prisma.roomBooking.updateMany).toHaveBeenCalledTimes(2);
  });
});
