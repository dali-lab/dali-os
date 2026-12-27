import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/calendar/lib/google-calendar.server");

import {
  computeFreeIntervals,
  computeGroupFreeBusy,
  computeUserFreeBusy,
  type ComputeInput,
  type Interval,
} from "~/calendar/lib/availability.server";
import { prisma } from "~/lib/db.server";
import { fetchBusyFromLinks } from "~/calendar/lib/google-calendar.server";

// Helpers ------------------------------------------------------------------

const TZ = "America/New_York";

// Build a default 9–5 Mon–Fri working-hours array.
function defaultWorkingHours() {
  return [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
    dayOfWeek: dow,
    enabled: dow >= 1 && dow <= 5,
    startMinute: 9 * 60,
    endMinute: 17 * 60,
  }));
}

// Wed 2026-05-13 ... Tue 2026-05-19 spanning a normal week well clear of DST.
// 2026 DST in NY: starts 2026-03-08, ends 2026-11-01.
function weekWindow(): { start: Date; end: Date } {
  return {
    start: new Date("2026-05-11T04:00:00Z"), // Mon 00:00 NY
    end: new Date("2026-05-18T04:00:00Z"),   // Mon 00:00 NY next week
  };
}

function baseInput(overrides: Partial<ComputeInput> = {}): ComputeInput {
  const w = weekWindow();
  return {
    windowStart: w.start,
    windowEnd: w.end,
    workingHours: defaultWorkingHours(),
    externalBusy: [],
    bufferMin: 0,
    timezone: TZ,
    ...overrides,
  };
}

function totalMinutes(intervals: Interval[]): number {
  return intervals.reduce((acc, i) => acc + (i.end.getTime() - i.start.getTime()) / 60_000, 0);
}

// Tests --------------------------------------------------------------------

describe("computeFreeIntervals — working hours projection", () => {
  it("returns 5 weekday work blocks for a Mon–Mon window", () => {
    const out = computeFreeIntervals(baseInput());
    expect(out.free).toHaveLength(5);
    // Each block is 8 hours (9–17).
    expect(totalMinutes(out.free)).toBe(5 * 8 * 60);
  });

  it("returns nothing when window has zero length", () => {
    const w = weekWindow();
    const out = computeFreeIntervals(baseInput({ windowStart: w.start, windowEnd: w.start }));
    expect(out.free).toEqual([]);
    expect(out.busy).toEqual([]);
  });

  it("excludes disabled days entirely", () => {
    const wh = defaultWorkingHours().map((d) => (d.dayOfWeek === 1 ? { ...d, enabled: false } : d));
    const out = computeFreeIntervals(baseInput({ workingHours: wh }));
    // Monday removed → 4 blocks.
    expect(out.free).toHaveLength(4);
  });

  it("handles a window that doesn't start on a day boundary", () => {
    // Monday 14:00 NY → Monday 17:00 NY (3h).
    const out = computeFreeIntervals(
      baseInput({
        windowStart: new Date("2026-05-11T18:00:00Z"),
        windowEnd: new Date("2026-05-11T21:00:00Z"),
      }),
    );
    expect(totalMinutes(out.free)).toBe(3 * 60);
  });
});

describe("computeFreeIntervals — working intervals", () => {
  it("returns working hours without busy subtracted, skipping disabled days", () => {
    const wh = defaultWorkingHours().map((d) => (d.dayOfWeek === 1 ? { ...d, enabled: false } : d));
    const externalBusy: Interval[] = [
      { start: new Date("2026-05-12T18:00:00Z"), end: new Date("2026-05-12T20:00:00Z") },
    ];
    const out = computeFreeIntervals(baseInput({ workingHours: wh, externalBusy }));
    expect(out.working).toHaveLength(4);
    expect(out.working[0]).toEqual({
      start: new Date("2026-05-12T13:00:00Z"),
      end: new Date("2026-05-12T21:00:00Z"),
    });
  });

  it("merges overlapping segments on the same day", () => {
    const wh = [
      { dayOfWeek: 2, enabled: true, startMinute: 9 * 60, endMinute: 12 * 60 },
      { dayOfWeek: 2, enabled: true, startMinute: 11 * 60, endMinute: 15 * 60 },
    ];
    const out = computeFreeIntervals(baseInput({ workingHours: wh }));
    expect(out.working).toEqual([
      { start: new Date("2026-05-12T13:00:00Z"), end: new Date("2026-05-12T19:00:00Z") },
    ]);
  });
});

describe("computeFreeIntervals — external busy", () => {
  it("subtracts external busy intervals from working hours", () => {
    const externalBusy: Interval[] = [
      { start: new Date("2026-05-12T18:00:00Z"), end: new Date("2026-05-12T20:00:00Z") },
    ];
    const out = computeFreeIntervals(baseInput({ externalBusy }));
    expect(totalMinutes(out.free)).toBe(40 * 60 - 2 * 60);
  });
});

describe("computeUserFreeBusy — calendar coverage", () => {
  // Regression guard for the "everyone free" bug: a participant with no linked
  // calendar (or a failed sync) has NO real busy source, so their computed free
  // is a working-hours/24-7 default. computeUserFreeBusy must flag that so the
  // UI never counts them as confirmed-free.
  const w = weekWindow();

  beforeEach(() => {
    vi.mocked(fetchBusyFromLinks).mockResolvedValue([]);
    vi.mocked(prisma.userAvailabilitySettings.findMany).mockResolvedValue([]);
    vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: "u1", timeZone: TZ }] as never);
    vi.mocked(prisma.workingHoursDay.findMany).mockResolvedValue([]);
  });

  it("reports hasCalendar=false when the user has no linked calendar", async () => {
    vi.mocked(prisma.userCalendarLink.findMany).mockResolvedValue([] as never);
    const out = await computeUserFreeBusy("u1", w.start, w.end);
    expect(out.hasCalendar).toBe(false);
    expect(out.calendarError).toBe(false);
  });

  it("reports hasCalendar=true for a linked, healthy calendar", async () => {
    vi.mocked(prisma.userCalendarLink.findMany).mockResolvedValue([
      { userId: "u1", syncError: null },
    ] as never);
    const out = await computeUserFreeBusy("u1", w.start, w.end);
    expect(out.hasCalendar).toBe(true);
    expect(out.calendarError).toBe(false);
  });

  it("flags calendarError when a linked calendar's last sync failed", async () => {
    vi.mocked(prisma.userCalendarLink.findMany).mockResolvedValue([
      { userId: "u1", syncError: "token expired" },
    ] as never);
    const out = await computeUserFreeBusy("u1", w.start, w.end);
    expect(out.hasCalendar).toBe(true);
    expect(out.calendarError).toBe(true);
  });
});

describe("computeGroupFreeBusy", () => {
  const w = weekWindow();
  const ids = Array.from({ length: 24 }, (_, i) => `u${i}`);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchBusyFromLinks).mockResolvedValue([]);
    vi.mocked(prisma.userAvailabilitySettings.findMany).mockResolvedValue([]);
    vi.mocked(prisma.user.findMany).mockResolvedValue([]);
    vi.mocked(prisma.workingHoursDay.findMany).mockResolvedValue([]);
    vi.mocked(prisma.userCalendarLink.findMany).mockResolvedValue(
      ids.map((userId) => ({ id: `link-${userId}`, userId, syncError: null })) as never,
    );
  });

  it("asks the database once per table however many people there are", async () => {
    await computeGroupFreeBusy(ids, w.start, w.end);
    for (const table of [prisma.userAvailabilitySettings, prisma.user, prisma.workingHoursDay, prisma.userCalendarLink]) {
      expect(table.findMany).toHaveBeenCalledOnce();
    }
  });

  it("starts everyone's calendar read before any of them answers", async () => {
    let answer = () => {};
    const held = new Promise<never[]>((resolve) => (answer = () => resolve([])));
    vi.mocked(fetchBusyFromLinks).mockReturnValue(held);
    const reading = computeGroupFreeBusy(ids, w.start, w.end);
    await vi.waitFor(() => expect(fetchBusyFromLinks).toHaveBeenCalledTimes(24));
    answer();
    expect((await reading).map((p) => p.userId)).toEqual(ids);
  });

  it("keeps each person's hours, buffer and busy time their own", async () => {
    vi.mocked(prisma.workingHoursDay.findMany).mockResolvedValue(
      defaultWorkingHours().map((h) => ({ ...h, userId: "u1" })) as never,
    );
    vi.mocked(prisma.userAvailabilitySettings.findMany).mockResolvedValue([
      { userId: "u0", defaultEventBufferMin: 0 },
    ] as never);
    vi.mocked(fetchBusyFromLinks).mockImplementation(async ([link]) =>
      link!.id === "link-u0" ? ([{ start: "2026-05-13T14:00:00Z", end: "2026-05-13T15:00:00Z" }] as never) : [],
    );
    const [first, second] = await computeGroupFreeBusy(["u0", "u1"], w.start, w.end, TZ);
    expect(totalMinutes(first!.busy)).toBe(60);
    expect(second!.busy).toEqual([]);
    expect(totalMinutes(second!.working)).toBeLessThan(totalMinutes(first!.working));
  });
});

describe("computeFreeIntervals — DST boundary", () => {
  it("returns 8-hour block on a fall-back day", () => {
    // 2026-11-01 is DST end in NY (the 25-hour day). Working hours 9–17
    // should still be 8h because hours are anchored to local time.
    const out = computeFreeIntervals({
      windowStart: new Date("2026-11-01T04:00:00Z"), // Sun 00:00 EDT
      windowEnd: new Date("2026-11-02T05:00:00Z"),   // Mon 00:00 EST
      workingHours: [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
        dayOfWeek: dow,
        enabled: true,
        startMinute: 9 * 60,
        endMinute: 17 * 60,
      })),
      externalBusy: [],
      bufferMin: 0,
      timezone: TZ,
    });
    // Only Sunday's 9–17 falls fully inside the window — Monday's 9–17 is
    // past windowEnd (Mon 00:00 EST).
    expect(totalMinutes(out.free)).toBe(8 * 60);
    expect(out.working[0].start.toISOString()).toBe("2026-11-01T14:00:00.000Z"); // 9:00 EST
    expect(out.working[0].end.toISOString()).toBe("2026-11-01T22:00:00.000Z"); // 17:00 EST
  });

  it("keeps wall-clock working hours on a spring-forward day", () => {
    const out = computeFreeIntervals({
      windowStart: new Date("2027-03-14T05:00:00Z"), // Sun 00:00 EST
      windowEnd: new Date("2027-03-15T04:00:00Z"), // Mon 00:00 EDT
      workingHours: [{ dayOfWeek: 0, enabled: true, startMinute: 9 * 60, endMinute: 17 * 60 }],
      externalBusy: [],
      bufferMin: 0,
      timezone: TZ,
    });
    expect(out.working[0].start.toISOString()).toBe("2027-03-14T13:00:00.000Z"); // 9:00 EDT
    expect(out.working[0].end.toISOString()).toBe("2027-03-14T21:00:00.000Z"); // 17:00 EDT
  });

  it("treats minute 1440 as the next local midnight on a 25-hour day", () => {
    const out = computeFreeIntervals({
      windowStart: new Date("2026-11-01T04:00:00Z"),
      windowEnd: new Date("2026-11-02T05:00:00Z"),
      workingHours: [{ dayOfWeek: 0, enabled: true, startMinute: 0, endMinute: 1440 }],
      externalBusy: [],
      bufferMin: 0,
      timezone: TZ,
    });
    expect(totalMinutes(out.free)).toBe(25 * 60);
  });
});
