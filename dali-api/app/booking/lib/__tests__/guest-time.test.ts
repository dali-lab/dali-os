import { describe, expect, it } from "vitest";
import {
  formatLong,
  googleCalendarUrl,
  groupSlotsByDay,
  monthWeeks,
  shiftMonth,
  stripDays,
  whereText,
  ymdIn,
  linkSummary,
} from "~/booking/lib/guest-time";

const slot = (start: string) => ({ start, end: start, seatsLeft: 1, full: false });

describe("day strip", () => {
  it("skips days without times and starts from the given day", () => {
    const days = ["2026-12-03", "2026-12-07", "2026-12-08", "2026-12-10"];
    expect(stripDays(days, "2026-12-05")).toEqual(["2026-12-07", "2026-12-08", "2026-12-10"]);
    expect(stripDays(days, "2026-12-01", 2)).toEqual(["2026-12-03", "2026-12-07"]);
  });

  it("groups slots by the day in the guest's zone", () => {
    const grouped = groupSlotsByDay([slot("2026-12-04T03:00:00.000Z"), slot("2026-12-03T20:00:00.000Z")], "America/Los_Angeles");
    expect([...grouped.keys()]).toEqual(["2026-12-03"]);
    expect(grouped.get("2026-12-03")!.map((s) => s.start)).toEqual(["2026-12-03T20:00:00.000Z", "2026-12-04T03:00:00.000Z"]);
    expect(ymdIn("2026-12-04T03:00:00.000Z", "UTC")).toBe("2026-12-04");
  });
});

describe("month grid", () => {
  it("pads the first week and the last week", () => {
    const weeks = monthWeeks({ year: 2026, month: 12 });
    expect(weeks[0]).toEqual([null, null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
    expect(weeks.at(-1)!.slice(-2)).toEqual([null, null]);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
  });

  it("rolls the year when shifting", () => {
    expect(shiftMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
  });
});

describe("copy helpers", () => {
  it("formats the long time range with one meridiem when shared", () => {
    expect(formatLong("2026-12-03T16:30:00.000Z", "2026-12-03T17:00:00.000Z", "UTC")).toMatch(
      /^Thursday, December 3, 4:30 to 5:00 PM /,
    );
  });

  it("describes where the meeting happens", () => {
    const base = { locationText: null, seats: 1, kind: "OneOnOne" };
    expect(whereText({ ...base, locationKind: "Meet" })).toBe("Google Meet, link in the invite");
    expect(whereText({ ...base, locationKind: "Meet", kind: "OfficeHours", seats: 4 })).toBe(
      "Google Meet, up to 4 people per time",
    );
    expect(whereText({ ...base, locationKind: "InPerson", locationText: "Room 3" })).toBe("Room 3");
    expect(whereText({ ...base, locationKind: "Phone" })).toBe("Phone call");
  });

  it("summarizes links for the host page", () => {
    expect(linkSummary({ kind: "OneOnOne", durations: [15, 30], seats: 1 })).toBe("One on one, 15, 30 min");
    expect(linkSummary({ kind: "OfficeHours", durations: [30], seats: 4 })).toBe("Office hours, 30 min, up to 4 people");
  });

  it("builds a Google Calendar link", () => {
    const url = new URL(
      googleCalendarUrl({ title: "Intro", start: "2026-12-03T16:30:00.000Z", end: "2026-12-03T17:00:00.000Z" }),
    );
    expect(url.searchParams.get("dates")).toBe("20261203T163000Z/20261203T170000Z");
    expect(url.searchParams.get("text")).toBe("Intro");
  });
});
