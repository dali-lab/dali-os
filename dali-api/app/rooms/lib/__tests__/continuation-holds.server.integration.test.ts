import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { bookRoomsForEvent, claimEventRoomBookings } from "~/rooms/lib/rooms.server";
import { moveHoldsToContinuation, type HoldMove } from "~/rooms/lib/continuation-holds.server";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const DAY0 = new Date(Math.ceil((Date.now() + HOUR) / DAY) * DAY + DAY);
const at = (day: number, hour: number) => new Date(DAY0.getTime() + day * DAY + hour * HOUR);

let userId: string;
let roomId: string;

async function hold(ext: string, rule: string | null, day = 1) {
  const booked = await bookRoomsForEvent({ roomIds: [roomId], userId, start: at(day, 10), end: at(day, 11), title: "Weekly sync", recurrenceRule: rule });
  if (!booked.ok) throw new Error(booked.error);
  await claimEventRoomBookings(booked.value, ext);
  return booked.value[0]!;
}

const move = (over: Partial<HoldMove> = {}): HoldMove => ({
  sourceEventId: "evt1",
  continuationEventId: "evt1_R",
  cut: at(15, 10),
  start: at(15, 12),
  end: at(15, 13),
  recurrenceRule: "FREQ=WEEKLY;COUNT=2",
  title: "Weekly sync",
  ...over,
});

beforeEach(async () => {
  userId = (await prisma.user.create({ data: { firstName: "Ada", lastName: "Lovelace", daliEmail: "ada@example.edu", daliMember: { create: {} } } })).id;
  roomId = (await prisma.room.create({ data: { name: "Room A" } })).id;
});

describe("moveHoldsToContinuation", () => {
  it("truncates the parent's hold before the cut and books the continuation's from the cut, on its event id", async () => {
    const parentHold = await hold("evt1", "FREQ=WEEKLY;COUNT=4");

    await moveHoldsToContinuation(move());

    const parent = await prisma.roomBooking.findUniqueOrThrow({ where: { id: parentHold } });
    expect(parent.sourceEventId).toBe("evt1");
    expect(parent.recurrenceRule).toContain("UNTIL=");
    expect(parent.seriesEnd!.getTime()).toBeLessThan(at(15, 10).getTime());
    const moved = await prisma.roomBooking.findFirstOrThrow({ where: { sourceEventId: "evt1_R", cancelledAt: null } });
    expect(moved).toMatchObject({ roomId, userId, recurrenceRule: "FREQ=WEEKLY;COUNT=2" });
    expect(moved.start).toEqual(at(15, 12));
  });

  it("leaves a hold whose series ended before the cut where it is", async () => {
    const past = await hold("evt1", "FREQ=WEEKLY;COUNT=2");

    await moveHoldsToContinuation(move());

    expect(await prisma.roomBooking.findUniqueOrThrow({ where: { id: past } })).toMatchObject({
      sourceEventId: "evt1",
      cancelledAt: null,
      recurrenceRule: "FREQ=WEEKLY;COUNT=2",
    });
    expect(await prisma.roomBooking.count({ where: { sourceEventId: "evt1_R" } })).toBe(0);
  });

  it("re-tags a single hold at or after the cut and keeps an earlier one", async () => {
    const early = await hold("evt1", null, 3);
    const late = await hold("evt1", null, 16);

    await moveHoldsToContinuation(move());

    expect((await prisma.roomBooking.findUniqueOrThrow({ where: { id: early } })).sourceEventId).toBe("evt1");
    expect((await prisma.roomBooking.findUniqueOrThrow({ where: { id: late } })).sourceEventId).toBe("evt1_R");
  });

  it("restores the parent's hold when the continuation's time is taken", async () => {
    const parentHold = await hold("evt1", "FREQ=WEEKLY;COUNT=4");
    const other = await prisma.user.create({ data: { firstName: "Grace", lastName: "Hopper", daliEmail: "grace@example.edu", daliMember: { create: {} } } });
    await bookRoomsForEvent({ roomIds: [roomId], userId: other.id, start: at(15, 12), end: at(15, 13), title: "Other" });
    const before = await prisma.roomBooking.findUniqueOrThrow({ where: { id: parentHold } });

    await moveHoldsToContinuation(move());

    const after = await prisma.roomBooking.findUniqueOrThrow({ where: { id: parentHold } });
    expect(after).toMatchObject({ recurrenceRule: before.recurrenceRule, seriesEnd: before.seriesEnd, cancelledAt: null });
    expect(await prisma.roomBooking.count({ where: { sourceEventId: "evt1_R" } })).toBe(0);
  });
});
