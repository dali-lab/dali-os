import { beforeEach, describe, expect, it, vi } from "vitest";

const p = vi.hoisted(() => ({
  scheduledMeeting: { findMany: vi.fn() },
  memberClass: { findMany: vi.fn() },
  roomBooking: { findMany: vi.fn() },
  workingHoursDay: { findMany: vi.fn() },
  user: { findUnique: vi.fn() },
  booking: { findMany: vi.fn() },
  userCalendarLink: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma: p, Prisma: {} }));
vi.mock("~/calendar/lib/google-calendar.server", () => ({ fetchBusyEvents: vi.fn() }));

import { fetchBusyEvents } from "~/calendar/lib/google-calendar.server";
import {
  DEFAULT_WORKING_HOURS,
  computeSlots,
  loadHostBusy,
  loadSlots,
  loadWorkingHours,
  type ActiveBooking,
  type ComputeSlotsInput,
  type SlotLink,
} from "~/booking/lib/slots.server";

const TZ = "America/New_York";
const NOW = new Date("2026-12-01T12:00:00Z");
// Monday 2026-12-07, EST: 9:00 ET is 14:00Z.
const MON_START = new Date("2026-12-07T05:00:00Z");
const MON_END = new Date("2026-12-08T05:00:00Z");
const at = (hhmmZ: string, day = "2026-12-07") => new Date(`${day}T${hhmmZ}:00Z`);

const link: SlotLink = {
  id: "l1",
  kind: "OneOnOne",
  seats: 1,
  bufferMin: 0,
  minNoticeMin: 0,
  maxDaysAhead: 60,
  dailyCap: null,
};

function input(over: Partial<ComputeSlotsInput> = {}): ComputeSlotsInput {
  return {
    link,
    durationMin: 30,
    rangeStart: MON_START,
    rangeEnd: MON_END,
    now: NOW,
    hostTimezone: TZ,
    workingHours: DEFAULT_WORKING_HOURS,
    busy: [],
    bookings: [],
    ...over,
  };
}
const starts = (r: ReturnType<typeof computeSlots>) => r.slots.map((s) => s.start.slice(11, 16));

describe("computeSlots", () => {
  it("offers every half hour inside working hours in the host zone", () => {
    const r = computeSlots(input());
    expect(r.hostTimezone).toBe(TZ);
    expect(starts(r)[0]).toBe("14:00");
    expect(starts(r).at(-1)).toBe("21:30");
    expect(r.slots).toHaveLength(16);
    expect(r.slots[0]).toMatchObject({ end: "2026-12-07T14:30:00.000Z", seatsLeft: 1, full: false });
  });

  it("offers nothing on a day with no working hours", () => {
    const sat = computeSlots(input({ rangeStart: new Date("2026-12-05T05:00:00Z"), rangeEnd: new Date("2026-12-06T05:00:00Z") }));
    expect(sat.slots).toEqual([]);
  });

  it("fits a longer duration inside the window end", () => {
    const r = computeSlots(input({ durationMin: 90 }));
    expect(starts(r).at(-1)).toBe("20:30");
  });

  it("uses a 15 minute step for 15 minute links", () => {
    expect(starts(computeSlots(input({ durationMin: 15 }))).slice(0, 3)).toEqual(["14:00", "14:15", "14:30"]);
  });

  it("uses custom windows instead of working hours", () => {
    const r = computeSlots(
      input({ workingHours: [{ dayOfWeek: 1, enabled: true, startMinute: 12 * 60, endMinute: 13 * 60 }] }),
    );
    expect(starts(r)).toEqual(["17:00", "17:30"]);
  });

  it("subtracts busy time", () => {
    const r = computeSlots(input({ busy: [{ start: at("15:00"), end: at("16:00") }] }));
    expect(starts(r)).not.toContain("15:00");
    expect(starts(r)).not.toContain("15:30");
    expect(starts(r)).toContain("14:30");
    expect(starts(r)).toContain("16:00");
  });

  it("pads busy time with the buffer on both sides", () => {
    const r = computeSlots(input({ link: { ...link, bufferMin: 30 }, busy: [{ start: at("16:00"), end: at("17:00") }] }));
    expect(starts(r)).not.toContain("15:30");
    expect(starts(r)).not.toContain("17:00");
    expect(starts(r)).toContain("15:00");
    expect(starts(r)).toContain("17:30");
  });

  it("applies minimum notice", () => {
    const now = new Date("2026-12-07T13:00:00Z");
    const r = computeSlots(input({ now, link: { ...link, minNoticeMin: 120 } }));
    expect(starts(r)[0]).toBe("15:00");
  });

  it("stops at the booking horizon", () => {
    const r = computeSlots(
      input({
        rangeStart: new Date("2026-12-01T05:00:00Z"),
        rangeEnd: new Date("2026-12-31T05:00:00Z"),
        link: { ...link, maxDaysAhead: 7 },
      }),
    );
    expect(r.slots.length).toBeGreaterThan(0);
    expect(Math.max(...r.slots.map((s) => new Date(s.start).getTime()))).toBeLessThanOrEqual(NOW.getTime() + 7 * 86_400_000);
  });

  it("removes slots held by a confirmed booking, and by an unexpired hold, but not an expired one", () => {
    const base = { linkId: "l1", durationMinutes: 30 } as const;
    const bookings: ActiveBooking[] = [
      { ...base, start: at("14:00"), status: "Confirmed", heldUntil: null },
      { ...base, start: at("14:30"), status: "Held", heldUntil: new Date(NOW.getTime() + 60_000) },
      { ...base, start: at("15:00"), status: "Held", heldUntil: new Date(NOW.getTime() - 60_000) },
    ];
    const r = computeSlots(input({ bookings }));
    expect(starts(r)).not.toContain("14:00");
    expect(starts(r)).not.toContain("14:30");
    expect(starts(r)).toContain("15:00");
  });

  it("blocks a one on one link with a booking from another of the host's links", () => {
    const r = computeSlots(
      input({ bookings: [{ linkId: "other", start: at("14:00"), durationMinutes: 60, status: "Confirmed", heldUntil: null }] }),
    );
    expect(starts(r)).not.toContain("14:30");
    expect(starts(r)[0]).toBe("15:00");
  });

  it("closes the day once the daily cap is reached", () => {
    const bookings: ActiveBooking[] = [
      { linkId: "l1", start: at("14:00"), durationMinutes: 30, status: "Confirmed", heldUntil: null },
      { linkId: "l1", start: at("15:00"), durationMinutes: 30, status: "Confirmed", heldUntil: null },
    ];
    expect(computeSlots(input({ link: { ...link, dailyCap: 2 }, bookings })).slots).toEqual([]);
    expect(computeSlots(input({ link: { ...link, dailyCap: 3 }, bookings })).slots.length).toBeGreaterThan(0);
  });

  it("counts the daily cap in the host's day, not UTC", () => {
    const lateBooking: ActiveBooking = {
      linkId: "l1",
      start: new Date("2026-12-08T03:00:00Z"),
      durationMinutes: 30,
      status: "Confirmed",
      heldUntil: null,
    };
    const r = computeSlots(input({ link: { ...link, dailyCap: 1 }, bookings: [lateBooking] }));
    expect(r.slots).toEqual([]);
  });
});

describe("computeSlots office hours", () => {
  const oh: SlotLink = { ...link, kind: "OfficeHours", seats: 3 };
  const booked = (n: number): ActiveBooking[] =>
    Array.from({ length: n }, () => ({
      linkId: "l1",
      start: at("15:00"),
      durationMinutes: 30,
      status: "Confirmed" as const,
      heldUntil: null,
    }));
  const meetingBusy = [{ start: at("15:00"), end: at("15:30") }];

  it("keeps a slot open with seats left even though its own meeting shows as busy", () => {
    const r = computeSlots(input({ link: oh, bookings: booked(2), busy: meetingBusy }));
    expect(r.slots.find((s) => s.start === "2026-12-07T15:00:00.000Z")).toMatchObject({ seatsLeft: 1, full: false });
  });

  it("keeps a full slot in the list flagged full", () => {
    const r = computeSlots(input({ link: oh, bookings: booked(3), busy: meetingBusy }));
    expect(r.slots.find((s) => s.start === "2026-12-07T15:00:00.000Z")).toMatchObject({ seatsLeft: 0, full: true });
  });

  it("does not let a one on one style conflict through: other links still block", () => {
    const other: ActiveBooking = { linkId: "other", start: at("16:00"), durationMinutes: 30, status: "Confirmed", heldUntil: null };
    const r = computeSlots(input({ link: oh, bookings: [other] }));
    expect(starts(r)).not.toContain("16:00");
  });

  it("blocks an overlapping slot at a different start on the same link", () => {
    const r = computeSlots(input({ link: oh, durationMin: 45, bookings: [{ ...booked(1)[0], durationMinutes: 45 }] }));
    expect(starts(r)).not.toContain("15:30");
    expect(starts(r)).toContain("15:00");
    expect(starts(r)).toContain("16:00");
  });

  it("drops a shared slot inside the notice window", () => {
    const r = computeSlots(input({ link: { ...oh, minNoticeMin: 100_000 }, bookings: booked(1), now: new Date("2026-12-07T14:30:00Z") }));
    expect(r.slots.find((s) => s.start === "2026-12-07T15:00:00.000Z")).toBeUndefined();
  });

  it("counts held and confirmed seats but not expired holds", () => {
    const bookings: ActiveBooking[] = [
      ...booked(1),
      { linkId: "l1", start: at("15:00"), durationMinutes: 30, status: "Held", heldUntil: new Date(NOW.getTime() - 1000) },
    ];
    const r = computeSlots(input({ link: oh, bookings, busy: meetingBusy }));
    expect(r.slots.find((s) => s.start === "2026-12-07T15:00:00.000Z")?.seatsLeft).toBe(2);
  });
});

describe("loadHostBusy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchBusyEvents).mockResolvedValue([]);
    p.scheduledMeeting.findMany.mockResolvedValue([]);
    p.memberClass.findMany.mockResolvedValue([]);
    p.roomBooking.findMany.mockResolvedValue([]);
  });

  it("includes Google busy, DALI-only meetings the host is in, local classes and room bookings", async () => {
    vi.mocked(fetchBusyEvents).mockResolvedValue([
      { start: "2026-12-07T14:00:00Z", end: "2026-12-07T14:30:00Z" },
    ] as never);
    p.scheduledMeeting.findMany.mockResolvedValue([
      { selectedAt: at("15:00"), durationMinutes: 30, recurrenceRule: null, exceptions: [] },
    ]);
    p.memberClass.findMany.mockResolvedValue([
      {
        meetings: [{ kind: "main", days: [1], startMin: 11 * 60, endMin: 12 * 60 + 5 }],
        term: { startDate: new Date("2026-09-15T00:00:00Z"), endDate: new Date("2026-12-20T00:00:00Z") },
      },
    ]);
    p.roomBooking.findMany.mockResolvedValue([
      { start: at("19:00"), end: at("20:00"), recurrenceRule: null, exceptions: [] },
    ]);

    const busy = await loadHostBusy("host1", MON_START, MON_END);
    const spans = busy.map((b) => `${b.start.toISOString().slice(11, 16)}-${b.end.toISOString().slice(11, 16)}`).sort();
    expect(spans).toEqual(["14:00-14:30", "15:00-15:30", "16:00-17:05", "19:00-20:00"]);
    expect(p.scheduledMeeting.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "Confirmed",
          OR: [{ organizerId: "host1" }, { participantUserIds: { has: "host1" } }],
        }),
      }),
    );
    expect(p.memberClass.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: "host1", storage: "Local" }) }),
    );
    expect(p.roomBooking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: "host1", cancelledAt: null }) }),
    );
  });

  it("expands a recurring DALI meeting and skips cancelled occurrences", async () => {
    p.scheduledMeeting.findMany.mockResolvedValue([
      {
        selectedAt: new Date("2026-11-30T15:00:00Z"),
        durationMinutes: 60,
        recurrenceRule: "FREQ=WEEKLY;BYDAY=MO",
        exceptions: [
          { originalStart: new Date("2026-12-14T15:00:00Z"), overrideStart: null, overrideDurationMin: null, cancelled: true },
        ],
      },
    ]);
    const week = await loadHostBusy("host1", new Date("2026-12-06T05:00:00Z"), new Date("2026-12-16T05:00:00Z"));
    expect(week.map((b) => b.start.toISOString())).toEqual(["2026-12-07T15:00:00.000Z"]);
  });

  it("survives a Google read failure", async () => {
    vi.mocked(fetchBusyEvents).mockRejectedValue(new Error("down"));
    await expect(loadHostBusy("host1", MON_START, MON_END)).resolves.toEqual([]);
  });
});

describe("loadWorkingHours and loadSlots", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchBusyEvents).mockResolvedValue([]);
    p.scheduledMeeting.findMany.mockResolvedValue([]);
    p.memberClass.findMany.mockResolvedValue([]);
    p.roomBooking.findMany.mockResolvedValue([]);
    p.booking.findMany.mockResolvedValue([]);
    p.user.findUnique.mockResolvedValue({ timeZone: TZ });
  });

  it("reads the owner's working hours rows", async () => {
    p.workingHoursDay.findMany.mockResolvedValue([{ dayOfWeek: 2, enabled: true, startMinute: 600, endMinute: 660 }]);
    expect(await loadWorkingHours({ ownerId: "o", useWorkingHours: true, windows: [] })).toEqual([
      { dayOfWeek: 2, enabled: true, startMinute: 600, endMinute: 660 },
    ]);
  });

  it("falls back to weekday business hours when the owner never set any", async () => {
    p.workingHoursDay.findMany.mockResolvedValue([]);
    expect(await loadWorkingHours({ ownerId: "o", useWorkingHours: true, windows: [] })).toEqual(DEFAULT_WORKING_HOURS);
  });

  it("uses the link's own windows when it does not use working hours", async () => {
    const hours = await loadWorkingHours({
      ownerId: "o",
      useWorkingHours: false,
      windows: [{ dayOfWeek: 3, startMinute: 60, endMinute: 120 }],
    });
    expect(hours).toEqual([{ dayOfWeek: 3, startMinute: 60, endMinute: 120, enabled: true }]);
    expect(p.workingHoursDay.findMany).not.toHaveBeenCalled();
  });

  it("feeds existing bookings into the slot list", async () => {
    p.workingHoursDay.findMany.mockResolvedValue([]);
    p.booking.findMany.mockResolvedValue([
      { linkId: "l1", startTime: at("14:00"), durationMinutes: 30, status: "Confirmed", heldUntil: null },
    ]);
    const r = await loadSlots(
      { ...link, ownerId: "o", useWorkingHours: true, windows: [] },
      { durationMin: 30, rangeStart: MON_START, rangeEnd: MON_END, now: NOW },
    );
    expect(r.slots[0].start).toBe("2026-12-07T14:30:00.000Z");
  });
});
