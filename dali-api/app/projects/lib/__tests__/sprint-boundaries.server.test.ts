import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { scheduledMeeting: { findUnique: vi.fn() } } }));

import { prisma } from "~/lib/db.server";
import { loadMeetingDates, meetingDatesBetween } from "~/projects/lib/sprint-boundaries.server";

const d = (y: number, m: number, day: number) => Date.UTC(y, m - 1, day);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

// Wed 2026-09-16 19:00 EDT
const selectedAt = new Date("2026-09-16T23:00:00Z");
const weekly = { selectedAt, durationMinutes: 60, recurrenceRule: "FREQ=WEEKLY;BYDAY=WE" };
const start = d(2026, 9, 14);
const end = d(2026, 10, 11);

describe("meetingDatesBetween", () => {
  it("expands a weekly meeting into Eastern calendar dates inside the term", () => {
    expect(meetingDatesBetween(weekly, [], start, end).map(iso)).toEqual([
      "2026-09-16",
      "2026-09-23",
      "2026-09-30",
      "2026-10-07",
    ]);
  });

  it("keeps an evening meeting on its Eastern day even when UTC has rolled over", () => {
    const late = { ...weekly, selectedAt: new Date("2026-09-17T02:30:00Z") };
    expect(meetingDatesBetween(late, [], start, end).map(iso)[0]).toBe("2026-09-16");
  });

  it("drops a cancelled occurrence", () => {
    const ex = [{ originalStart: new Date("2026-09-23T23:00:00Z"), overrideStart: null, overrideDurationMin: null, cancelled: true }];
    expect(meetingDatesBetween(weekly, ex, start, end).map(iso)).toEqual(["2026-09-16", "2026-09-30", "2026-10-07"]);
  });

  it("follows a moved occurrence to its new day", () => {
    const ex = [
      {
        originalStart: new Date("2026-09-23T23:00:00Z"),
        overrideStart: new Date("2026-09-24T23:00:00Z"),
        overrideDurationMin: null,
        cancelled: false,
      },
    ];
    expect(meetingDatesBetween(weekly, ex, start, end).map(iso)).toContain("2026-09-24");
    expect(meetingDatesBetween(weekly, ex, start, end).map(iso)).not.toContain("2026-09-23");
  });

  it("drops a moved occurrence that lands outside the term", () => {
    const ex = [{ originalStart: new Date("2026-10-07T23:00:00Z"), overrideStart: new Date("2026-10-14T23:00:00Z"), overrideDurationMin: null, cancelled: false }];
    expect(meetingDatesBetween(weekly, ex, start, end).map(iso)).not.toContain("2026-10-14");
  });

  it("returns the single date of a one-off meeting", () => {
    expect(meetingDatesBetween({ ...weekly, recurrenceRule: null }, [], start, end).map(iso)).toEqual(["2026-09-16"]);
  });

  it("returns nothing for an unscheduled meeting", () => {
    expect(meetingDatesBetween({ ...weekly, selectedAt: null }, [], start, end)).toEqual([]);
  });
});

describe("loadMeetingDates", () => {
  const find = prisma.scheduledMeeting.findUnique as unknown as ReturnType<typeof vi.fn>;

  it("loads the meeting with its exceptions", async () => {
    find.mockResolvedValue({ ...weekly, status: "Confirmed", exceptions: [] });
    expect((await loadMeetingDates("m1", start, end)).map(iso)).toHaveLength(4);
    expect(find).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "m1" } }));
  });

  it("returns nothing for a missing or cancelled meeting", async () => {
    find.mockResolvedValueOnce(null);
    expect(await loadMeetingDates("m1", start, end)).toEqual([]);
    find.mockResolvedValueOnce({ ...weekly, status: "Cancelled", exceptions: [] });
    expect(await loadMeetingDates("m1", start, end)).toEqual([]);
  });
});
