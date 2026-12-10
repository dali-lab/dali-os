import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => {
  const prisma = {
    room: { findUnique: vi.fn(), findMany: vi.fn() },
    roomBooking: { findMany: vi.fn(), create: vi.fn(), findUnique: vi.fn(), update: vi.fn(), deleteMany: vi.fn(), updateMany: vi.fn() },
    roomBookingException: { upsert: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
    scheduledMeeting: { findMany: vi.fn() },
    $executeRaw: vi.fn(),
    $transaction: vi.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
  return { prisma };
});
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn(), isCore: vi.fn(), isCurrentMember: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { emit, emitMany } from "~/lib/events/emit.server";
import { currentTerm, isCore, isCurrentMember } from "~/lib/roles";
import { APPLICATION_TZ, getZonedParts, zonedWallTimeUtc } from "~/lib/timezone";
import {
  assertMeetingRoomsFree,
  bookRoomsForEvent,
  cancelRoomBooking,
  cancelRoomBookingAsMember,
  claimEventRoomBookings,
  createRoom,
  createRoomBooking,
  currentEvent,
  releaseCycleRoomBookings,
  releaseRoomBookings,
  updateRoom,
  updateRoomBookingAsMember,
  extendRoomBooking,
  getRoomSchedule,
  releaseEventRoomBookings,
  retimeEventRoomBookings,
  truncateEventRoomBookings,
  listBookableRooms,
  listRoomAvailability,
  listRoomConflicts,
  parseWindow,
  parseWindowParams,
  serializeScheduleItem,
  blockedBy,
  withoutCoveredHolds,
  type RoomScheduleItem,
} from "~/rooms/lib/rooms.server";

const m = prisma as unknown as {
  room: { findUnique: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
  roomBooking: {
    findMany: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    deleteMany: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };
  roomBookingException: {
    upsert: ReturnType<typeof vi.fn>;
    deleteMany: ReturnType<typeof vi.fn>;
    createMany: ReturnType<typeof vi.fn>;
  };
  $transaction: ReturnType<typeof vi.fn>;
  scheduledMeeting: { findMany: ReturnType<typeof vi.fn> };
};
const mockTerm = currentTerm as unknown as ReturnType<typeof vi.fn>;

const ada = { id: "u1", firstName: "Ada", lastName: "Lovelace", photoUrl: null };
const H = 60 * 60_000;
const DAY = 24 * H;
const at = (iso: string) => new Date(iso);
// buildRule's RRULE anchor drops milliseconds, so an occurrence resolved by
// exact originalStart match needs a whole-second "now" to compare against.
const nowSec = () => new Date(Math.floor(Date.now() / 1000) * 1000);
// Series repeat on the lab wall clock, so N weeks on is not always N * 7 * 24h.
const weeksLater = (d: Date, n: number) => {
  const p = getZonedParts(d, APPLICATION_TZ);
  const wall = zonedWallTimeUtc(p.year, p.month, p.day + 7 * n, p.hour, p.minute, APPLICATION_TZ);
  return new Date(wall.getTime() + d.getUTCSeconds() * 1000);
};

function meeting(over: Record<string, unknown> = {}) {
  return {
    id: "m1",
    title: "Standup",
    selectedAt: at("2026-09-21T14:00:00Z"),
    durationMinutes: 30,
    recurrenceRule: null,
    attendanceMode: "Roster",
    organizer: ada,
    exceptions: [],
    ...over,
  };
}

function booking(over: Record<string, unknown> = {}) {
  return {
    id: "b1",
    title: null,
    start: at("2026-09-21T14:00:00Z"),
    end: at("2026-09-21T15:00:00Z"),
    recurrenceRule: null,
    exceptions: [],
    user: ada,
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isCurrentMember).mockResolvedValue(true);
  m.roomBooking.findMany.mockResolvedValue([]);
  m.scheduledMeeting.findMany.mockResolvedValue([]);
  m.room.findUnique.mockResolvedValue({ archivedAt: null });
  m.room.findMany.mockImplementation(({ where }: { where: { id: { in: string[] } } }) =>
    where.id.in.map((id) => ({ id, name: id === "r2" ? "Lounge" : "Studio", archivedAt: null })),
  );
  m.roomBooking.create.mockImplementation(({ data }: { data: { start: Date; end: Date; recurrenceRule?: string | null } }) => ({
    id: "b-new",
    start: data.start,
    end: data.end,
  }));
  m.roomBookingException.upsert.mockResolvedValue({});
  m.roomBookingException.deleteMany.mockResolvedValue({ count: 0 });
  // No Term rows by default: resolveBookingSeries falls back to the 180-day cap.
  mockTerm.mockResolvedValue(null);
});

describe("getRoomSchedule", () => {
  it("merges bookings and meeting occurrences, sorted by start", async () => {
    m.roomBooking.findMany.mockResolvedValue([
      { id: "b1", title: null, start: at("2026-09-24T16:00:00Z"), end: at("2026-09-24T17:00:00Z"), user: ada },
    ]);
    m.scheduledMeeting.findMany.mockResolvedValue([
      meeting({ selectedAt: at("2026-09-24T14:00:00Z"), attendanceMode: "SelfCheckIn", title: "Lab night" }),
    ]);
    const items = await getRoomSchedule("r1", at("2026-09-24T04:00:00Z"), at("2026-09-25T04:00:00Z"));
    expect(items.map((i) => [i.kind, i.title, i.isEvent])).toEqual([
      ["meeting", "Lab night", true],
      ["booking", "Ada's booking", false],
    ]);
  });

  it("expands a recurring meeting to the occurrence in the window", async () => {
    m.scheduledMeeting.findMany.mockResolvedValue([
      meeting({ recurrenceRule: "FREQ=DAILY" }), // first sitting Sep 21
    ]);
    const items = await getRoomSchedule("r1", at("2026-09-24T04:00:00Z"), at("2026-09-25T04:00:00Z"));
    expect(items).toHaveLength(1);
    expect(items[0]!.start.toISOString()).toBe("2026-09-24T14:00:00.000Z");
  });

  it("drops a cancelled occurrence and only queries live bookings", async () => {
    m.scheduledMeeting.findMany.mockResolvedValue([
      meeting({
        recurrenceRule: "FREQ=DAILY",
        exceptions: [
          { originalStart: at("2026-09-24T14:00:00Z"), overrideStart: null, overrideDurationMin: null, cancelled: true },
        ],
      }),
    ]);
    const items = await getRoomSchedule("r1", at("2026-09-24T04:00:00Z"), at("2026-09-25T04:00:00Z"));
    expect(items).toEqual([]);
    expect(m.roomBooking.findMany.mock.calls[0]![0].where.cancelledAt).toBeNull();
    expect(m.scheduledMeeting.findMany.mock.calls[0]![0].where.status).toBe("Confirmed");
  });

  it("expands a weekly booking into per-week items with occurrenceStart and recurring", async () => {
    m.roomBooking.findMany.mockResolvedValue([booking({ recurrenceRule: "FREQ=WEEKLY;COUNT=4" })]); // first sitting Sep 21
    const items = await getRoomSchedule("r1", at("2026-09-28T00:00:00Z"), at("2026-10-12T00:00:00Z"));
    expect(items.map((i) => [i.start.toISOString(), i.occurrenceStart.toISOString(), i.recurring])).toEqual([
      ["2026-09-28T14:00:00.000Z", "2026-09-28T14:00:00.000Z", true],
      ["2026-10-05T14:00:00.000Z", "2026-10-05T14:00:00.000Z", true],
    ]);
  });

  it("drops a cancelled occurrence of a recurring booking", async () => {
    m.roomBooking.findMany.mockResolvedValue([
      booking({
        recurrenceRule: "FREQ=WEEKLY;COUNT=4",
        exceptions: [
          { originalStart: at("2026-09-28T14:00:00Z"), overrideStart: null, overrideDurationMin: null, cancelled: true },
        ],
      }),
    ]);
    const items = await getRoomSchedule("r1", at("2026-09-28T00:00:00Z"), at("2026-10-06T00:00:00Z"));
    expect(items).toHaveLength(1);
    expect(items[0]!.start.toISOString()).toBe("2026-10-05T14:00:00.000Z");
  });

  it("retimes an overridden occurrence of a recurring booking", async () => {
    m.roomBooking.findMany.mockResolvedValue([
      booking({
        recurrenceRule: "FREQ=WEEKLY;COUNT=4",
        exceptions: [
          {
            originalStart: at("2026-09-28T14:00:00Z"),
            overrideStart: at("2026-09-28T16:00:00Z"),
            overrideDurationMin: 30,
            cancelled: false,
          },
        ],
      }),
    ]);
    const items = await getRoomSchedule("r1", at("2026-09-28T00:00:00Z"), at("2026-10-06T00:00:00Z"));
    const moved = items.find((i) => i.occurrenceStart.toISOString() === "2026-09-28T14:00:00.000Z");
    expect(moved?.start.toISOString()).toBe("2026-09-28T16:00:00.000Z");
    expect(moved?.end.toISOString()).toBe("2026-09-28T16:30:00.000Z");
  });
});

describe("currentEvent", () => {
  const event: RoomScheduleItem = {
    kind: "meeting",
    id: "m1",
    title: "Lab night",
    start: at("2026-09-24T18:00:00Z"),
    end: at("2026-09-24T19:00:00Z"),
    occurrenceStart: at("2026-09-24T18:00:00Z"),
    recurring: false,
    organizer: ada,
    isEvent: true,
    source: null,
    cycleId: null,
    bookedTitle: null,
    fromCalendarEvent: false,
  };
  it("opens 15 minutes early and closes 15 minutes late", () => {
    expect(currentEvent([event], at("2026-09-24T17:46:00Z").getTime())).toBe(event);
    expect(currentEvent([event], at("2026-09-24T19:14:00Z").getTime())).toBe(event);
    expect(currentEvent([event], at("2026-09-24T17:40:00Z").getTime())).toBeNull();
    expect(currentEvent([event], at("2026-09-24T19:20:00Z").getTime())).toBeNull();
  });
  it("ignores non-event meetings", () => {
    expect(currentEvent([{ ...event, isEvent: false }], at("2026-09-24T18:30:00Z").getTime())).toBeNull();
  });
});

describe("createRoomBooking", () => {
  const base = () => {
    const start = new Date(Date.now() + H);
    return { roomId: "r1", userId: "u1", start, end: new Date(start.getTime() + H), source: "Web" as const };
  };

  it("books a free slot", async () => {
    const res = await createRoomBooking(base());
    expect(res.ok).toBe(true);
    expect(m.roomBooking.create).toHaveBeenCalled();
  });

  it("refuses an alum", async () => {
    vi.mocked(isCurrentMember).mockResolvedValue(false);
    const res = await createRoomBooking(base());
    expect(res).toEqual({ ok: false, error: "Only current lab members can book rooms", status: 403 });
    expect(isCurrentMember).toHaveBeenCalledWith("u1");
    expect(m.roomBooking.create).not.toHaveBeenCalled();
  });

  it("doesn't check membership for an interview booking", async () => {
    vi.mocked(isCurrentMember).mockResolvedValue(false);
    const res = await createRoomBooking({ ...base(), source: "Interview" });
    expect(res.ok).toBe(true);
    expect(isCurrentMember).not.toHaveBeenCalled();
  });

  it("rejects end at or before start", async () => {
    const b = base();
    expect(await createRoomBooking({ ...b, end: b.start })).toMatchObject({ ok: false, status: 400 });
  });

  it("rejects bookings over 8 hours", async () => {
    const b = base();
    const res = await createRoomBooking({ ...b, end: new Date(b.start.getTime() + 9 * H) });
    expect(res).toMatchObject({ ok: false, status: 400 });
  });

  it("rejects a start in the past", async () => {
    const start = new Date(Date.now() - 2 * H);
    const res = await createRoomBooking({ ...base(), start, end: new Date(start.getTime() + H) });
    expect(res).toMatchObject({ ok: false, status: 400 });
  });

  it("409s on a conflict", async () => {
    const b = base();
    m.roomBooking.findMany.mockResolvedValue([
      { id: "b1", title: "Design crit", start: b.start, end: b.end, user: ada },
    ]);
    const res = await createRoomBooking(b);
    expect(res).toMatchObject({ ok: false, status: 409 });
    expect(m.roomBooking.create).not.toHaveBeenCalled();
  });

  it("404s an archived room", async () => {
    m.room.findUnique.mockResolvedValue({ archivedAt: new Date() });
    expect(await createRoomBooking(base())).toMatchObject({ ok: false, status: 404 });
  });

  it("rejects a repeat rule with no COUNT or UNTIL", async () => {
    const res = await createRoomBooking({ ...base(), recurrenceRule: "FREQ=WEEKLY" });
    expect(res).toMatchObject({ ok: false, status: 400 });
  });

  it("rejects a series that runs past the end of the current term", async () => {
    const b = base();
    mockTerm.mockResolvedValue({ code: "26F", endDate: new Date(b.start.getTime() + 14 * DAY) } as never);
    const res = await createRoomBooking({ ...b, recurrenceRule: "FREQ=WEEKLY;COUNT=4" });
    expect(res).toMatchObject({ ok: false, status: 400 });
    expect(res.ok === false && res.error).toContain("26F");
  });

  it("stores recurrenceRule for a valid 4-week series and rejects a week-3 collision", async () => {
    m.room.findUnique.mockResolvedValue({ archivedAt: null, name: "Studio" });
    const b = { ...base(), recurrenceRule: "FREQ=WEEKLY;COUNT=4" };

    const ok = await createRoomBooking(b);
    expect(ok).toMatchObject({ ok: true });
    expect(m.roomBooking.create.mock.calls[0]![0].data.recurrenceRule).toBe("FREQ=WEEKLY;COUNT=4");
    const seriesEnd = m.roomBooking.create.mock.calls[0]![0].data.seriesEnd as Date;
    expect(seriesEnd).toEqual(new Date(weeksLater(b.start, 3).getTime() + H));

    // A single booking that only overlaps the third week's occurrence.
    const week3Start = weeksLater(b.start, 2);
    m.roomBooking.findMany.mockResolvedValue([
      {
        id: "conflict",
        title: "Design crit",
        start: week3Start,
        end: new Date(week3Start.getTime() + H),
        recurrenceRule: null,
        exceptions: [],
        user: ada,
      },
    ]);
    const res = await createRoomBooking(b);
    expect(res).toMatchObject({ ok: false, status: 409 });
    expect(res.ok === false && res.error).toContain("Studio");
  });
});

describe("hiring bookings (Interview / InterviewHold)", () => {
  // Bookings can't start in the past, and these use fixed dates.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-01T12:00:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const cycle = "cyc1";
  const hold = () =>
    booking({
      id: "hold",
      title: "Reserved for interviews",
      start: at("2026-11-02T13:00:00Z"),
      end: at("2026-11-02T22:00:00Z"),
      source: "InterviewHold",
      applicationCycleId: cycle,
    });

  it("skips the human duration and lead caps for hiring sources", async () => {
    const start = new Date(Date.now() + 120 * DAY);
    const res = await createRoomBooking({
      roomId: "r1",
      userId: "u1",
      start,
      end: new Date(start.getTime() + 9 * H),
      source: "InterviewHold",
      applicationCycleId: cycle,
    });
    expect(res.ok).toBe(true);
    expect(m.roomBooking.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ source: "InterviewHold", applicationCycleId: cycle }) }),
    );
  });

  it("blocks a member booking inside a cycle's hold, naming the hold", async () => {
    m.roomBooking.findMany.mockResolvedValue([hold()]);
    const res = await createRoomBooking({
      roomId: "r1",
      userId: "u2",
      start: at("2026-11-02T15:00:00Z"),
      end: at("2026-11-02T16:00:00Z"),
      source: "Web",
    });
    expect(res).toMatchObject({ ok: false, status: 409 });
    expect((res as { error: string }).error).toContain("Reserved for interviews");
  });

  it("lets any cycle's interview sit inside a hold", async () => {
    m.roomBooking.findMany.mockResolvedValue([hold()]);
    const slot = {
      roomId: "r1",
      userId: "u1",
      start: at("2026-11-02T15:00:00Z"),
      end: at("2026-11-02T15:30:00Z"),
      source: "Interview" as const,
    };
    expect((await createRoomBooking({ ...slot, applicationCycleId: cycle })).ok).toBe(true);
    expect((await createRoomBooking({ ...slot, applicationCycleId: "other" })).ok).toBe(true);
  });

  it("lets a second cycle place its hold over the first cycle's", async () => {
    m.roomBooking.findMany.mockResolvedValue([hold()]);
    const res = await createRoomBooking({
      roomId: "r1",
      userId: "u1",
      start: at("2026-11-02T13:00:00Z"),
      end: at("2026-11-02T22:00:00Z"),
      source: "InterviewHold",
      applicationCycleId: "other",
    });
    expect(res.ok).toBe(true);
  });

  it("collides two interviews from different cycles in one room", async () => {
    m.roomBooking.findMany.mockResolvedValue([
      booking({
        id: "iv1",
        title: "Interview",
        start: at("2026-11-02T15:00:00Z"),
        end: at("2026-11-02T15:30:00Z"),
        source: "Interview",
        applicationCycleId: cycle,
      }),
    ]);
    const res = await createRoomBooking({
      roomId: "r1",
      userId: "u1",
      start: at("2026-11-02T15:00:00Z"),
      end: at("2026-11-02T15:30:00Z"),
      source: "Interview",
      applicationCycleId: "other",
    });
    expect(res).toMatchObject({ ok: false, status: 409 });
  });

  it("still collides two interviews of the same cycle in one room", async () => {
    m.roomBooking.findMany.mockResolvedValue([
      booking({
        id: "iv1",
        title: "Interview",
        start: at("2026-11-02T15:00:00Z"),
        end: at("2026-11-02T15:30:00Z"),
        source: "Interview",
        applicationCycleId: cycle,
      }),
    ]);
    const res = await createRoomBooking({
      roomId: "r1",
      userId: "u1",
      start: at("2026-11-02T15:00:00Z"),
      end: at("2026-11-02T15:30:00Z"),
      source: "Interview",
      applicationCycleId: cycle,
    });
    expect(res).toMatchObject({ ok: false, status: 409 });
  });

  it("blocks a meeting's room claim during a hold", async () => {
    m.roomBooking.findMany.mockResolvedValue([hold()]);
    const res = await assertMeetingRoomsFree({
      roomIds: ["r1"],
      selectedAt: at("2026-11-02T15:00:00Z"),
      durationMinutes: 30,
      recurrenceRule: null,
    });
    expect(res).toMatchObject({ ok: false, status: 409 });
  });

  it("books through the caller's transaction when one is passed", async () => {
    const tx = { ...m, roomBooking: { ...m.roomBooking } };
    const start = new Date(Date.now() + H);
    await createRoomBooking(
      { roomId: "r1", userId: "u1", start, end: new Date(start.getTime() + H), source: "Interview", applicationCycleId: cycle },
      tx as never,
    );
    expect(m.$transaction).not.toHaveBeenCalled();
    expect(m.roomBooking.create).toHaveBeenCalled();
  });

  it("listRoomConflicts returns each blocking item once across the occurrences", async () => {
    m.roomBooking.findMany.mockResolvedValue([
      booking({ id: "b1", title: "Ada", start: at("2026-11-02T15:00:00Z"), end: at("2026-11-02T16:00:00Z") }),
      booking({ id: "mine", start: at("2026-11-02T17:00:00Z"), end: at("2026-11-02T17:30:00Z"), source: "Interview", applicationCycleId: cycle }),
    ]);
    const items = await listRoomConflicts(
      "r1",
      [
        { start: at("2026-11-02T13:00:00Z"), end: at("2026-11-02T22:00:00Z") },
        { start: at("2026-11-03T13:00:00Z"), end: at("2026-11-03T22:00:00Z") },
      ],
      { source: "InterviewHold", applicationCycleId: cycle },
    );
    expect(items.map((i) => i.id)).toEqual(["b1"]);
  });

  it("hands clients the title as typed, without the fallback, and whether an event holds it", async () => {
    m.roomBooking.findMany.mockResolvedValue([
      booking({ id: "untitled", sourceEventId: "evt1" }),
      booking({ id: "named", title: "  Design crit " }),
    ]);
    const items = await getRoomSchedule("r1", at("2026-09-21T00:00:00Z"), at("2026-09-22T00:00:00Z"));
    expect(items.map(serializeScheduleItem)).toMatchObject([
      { id: "untitled", title: "Ada's booking", bookedTitle: null, fromCalendarEvent: true },
      { id: "named", title: "Design crit", bookedTitle: "Design crit", fromCalendarEvent: false },
    ]);
  });

  it("serializes the source so clients can tell hiring bookings apart", () => {
    const [item] = [hold()].map((b) => ({
      kind: "booking" as const,
      id: b.id,
      title: b.title!,
      start: b.start,
      end: b.end,
      occurrenceStart: b.start,
      recurring: false,
      organizer: ada,
      isEvent: false,
      source: "InterviewHold" as const,
      cycleId: cycle,
      bookedTitle: null,
      fromCalendarEvent: false,
    }));
    expect(serializeScheduleItem(item)).toMatchObject({ source: "InterviewHold" });
  });
});

describe("blockedBy", () => {
  const item = (source: RoomScheduleItem["source"], cycleId: string | null): RoomScheduleItem => ({
    kind: source ? "booking" : "meeting",
    id: "x",
    title: "x",
    start: at("2026-11-02T15:00:00Z"),
    end: at("2026-11-02T16:00:00Z"),
    occurrenceStart: at("2026-11-02T15:00:00Z"),
    recurring: false,
    organizer: ada,
    isEvent: false,
    source,
    cycleId,
    bookedTitle: null,
    fromCalendarEvent: false,
  });

  it.each([
    ["a hold", "InterviewHold", "a", "an interview", "Interview", "a", false],
    ["a hold", "InterviewHold", "a", "another cycle's interview", "Interview", "b", false],
    ["a hold", "InterviewHold", "a", "another cycle's hold", "InterviewHold", "b", false],
    ["an interview", "Interview", "a", "another cycle's hold", "InterviewHold", "b", false],
    ["an interview", "Interview", "a", "an interview", "Interview", "a", true],
    ["an interview", "Interview", "a", "another cycle's interview", "Interview", "b", true],
    ["a hold", "InterviewHold", "a", "a member booking", "Web", null, true],
    ["a hold", "InterviewHold", "a", "a display booking", "Display", null, true],
    ["a hold", "InterviewHold", "a", "an app booking", "App", null, true],
    ["a member booking", "Web", null, "a hold", "InterviewHold", "a", true],
    ["a meeting", null, null, "a hold", "InterviewHold", "a", true],
  ] as const)("%s blocks %s: %s", (_a, itemSource, itemCycle, _b, writerSource, writerCycle, blocked) => {
    expect(blockedBy(item(itemSource, itemCycle), { source: writerSource, applicationCycleId: writerCycle })).toBe(blocked);
  });
});

describe("withoutCoveredHolds", () => {
  const item = (id: string, source: RoomScheduleItem["source"], start: string, end: string): RoomScheduleItem => ({
    kind: "booking",
    id,
    title: id,
    start: at(start),
    end: at(end),
    occurrenceStart: at(start),
    recurring: true,
    organizer: ada,
    isEvent: false,
    source,
    cycleId: id,
    bookedTitle: null,
    fromCalendarEvent: false,
  });

  it("shows two cycles' identical holds once", () => {
    const a = item("a", "InterviewHold", "2026-11-02T14:00:00Z", "2026-11-02T23:00:00Z");
    const b = item("b", "InterviewHold", "2026-11-02T14:00:00Z", "2026-11-02T23:00:00Z");
    expect(withoutCoveredHolds([a, b])).toEqual([a]);
  });

  it("drops a hold that another hold fully covers", () => {
    const wide = item("wide", "InterviewHold", "2026-11-02T13:00:00Z", "2026-11-02T23:00:00Z");
    const narrow = item("narrow", "InterviewHold", "2026-11-02T15:00:00Z", "2026-11-02T20:00:00Z");
    expect(withoutCoveredHolds([narrow, wide])).toEqual([wide]);
  });

  it("keeps partially overlapping holds", () => {
    const morning = item("am", "InterviewHold", "2026-11-02T13:00:00Z", "2026-11-02T18:00:00Z");
    const evening = item("pm", "InterviewHold", "2026-11-02T16:00:00Z", "2026-11-02T23:00:00Z");
    expect(withoutCoveredHolds([morning, evening])).toEqual([morning, evening]);
  });

  it("keeps interviews and other bookings inside a hold", () => {
    const hold = item("hold", "InterviewHold", "2026-11-02T13:00:00Z", "2026-11-02T23:00:00Z");
    const interview = item("iv", "Interview", "2026-11-02T15:00:00Z", "2026-11-02T15:30:00Z");
    const web = item("web", "Web", "2026-11-02T15:00:00Z", "2026-11-02T16:00:00Z");
    expect(withoutCoveredHolds([hold, interview, web])).toEqual([hold, interview, web]);
  });

  it("only compares holds on the same day", () => {
    const mon = item("mon", "InterviewHold", "2026-11-02T14:00:00Z", "2026-11-02T23:00:00Z");
    const tue = item("tue", "InterviewHold", "2026-11-03T14:00:00Z", "2026-11-03T23:00:00Z");
    expect(withoutCoveredHolds([mon, tue])).toEqual([mon, tue]);
  });
});

describe("cancelRoomBooking", () => {
  it("ends an underway booking now instead of cancelling it", async () => {
    m.roomBooking.findUnique.mockResolvedValue({
      id: "b1",
      cancelledAt: null,
      start: new Date(Date.now() - H),
      end: new Date(Date.now() + H),
    });
    await cancelRoomBooking("b1", "u1");
    expect(m.roomBooking.update.mock.calls[0]![0].data).toHaveProperty("end");
  });

  it("soft-cancels a future booking", async () => {
    m.roomBooking.findUnique.mockResolvedValue({
      id: "b1",
      cancelledAt: null,
      start: new Date(Date.now() + H),
      end: new Date(Date.now() + 2 * H),
    });
    await cancelRoomBooking("b1", "u1");
    expect(m.roomBooking.update.mock.calls[0]![0].data).toMatchObject({ cancelledByUserId: "u1" });
  });

  it("defaults a series cancel (scope all) to soft-cancelling the whole series", async () => {
    m.roomBooking.findUnique.mockResolvedValue({
      id: "b1",
      cancelledAt: null,
      recurrenceRule: "FREQ=WEEKLY;COUNT=4",
      start: new Date(Date.now() + H),
      end: new Date(Date.now() + 2 * H),
      exceptions: [],
    });
    await cancelRoomBooking("b1", "u1");
    expect(m.roomBooking.update.mock.calls[0]![0].data).toMatchObject({ cancelledByUserId: "u1" });
    expect(m.roomBookingException.upsert).not.toHaveBeenCalled();
  });

  it("cancels a series outright even while its first occurrence is underway", async () => {
    // Ending the row "now" would shorten every occurrence, since the series
    // takes its duration from start/end.
    m.roomBooking.findUnique.mockResolvedValue({
      id: "b1",
      cancelledAt: null,
      recurrenceRule: "FREQ=WEEKLY;COUNT=4",
      start: new Date(Date.now() - H),
      end: new Date(Date.now() + H),
      exceptions: [],
    });
    await cancelRoomBooking("b1", "u1", { scope: "all" });
    const data = m.roomBooking.update.mock.calls[0]![0].data;
    expect(data).toMatchObject({ cancelledByUserId: "u1" });
    expect(data).not.toHaveProperty("end");
  });

  it("scope this requires occurrenceStart", async () => {
    m.roomBooking.findUnique.mockResolvedValue({
      id: "b1",
      cancelledAt: null,
      recurrenceRule: "FREQ=WEEKLY;COUNT=4",
      start: new Date(Date.now() + H),
      end: new Date(Date.now() + 2 * H),
      exceptions: [],
    });
    const res = await cancelRoomBooking("b1", "u1", { scope: "this" });
    expect(res).toMatchObject({ ok: false, status: 400 });
  });

  it("scope this cancels a future occurrence via an exception, leaving the row alone", async () => {
    const seriesStart = new Date(nowSec().getTime() + H);
    const occurrenceStart = weeksLater(seriesStart, 1);
    m.roomBooking.findUnique.mockResolvedValue({
      id: "b1",
      cancelledAt: null,
      recurrenceRule: "FREQ=WEEKLY;COUNT=4",
      start: seriesStart,
      end: new Date(seriesStart.getTime() + H),
      exceptions: [],
    });
    const res = await cancelRoomBooking("b1", "u1", { scope: "this", occurrenceStart });
    expect(res).toEqual({ ok: true, value: null });
    expect(m.roomBooking.update).not.toHaveBeenCalled();
    expect(m.roomBookingException.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { roomBookingId_originalStart: { roomBookingId: "b1", originalStart: occurrenceStart } },
        update: { cancelled: true },
      }),
    );
  });

  it("scope this ends an underway occurrence now via an override exception", async () => {
    const occurrenceStart = new Date(nowSec().getTime() - 30 * 60_000);
    m.roomBooking.findUnique.mockResolvedValue({
      id: "b1",
      cancelledAt: null,
      recurrenceRule: "FREQ=DAILY;COUNT=5",
      start: occurrenceStart,
      end: new Date(occurrenceStart.getTime() + H),
      exceptions: [],
    });
    const res = await cancelRoomBooking("b1", "u1", { scope: "this", occurrenceStart });
    expect(res).toEqual({ ok: true, value: null });
    expect(m.roomBooking.update).not.toHaveBeenCalled();
    const call = m.roomBookingException.upsert.mock.calls[0]![0];
    expect(call.where).toEqual({ roomBookingId_originalStart: { roomBookingId: "b1", originalStart: occurrenceStart } });
    expect(call.update.cancelled).toBe(false);
    expect(call.update.overrideStart).toEqual(occurrenceStart);
    expect(call.update.overrideDurationMin).toBeGreaterThanOrEqual(29);
    expect(call.update.overrideDurationMin).toBeLessThanOrEqual(31);
  });

  it("scope following truncates the series and deletes later exceptions", async () => {
    const seriesStart = new Date(Date.now() + H);
    const occurrenceStart = new Date(seriesStart.getTime() + 2 * DAY);
    m.roomBooking.findUnique.mockResolvedValue({
      id: "b1",
      cancelledAt: null,
      recurrenceRule: "FREQ=DAILY;COUNT=10",
      start: seriesStart,
      end: new Date(seriesStart.getTime() + H),
      exceptions: [],
    });
    const res = await cancelRoomBooking("b1", "u1", { scope: "following", occurrenceStart });
    expect(res).toEqual({ ok: true, value: null });
    expect(m.roomBooking.update).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: { recurrenceRule: expect.stringContaining("UNTIL="), seriesEnd: expect.any(Date) },
    });
    expect(m.roomBookingException.deleteMany).toHaveBeenCalledWith({
      where: { roomBookingId: "b1", originalStart: { gte: occurrenceStart } },
    });
  });

  it("scope following on the first occurrence soft-cancels the whole series", async () => {
    const seriesStart = new Date(Date.now() + H);
    m.roomBooking.findUnique.mockResolvedValue({
      id: "b1",
      cancelledAt: null,
      recurrenceRule: "FREQ=DAILY;COUNT=10",
      start: seriesStart,
      end: new Date(seriesStart.getTime() + H),
      exceptions: [],
    });
    const res = await cancelRoomBooking("b1", "u1", { scope: "following", occurrenceStart: seriesStart });
    expect(res).toEqual({ ok: true, value: null });
    expect(m.roomBooking.update).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: { cancelledByUserId: "u1", cancelledAt: expect.any(Date) },
    });
    expect(m.roomBookingException.deleteMany).not.toHaveBeenCalled();
  });
});

describe("extendRoomBooking", () => {
  const live = (over: Record<string, unknown> = {}) => ({
    id: "b1",
    roomId: "r1",
    cancelledAt: null,
    source: "Display",
    applicationCycleId: null,
    recurrenceRule: null,
    start: at("2026-10-23T14:00:00Z"),
    end: at("2026-10-23T15:00:00Z"),
    exceptions: [],
    room: { name: "Fishbowl" },
    ...over,
  });

  it("moves a single booking's end out by the minutes asked", async () => {
    m.roomBooking.findUnique.mockResolvedValue(live());
    const result = await extendRoomBooking("b1", at("2026-10-23T14:00:00Z"), 15, "u1");
    expect(result).toEqual({
      ok: true,
      value: { start: at("2026-10-23T14:00:00Z"), end: at("2026-10-23T15:15:00Z") },
    });
    expect(m.roomBooking.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { end: at("2026-10-23T15:15:00Z") } });
  });

  it("checks only the added time, leaving the booking itself out", async () => {
    m.roomBooking.findUnique.mockResolvedValue(live());
    await extendRoomBooking("b1", at("2026-10-23T14:00:00Z"), 15, "u1");
    const where = m.roomBooking.findMany.mock.calls[0]![0].where;
    expect(where.id).toEqual({ not: "b1" });
    expect(where.OR[0]).toMatchObject({ start: { lt: at("2026-10-23T15:15:00Z") }, end: { gt: at("2026-10-23T15:00:00Z") } });
  });

  it("refuses when the next booking starts too soon, naming it", async () => {
    m.roomBooking.findUnique.mockResolvedValue(live());
    m.roomBooking.findMany.mockResolvedValue([
      booking({ id: "b2", title: "Sprint planning", start: at("2026-10-23T15:10:00Z"), end: at("2026-10-23T16:00:00Z") }),
    ]);
    const result = await extendRoomBooking("b1", at("2026-10-23T14:00:00Z"), 15, "u1");
    expect(result).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("Sprint planning") });
    expect(m.roomBooking.update).not.toHaveBeenCalled();
  });

  it("extends one occurrence of a repeating booking through an exception", async () => {
    const start = nowSec();
    m.roomBooking.findUnique.mockResolvedValue(
      live({ recurrenceRule: "FREQ=WEEKLY;COUNT=4", start, end: new Date(start.getTime() + H) }),
    );
    const result = await extendRoomBooking("b1", start, 15, "u1");
    expect(result.ok).toBe(true);
    expect(m.roomBookingException.upsert.mock.calls[0]![0].create).toEqual({
      roomBookingId: "b1",
      originalStart: start,
      overrideStart: start,
      overrideDurationMin: 75,
    });
    expect(m.roomBooking.update).not.toHaveBeenCalled();
  });

  it("caps the total length", async () => {
    m.roomBooking.findUnique.mockResolvedValue(live({ end: at("2026-10-23T21:55:00Z") }));
    expect(await extendRoomBooking("b1", at("2026-10-23T14:00:00Z"), 15, "u1")).toMatchObject({ ok: false, status: 400 });
  });

  it("404s a cancelled booking", async () => {
    m.roomBooking.findUnique.mockResolvedValue(live({ cancelledAt: new Date() }));
    expect(await extendRoomBooking("b1", at("2026-10-23T14:00:00Z"), 15, "u1")).toMatchObject({ ok: false, status: 404 });
  });
});

describe("assertMeetingRoomsFree", () => {
  const meetingInput = () => ({
    roomIds: ["r1"],
    bookerId: "u1",
    selectedAt: new Date(Date.now() + 24 * H),
    durationMinutes: 60,
    recurrenceRule: null,
  });

  it("refuses an alum adding a room", async () => {
    vi.mocked(isCurrentMember).mockResolvedValue(false);
    expect(await assertMeetingRoomsFree(meetingInput())).toEqual({
      ok: false,
      error: "Only current lab members can book rooms",
      status: 403,
    });
    expect(isCurrentMember).toHaveBeenCalledWith("u1");
  });

  it("lets an alum retime a meeting without adding rooms", async () => {
    vi.mocked(isCurrentMember).mockResolvedValue(false);
    expect(await assertMeetingRoomsFree({ ...meetingInput(), meetingId: "m1", newRoomIds: [] })).toEqual({ ok: true, value: null });
    expect(isCurrentMember).not.toHaveBeenCalled();
  });

  it("409s when a meeting occurrence collides with a booking, naming the room", async () => {
    const start = new Date(Date.now() + 24 * H);
    m.roomBooking.findMany.mockImplementation(({ where }: { where: { roomId: string } }) =>
      where.roomId === "r2" ? [{ id: "b1", title: null, start, end: new Date(start.getTime() + H), user: ada }] : [],
    );
    const res = await assertMeetingRoomsFree({
      roomIds: ["r1", "r2"],
      selectedAt: new Date(start.getTime() + 30 * 60_000),
      durationMinutes: 60,
      recurrenceRule: null,
    });
    expect(res).toMatchObject({ ok: false, status: 409 });
    expect(res.ok === false && res.error).toContain("Lounge");
  });

  it("passes when every room is free and excludes the meeting itself", async () => {
    const res = await assertMeetingRoomsFree({
      roomIds: ["r1", "r2"],
      meetingId: "m1",
      selectedAt: new Date(Date.now() + 24 * H),
      durationMinutes: 60,
      recurrenceRule: "FREQ=WEEKLY",
    });
    expect(res.ok).toBe(true);
    expect(m.scheduledMeeting.findMany).toHaveBeenCalledTimes(2);
    expect(m.scheduledMeeting.findMany.mock.calls[0]![0].where.id).toEqual({ not: "m1" });
    expect(m.scheduledMeeting.findMany.mock.calls[1]![0].where.rooms).toEqual({ some: { id: "r2" } });
  });

  it("404s a newly added archived room but tolerates one already on the meeting", async () => {
    m.room.findMany.mockResolvedValue([{ id: "r1", name: "Studio", archivedAt: new Date() }]);
    const base = { selectedAt: new Date(Date.now() + 24 * H), durationMinutes: 60, recurrenceRule: null };
    expect(await assertMeetingRoomsFree({ ...base, roomIds: ["r1"] })).toMatchObject({ ok: false, status: 404 });
    expect((await assertMeetingRoomsFree({ ...base, roomIds: ["r1"], newRoomIds: [] })).ok).toBe(true);
  });
});

describe("bookRoomsForEvent", () => {
  const base = () => {
    const start = new Date(Date.now() + H);
    return { userId: "u1", start, end: new Date(start.getTime() + H), title: "Demo night" };
  };

  it("books every room", async () => {
    const res = await bookRoomsForEvent({ ...base(), roomIds: ["r1", "r2"] });
    expect(res).toMatchObject({ ok: true, value: ["b-new", "b-new"] });
    expect(m.roomBooking.create).toHaveBeenCalledTimes(2);
    expect(m.roomBooking.deleteMany).not.toHaveBeenCalled();
  });

  it("releases the rooms already held when a later one is taken", async () => {
    const b = base();
    m.roomBooking.findMany.mockImplementation(({ where }: { where: { roomId: string } }) =>
      where.roomId === "r2" ? [{ id: "b1", title: "Design crit", start: b.start, end: b.end, user: ada }] : [],
    );
    const res = await bookRoomsForEvent({ ...b, roomIds: ["r1", "r2"] });
    expect(res).toMatchObject({ ok: false, status: 409 });
    expect(m.roomBooking.create).toHaveBeenCalledTimes(1);
    expect(m.roomBooking.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["b-new"] } } });
  });
});

describe("event room holds", () => {
  const start = at("2026-09-21T15:00:00Z");
  const end = at("2026-09-21T16:00:00Z");
  const holds = [
    { id: "b1", roomId: "r1", room: { name: "Studio" } },
    { id: "b2", roomId: "r2", room: { name: "Lounge" } },
  ];

  it("claims the holds for the event once it exists", async () => {
    await claimEventRoomBookings(["b1", "b2"], "evt1");
    expect(m.roomBooking.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["b1", "b2"] } },
      data: { sourceEventId: "evt1" },
    });
  });

  it("cancels the event's live holds when the event is deleted", async () => {
    m.roomBooking.findMany.mockResolvedValueOnce([
      { id: "b1", start: new Date(Date.now() + H), end: new Date(Date.now() + 2 * H), recurrenceRule: null, exceptions: [] },
      { id: "b2", start: new Date(Date.now() + H), end: new Date(Date.now() + 2 * H), recurrenceRule: null, exceptions: [] },
    ]);
    const res = await releaseEventRoomBookings("u1", "evt1");
    expect(res).toEqual({ ok: true, value: null });
    expect(m.roomBooking.findMany).toHaveBeenCalledWith({
      where: { userId: "u1", sourceEventId: "evt1", cancelledAt: null },
      include: { exceptions: expect.anything() },
    });
    expect(m.roomBooking.update).toHaveBeenCalledTimes(2);
    expect(m.roomBooking.update).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: { cancelledByUserId: "u1", cancelledAt: expect.any(Date) },
    });
  });

  it("moves every hold with the event when the new slot is free", async () => {
    // First call lists the event's holds; the schedule checks that follow find nothing.
    m.roomBooking.findMany.mockResolvedValueOnce(holds).mockResolvedValue([]);
    const res = await retimeEventRoomBookings({ userId: "u1", sourceEventId: "evt1", start, end });
    expect(res).toEqual({ ok: true, value: 2 });
    expect(m.roomBooking.update).toHaveBeenCalledTimes(2);
    expect(m.roomBooking.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { start, end } });
    // The hold being moved is excluded from its own conflict check.
    expect(m.roomBooking.findMany.mock.calls[1][0].where.id).toEqual({ not: "b1" });
  });

  it("409s naming the room when the new slot is taken, and moves nothing", async () => {
    m.roomBooking.findMany
      .mockResolvedValueOnce(holds)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "b9", title: "Design crit", start, end, user: ada }]);
    const res = await retimeEventRoomBookings({ userId: "u1", sourceEventId: "evt1", start, end });
    expect(res).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("Lounge") });
    expect(m.roomBooking.update).not.toHaveBeenCalled();
  });

  it("rejects an end at or before the start", async () => {
    const res = await retimeEventRoomBookings({ userId: "u1", sourceEventId: "evt1", start: end, end: start });
    expect(res).toMatchObject({ ok: false, status: 400 });
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("scope all re-anchors a series hold and re-checks every occurrence", async () => {
    const newStart = new Date(Date.now() + H);
    const newEnd = new Date(newStart.getTime() + H);
    const seriesHold = { id: "b1", roomId: "r1", start: newStart, recurrenceRule: "FREQ=WEEKLY;COUNT=3", exceptions: [], room: { name: "Studio" } };
    m.roomBooking.findMany.mockResolvedValueOnce([seriesHold]).mockResolvedValue([]);
    const res = await retimeEventRoomBookings({ userId: "u1", sourceEventId: "evt1", start: newStart, end: newEnd });
    expect(res).toEqual({ ok: true, value: 1 });
    expect(m.roomBooking.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { start: newStart, end: newEnd, seriesEnd: expect.any(Date) } });
  });

  it("scope all carries a series' cancelled dates along with the move", async () => {
    const oldStart = new Date(Date.now() + H);
    const newStart = new Date(oldStart.getTime() + H);
    const newEnd = new Date(newStart.getTime() + H);
    const cancelled = weeksLater(oldStart, 1);
    const seriesHold = {
      id: "b1",
      roomId: "r1",
      start: oldStart,
      recurrenceRule: "FREQ=WEEKLY;COUNT=3",
      exceptions: [{ originalStart: cancelled, overrideStart: null, overrideDurationMin: null, cancelled: true }],
      room: { name: "Studio" },
    };
    m.roomBooking.findMany.mockResolvedValueOnce([seriesHold]).mockResolvedValue([]);
    await retimeEventRoomBookings({ userId: "u1", sourceEventId: "evt1", start: newStart, end: newEnd });
    expect(m.roomBookingException.deleteMany).toHaveBeenCalledWith({ where: { roomBookingId: "b1" } });
    expect(m.roomBookingException.createMany).toHaveBeenCalledWith({
      data: [
        {
          roomBookingId: "b1",
          originalStart: new Date(cancelled.getTime() + H),
          overrideStart: null,
          overrideDurationMin: null,
          cancelled: true,
        },
      ],
    });
  });

  it("scope all doesn't let a cancelled date block the move", async () => {
    const oldStart = new Date(Date.now() + H);
    const newStart = new Date(oldStart.getTime() + H);
    const newEnd = new Date(newStart.getTime() + H);
    const cancelled = weeksLater(oldStart, 1);
    const week2 = weeksLater(newStart, 1);
    m.roomBooking.findMany
      .mockResolvedValueOnce([
        {
          id: "b1",
          roomId: "r1",
          start: oldStart,
          recurrenceRule: "FREQ=WEEKLY;COUNT=3",
          exceptions: [{ originalStart: cancelled, overrideStart: null, overrideDurationMin: null, cancelled: true }],
          room: { name: "Studio" },
        },
      ])
      .mockResolvedValueOnce([
        { id: "other", title: "Design crit", start: week2, end: new Date(week2.getTime() + H), user: ada },
      ]);
    const res = await retimeEventRoomBookings({ userId: "u1", sourceEventId: "evt1", start: newStart, end: newEnd });
    expect(res).toEqual({ ok: true, value: 1 });
  });

  it("scope all 409s naming the room when a later occurrence of the retimed series collides", async () => {
    const newStart = new Date(Date.now() + H);
    const newEnd = new Date(newStart.getTime() + H);
    const week2Start = weeksLater(newStart, 1);
    const seriesHold = { id: "b1", roomId: "r1", start: newStart, recurrenceRule: "FREQ=WEEKLY;COUNT=3", exceptions: [], room: { name: "Studio" } };
    m.roomBooking.findMany
      .mockResolvedValueOnce([seriesHold])
      .mockResolvedValueOnce([
        { id: "conflict", title: "Design crit", start: week2Start, end: new Date(week2Start.getTime() + H), user: ada },
      ]);
    const res = await retimeEventRoomBookings({ userId: "u1", sourceEventId: "evt1", start: newStart, end: newEnd });
    expect(res).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("Studio") });
    expect(m.roomBooking.update).not.toHaveBeenCalled();
  });

  it("scope this writes an override exception for a series hold instead of moving the row", async () => {
    const occurrenceStart = new Date(Date.now() + 7 * DAY);
    const newStart = new Date(Date.now() + 2 * H);
    const newEnd = new Date(newStart.getTime() + H);
    const seriesHold = { id: "b1", roomId: "r1", start: newStart, recurrenceRule: "FREQ=WEEKLY;COUNT=3", exceptions: [], room: { name: "Studio" } };
    m.roomBooking.findMany.mockResolvedValueOnce([seriesHold]).mockResolvedValue([]);
    const res = await retimeEventRoomBookings({
      userId: "u1",
      sourceEventId: "evt1",
      start: newStart,
      end: newEnd,
      scope: "this",
      occurrenceStart,
    });
    expect(res).toEqual({ ok: true, value: 1 });
    expect(m.roomBooking.update).not.toHaveBeenCalled();
    expect(m.roomBookingException.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { roomBookingId_originalStart: { roomBookingId: "b1", originalStart: occurrenceStart } },
        update: { overrideStart: newStart, overrideDurationMin: 60, cancelled: false },
      }),
    );
  });
});

describe("truncateEventRoomBookings", () => {
  it("truncates a live hold's series to end just before the split point", async () => {
    const seriesStart = new Date(Date.now() + H);
    const before = new Date(seriesStart.getTime() + 2 * DAY);
    m.roomBooking.findMany.mockResolvedValue([
      {
        id: "b1",
        start: seriesStart,
        end: new Date(seriesStart.getTime() + H),
        recurrenceRule: "FREQ=DAILY;COUNT=10",
        exceptions: [],
      },
    ]);
    const res = await truncateEventRoomBookings("u1", "evt1", before);
    expect(res).toEqual({ ok: true, value: null });
    expect(m.roomBooking.update).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: { recurrenceRule: expect.stringContaining("UNTIL="), seriesEnd: expect.any(Date) },
    });
    expect(m.roomBookingException.deleteMany).toHaveBeenCalledWith({
      where: { roomBookingId: "b1", originalStart: { gte: before } },
    });
  });

  it("soft-cancels a hold outright when the split point is its first occurrence", async () => {
    const seriesStart = new Date(Date.now() + H);
    m.roomBooking.findMany.mockResolvedValue([
      {
        id: "b1",
        start: seriesStart,
        end: new Date(seriesStart.getTime() + H),
        recurrenceRule: "FREQ=DAILY;COUNT=10",
        exceptions: [],
      },
    ]);
    const res = await truncateEventRoomBookings("u1", "evt1", seriesStart);
    expect(res).toEqual({ ok: true, value: null });
    expect(m.roomBooking.update).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: { cancelledByUserId: "u1", cancelledAt: expect.any(Date) },
    });
  });
});

describe("listBookableRooms", () => {
  it("leaves out archived rooms and sorts by name", async () => {
    m.room.findMany.mockResolvedValue([{ id: "r1" }]);
    await expect(listBookableRooms()).resolves.toEqual([{ id: "r1" }]);
    expect(m.room.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { archivedAt: null }, orderBy: { name: "asc" } }),
    );
  });
});

describe("listRoomAvailability", () => {
  const window = { start: new Date("2030-01-07T15:00:00Z"), end: new Date("2030-01-07T16:00:00Z") };
  const room = { id: "r1", name: "Pod", description: null, capacity: 4 };
  const booking = (start: string, end: string) => ({
    id: "b1",
    title: "Standup",
    start: new Date(start),
    end: new Date(end),
    recurrenceRule: null,
    exceptions: [],
    source: "Web",
    applicationCycleId: null,
    user: { id: "u2", firstName: "Ada", lastName: "Lovelace", photoUrl: null },
  });

  beforeEach(() => {
    vi.clearAllMocks();
    m.room.findMany.mockResolvedValue([room]);
    m.scheduledMeeting.findMany.mockResolvedValue([]);
    m.roomBooking.findMany.mockResolvedValue([]);
  });

  it("reports a free room as having no conflict", async () => {
    await expect(listRoomAvailability(window)).resolves.toEqual([{ ...room, conflict: null, conflictOn: null }]);
  });

  it("names what holds the room in the window", async () => {
    m.roomBooking.findMany.mockResolvedValue([booking("2030-01-07T15:30:00Z", "2030-01-07T16:30:00Z")]);
    await expect(listRoomAvailability(window)).resolves.toEqual([{ ...room, conflict: "Standup", conflictOn: null }]);
  });

  it("names the date of a collision on a later occurrence", async () => {
    m.roomBooking.findMany.mockResolvedValue([booking("2030-01-14T15:30:00Z", "2030-01-14T16:30:00Z")]);
    const [result] = await listRoomAvailability(window, { recurrenceRule: "FREQ=WEEKLY;COUNT=3" });
    expect(result).toMatchObject({ conflict: "Standup", conflictOn: "Jan 14" });
  });

  it("leaves conflictOn empty when the first occurrence collides", async () => {
    m.roomBooking.findMany.mockResolvedValue([booking("2030-01-07T15:30:00Z", "2030-01-07T16:30:00Z")]);
    const [result] = await listRoomAvailability(window, { recurrenceRule: "FREQ=WEEKLY;COUNT=3" });
    expect(result).toMatchObject({ conflict: "Standup", conflictOn: null });
  });

  it("ignores a booking between occurrences of a series", async () => {
    m.roomBooking.findMany.mockResolvedValue([booking("2030-01-09T15:00:00Z", "2030-01-09T16:00:00Z")]);
    const [result] = await listRoomAvailability(window, { recurrenceRule: "FREQ=WEEKLY;COUNT=3" });
    expect(result).toMatchObject({ conflict: null, conflictOn: null });
  });

  it("falls back to the one slot when the rule doesn't parse", async () => {
    m.roomBooking.findMany.mockResolvedValue([booking("2030-01-07T15:30:00Z", "2030-01-07T16:30:00Z")]);
    const [result] = await listRoomAvailability(window, { recurrenceRule: "not a rule" });
    expect(result).toMatchObject({ conflict: "Standup", conflictOn: null });
  });

  it("leaves out the meeting being edited", async () => {
    await listRoomAvailability(window, { excludeMeetingId: "m1" });
    expect(m.scheduledMeeting.findMany.mock.calls[0]![0].where.id).toEqual({ not: "m1" });
  });
});

describe("cancelRoomBookingAsMember", () => {
  const future = {
    id: "b1",
    userId: "u1",
    source: "Web",
    start: new Date("2030-01-07T15:00:00Z"),
    end: new Date("2030-01-07T16:00:00Z"),
    recurrenceRule: null,
    cancelledAt: null,
    exceptions: [],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isCore).mockResolvedValue(false);
    m.roomBooking.update.mockResolvedValue({});
  });

  it("404s a booking that doesn't exist", async () => {
    m.roomBooking.findUnique.mockResolvedValue(null);
    await expect(cancelRoomBookingAsMember("b1", "u1")).resolves.toEqual({ ok: false, error: "Not found", status: 404 });
  });

  it("lets the booker cancel", async () => {
    m.roomBooking.findUnique.mockResolvedValue(future);
    await expect(cancelRoomBookingAsMember("b1", "u1")).resolves.toEqual({ ok: true, value: null });
    expect(m.roomBooking.update.mock.calls[0]![0].data).toMatchObject({ cancelledByUserId: "u1" });
    expect(isCore).not.toHaveBeenCalled();
  });

  it("lets Core cancel someone else's booking", async () => {
    m.roomBooking.findUnique.mockResolvedValue(future);
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(cancelRoomBookingAsMember("b1", "u2")).resolves.toEqual({ ok: true, value: null });
    expect(m.roomBooking.update.mock.calls[0]![0].data).toMatchObject({ cancelledByUserId: "u2" });
  });

  it("refuses another member", async () => {
    m.roomBooking.findUnique.mockResolvedValue(future);
    await expect(cancelRoomBookingAsMember("b1", "u2")).resolves.toEqual({ ok: false, error: "Forbidden", status: 403 });
    expect(m.roomBooking.update).not.toHaveBeenCalled();
  });

  it.each(["Interview", "InterviewHold"])("refuses a %s booking even for its booker", async (source) => {
    m.roomBooking.findUnique.mockResolvedValue({ ...future, source });
    await expect(cancelRoomBookingAsMember("b1", "u1")).resolves.toMatchObject({ ok: false, status: 409 });
    expect(m.roomBooking.update).not.toHaveBeenCalled();
  });
});

describe("parseWindow", () => {
  const start = "2030-01-07T15:00:00Z";

  it("reads the window from the query", () => {
    const url = new URL(`https://x.test/?start=${start}&end=2030-01-07T16:00:00Z`);
    expect(parseWindow(url)).toEqual({ start: new Date(start), end: new Date("2030-01-07T16:00:00Z") });
  });

  it("allows exactly 8 days", () => {
    expect(parseWindowParams(start, "2030-01-15T15:00:00Z")).not.toBeNull();
  });

  it.each([
    ["a missing start", null, "2030-01-07T16:00:00Z"],
    ["a missing end", start, null],
    ["an unparseable time", "soon", "2030-01-07T16:00:00Z"],
    ["an end before the start", start, "2030-01-07T14:00:00Z"],
    ["an empty window", start, start],
    ["more than 8 days", start, "2030-01-15T15:00:01Z"],
  ])("rejects %s", (_name, a, b) => {
    expect(parseWindowParams(a, b)).toBeNull();
  });
});

describe("room events", () => {
  const actor = { kind: "member", userId: "u1" };
  const future = () => ({ start: new Date(Date.now() + H), end: new Date(Date.now() + 2 * H) });

  it("emits created with the room, source and whether it repeats", async () => {
    const start = new Date(Date.now() + H);
    await createRoomBooking({ roomId: "r1", userId: "u1", start, end: new Date(start.getTime() + H), source: "Web" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(m, {
      type: "room_booking.created",
      entityId: "b-new",
      actor,
      data: { roomId: "r1", source: "Web", recurring: false },
    });
  });

  it("emits nothing for a booking refused on a conflict", async () => {
    const start = new Date(Date.now() + H);
    m.roomBooking.findMany.mockResolvedValue([{ id: "x", title: "Busy", start, end: new Date(start.getTime() + H), user: ada }]);
    const res = await createRoomBooking({ roomId: "r1", userId: "u1", start, end: new Date(start.getTime() + H), source: "Web" });
    expect(res).toMatchObject({ ok: false, status: 409 });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the insert throws", async () => {
    m.roomBooking.create.mockRejectedValueOnce(new Error("down"));
    const start = new Date(Date.now() + H);
    await expect(
      createRoomBooking({ roomId: "r1", userId: "u1", start, end: new Date(start.getTime() + H), source: "Web" }),
    ).rejects.toThrow("down");
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits into the caller's transaction instead of opening one", async () => {
    const tx = { ...m };
    const start = new Date(Date.now() + H);
    await createRoomBooking(
      { roomId: "r1", userId: "u1", start, end: new Date(start.getTime() + H), source: "Web" },
      tx as never,
    );
    expect(m.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "room_booking.created" }));
  });

  it("emits cancelled for a soft cancel, with the room", async () => {
    m.roomBooking.findUnique.mockResolvedValue({ id: "b1", roomId: "r1", cancelledAt: null, ...future() });
    await cancelRoomBooking("b1", "u1");
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(m, [
      { type: "room_booking.cancelled", entityId: "b1", actor, data: { roomId: "r1", scope: "all" } },
    ]);
  });

  it("emits the scope for one occurrence of a series", async () => {
    const start = new Date(Math.floor((Date.now() + H) / 1000) * 1000);
    m.roomBooking.findUnique.mockResolvedValue({
      id: "b1",
      roomId: "r1",
      cancelledAt: null,
      recurrenceRule: "FREQ=DAILY;COUNT=5",
      start,
      end: new Date(start.getTime() + H),
      exceptions: [],
    });
    await cancelRoomBooking("b1", "u1", { scope: "this", occurrenceStart: new Date(start.getTime() + DAY) });
    expect(emitMany).toHaveBeenCalledWith(m, [expect.objectContaining({ data: { roomId: "r1", scope: "this" } })]);
  });

  it("emits nothing for a booking already cancelled or a refused occurrence", async () => {
    m.roomBooking.findUnique.mockResolvedValue({ id: "b1", roomId: "r1", cancelledAt: new Date() });
    await cancelRoomBooking("b1", "u1");
    m.roomBooking.findUnique.mockResolvedValue({
      id: "b1",
      roomId: "r1",
      cancelledAt: null,
      recurrenceRule: "FREQ=DAILY;COUNT=5",
      ...future(),
      exceptions: [],
    });
    expect(await cancelRoomBooking("b1", "u1", { scope: "this" })).toMatchObject({ ok: false, status: 400 });
    expect(emitMany).not.toHaveBeenCalled();
  });

  it("emits cancelled before the hard delete in releaseRoomBookings", async () => {
    m.roomBooking.findMany.mockResolvedValue([{ id: "b1", roomId: "r1", userId: "u1" }]);
    await releaseRoomBookings(["b1"]);
    expect(emitMany).toHaveBeenCalledWith(m, [expect.objectContaining({ entityId: "b1", actor })]);
    expect(vi.mocked(emitMany).mock.invocationCallOrder[0]).toBeLessThan(m.roomBooking.deleteMany.mock.invocationCallOrder[0]!);
  });

  it("emits a cancelled event per cycle hold released, and none when there are none", async () => {
    (m.roomBooking as Record<string, unknown>).updateManyAndReturn = vi
      .fn()
      .mockResolvedValueOnce([{ id: "h1", roomId: "r1" }, { id: "h2", roomId: "r2" }])
      .mockResolvedValueOnce([]);
    await releaseCycleRoomBookings("cy1", "InterviewHold", "u1");
    expect(emitMany).toHaveBeenCalledWith(m, [
      expect.objectContaining({ entityId: "h1", data: { roomId: "r1", scope: "all" } }),
      expect.objectContaining({ entityId: "h2", data: { roomId: "r2", scope: "all" } }),
    ]);
    vi.mocked(emitMany).mockClear();
    await releaseCycleRoomBookings("cy1", "InterviewHold", "u1");
    expect(emitMany).not.toHaveBeenCalled();
  });

  it("emits cancelled for each event hold released", async () => {
    m.roomBooking.findMany.mockResolvedValueOnce([
      { id: "b1", roomId: "r1", ...future(), recurrenceRule: null, exceptions: [] },
    ]);
    await releaseEventRoomBookings("u1", "evt1");
    expect(emitMany).toHaveBeenCalledWith(m, [expect.objectContaining({ entityId: "b1", data: { roomId: "r1", scope: "all" } })]);
  });

  it("emits extended after extending, and nothing when the room is taken", async () => {
    const live = {
      id: "b1",
      roomId: "r1",
      cancelledAt: null,
      source: "Display",
      applicationCycleId: null,
      recurrenceRule: null,
      start: at("2026-10-23T14:00:00Z"),
      end: at("2026-10-23T15:00:00Z"),
      exceptions: [],
      room: { name: "Fishbowl" },
    };
    m.roomBooking.findUnique.mockResolvedValue(live);
    await extendRoomBooking("b1", live.start, 15, "u1");
    expect(emit).toHaveBeenCalledExactlyOnceWith(m, {
      type: "room_booking.updated",
      entityId: "b1",
      actor,
      data: { roomId: "r1", change: "extended" },
    });
    vi.mocked(emit).mockClear();
    m.roomBooking.findMany.mockResolvedValue([
      { id: "nxt", title: "Next", start: live.end, end: new Date(live.end.getTime() + H), user: ada },
    ]);
    expect(await extendRoomBooking("b1", live.start, 15, "u1")).toMatchObject({ ok: false, status: 409 });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits retimed for each hold moved with its event", async () => {
    const start = at("2026-09-21T15:00:00Z");
    m.roomBooking.findMany
      .mockResolvedValueOnce([
        { id: "b1", roomId: "r1", room: { name: "Studio" }, recurrenceRule: null, exceptions: [] },
        { id: "b2", roomId: "r2", room: { name: "Lounge" }, recurrenceRule: null, exceptions: [] },
      ])
      .mockResolvedValue([]);
    await retimeEventRoomBookings({ userId: "u1", sourceEventId: "evt1", start, end: new Date(start.getTime() + H) });
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenCalledWith(m, {
      type: "room_booking.updated",
      entityId: "b2",
      actor,
      data: { roomId: "r2", change: "retimed" },
    });
  });

  it("emits nothing when a retime is refused", async () => {
    m.roomBooking.findMany
      .mockResolvedValueOnce([{ id: "b1", roomId: "r1", room: { name: "Studio" }, recurrenceRule: null, exceptions: [] }])
      .mockResolvedValueOnce([{ id: "x", title: "Busy", start: new Date(Date.now()), end: new Date(Date.now() + 9 * H), user: ada }]);
    const start = new Date(Date.now() + H);
    const res = await retimeEventRoomBookings({ userId: "u1", sourceEventId: "evt1", start, end: new Date(start.getTime() + H) });
    expect(res).toMatchObject({ ok: false, status: 409 });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits edited when a member changes their booking", async () => {
    const { start, end } = future();
    m.roomBooking.findUnique.mockResolvedValue({
      id: "b1",
      roomId: "r1",
      userId: "u1",
      title: "x",
      source: "Web",
      sourceEventId: null,
      cancelledAt: null,
      applicationCycleId: null,
      recurrenceRule: null,
      start,
      end,
      exceptions: [],
    });
    const res = await updateRoomBookingAsMember("b1", "u1", { start, end: new Date(end.getTime() + 15 * 60_000) });
    expect(res).toMatchObject({ ok: true });
    expect(emit).toHaveBeenCalledExactlyOnceWith(m, {
      type: "room_booking.updated",
      entityId: "b1",
      actor,
      data: { roomId: "r1", change: "edited" },
    });
  });

  it("emits nothing when someone else tries to edit a booking", async () => {
    const { start, end } = future();
    m.roomBooking.findUnique.mockResolvedValue({
      id: "b1",
      roomId: "r1",
      userId: "owner",
      source: "Web",
      sourceEventId: null,
      cancelledAt: null,
      recurrenceRule: null,
      start,
      end,
      exceptions: [],
    });
    vi.mocked(isCore).mockResolvedValue(false);
    expect(await updateRoomBookingAsMember("b1", "u1", { start, end })).toMatchObject({ ok: false, status: 403 });
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("room admin events", () => {
  it("emits created and updated with the admin as actor", async () => {
    (m.room as Record<string, unknown>).create = vi.fn().mockResolvedValue({ id: "r9" });
    (m.room as Record<string, unknown>).update = vi.fn().mockResolvedValue({});
    const request = new Request("http://x/");
    await createRoom({ name: "Den", description: null, capacity: 4 }, "admin1", request);
    expect(emit).toHaveBeenLastCalledWith(m, {
      type: "room.created",
      entityId: "r9",
      actor: { kind: "member", userId: "admin1" },
      data: { archived: null },
      request,
    });
    await updateRoom("r9", { archived: true }, "admin1", request);
    expect((m.room as Record<string, ReturnType<typeof vi.fn>>).update).toHaveBeenLastCalledWith({
      where: { id: "r9" },
      data: { archivedAt: expect.any(Date) },
    });
    expect(emit).toHaveBeenLastCalledWith(m, expect.objectContaining({ type: "room.updated", data: { archived: true } }));
    await updateRoom("r9", { name: "Den 2", description: null, capacity: 5 }, "admin1");
    expect(emit).toHaveBeenLastCalledWith(m, expect.objectContaining({ data: { archived: null } }));
  });

  it("emits nothing when the update throws", async () => {
    (m.room as Record<string, unknown>).update = vi.fn().mockRejectedValue(new Error("down"));
    await expect(updateRoom("r9", { archived: false }, "admin1")).rejects.toThrow("down");
    expect(emit).not.toHaveBeenCalled();
  });
});
