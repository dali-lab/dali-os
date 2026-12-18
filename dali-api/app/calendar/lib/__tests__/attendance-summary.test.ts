import { describe, it, expect } from "vitest";
import {
  CHANGE_WINDOW_DAYS,
  LATE_CUTOFF_MIN,
  attendanceSections,
  canChange,
  changeWindowEndsAt,
  clampArrival,
  defaultLate,
  summarize,
  visibleTime,
  type SummaryRow,
} from "~/calendar/lib/attendance-summary";

const START = new Date("2026-12-10T19:00:00Z");
const END = new Date("2026-12-10T20:00:00Z");
const min = (n: number) => new Date(START.getTime() + n * 60_000);
const occ = { occurrenceStart: START, occurrenceEnd: END };

describe("constants", () => {
  it("uses a 10 minute late cutoff and a 7 day change window", () => {
    expect(LATE_CUTOFF_MIN).toBe(10);
    expect(CHANGE_WINDOW_DAYS).toBe(7);
  });
});

describe("defaultLate", () => {
  it("is late only strictly after the cutoff for self check-in and scans", () => {
    for (const source of ["SelfCheckIn", "Scan"] as const) {
      expect(defaultLate({ source, at: min(-5), ...occ })).toBe(false);
      expect(defaultLate({ source, at: min(10), ...occ })).toBe(false);
      expect(defaultLate({ source, at: new Date(min(10).getTime() + 1000), ...occ })).toBe(true);
    }
  });

  it("defaults a marker's Here after the cutoff to late", () => {
    expect(defaultLate({ source: "Marker", at: min(9), ...occ })).toBe(false);
    expect(defaultLate({ source: "Marker", at: min(11), ...occ })).toBe(true);
  });

  it("keeps bulk marking on time", () => {
    expect(defaultLate({ source: "Marker", at: min(12), ...occ, bulk: true })).toBe(false);
  });

  it("leaves the choice to the caller for a marker or scan after the end", () => {
    expect(defaultLate({ source: "Marker", at: min(61), ...occ })).toBeNull();
    expect(defaultLate({ source: "Scan", at: min(61), ...occ })).toBeNull();
    expect(defaultLate({ source: "Marker", at: min(61), ...occ, bulk: true })).toBeNull();
    expect(defaultLate({ source: "Marker", at: END, ...occ })).toBe(true);
  });

  it("treats a self check-in in the grace after the end as late", () => {
    expect(defaultLate({ source: "SelfCheckIn", at: min(70), ...occ })).toBe(true);
  });

  it("never makes a System write late", () => {
    expect(defaultLate({ source: "System", at: min(75), ...occ })).toBe(false);
  });
});

describe("clampArrival", () => {
  it("keeps an arrival inside the sitting with at least a minute of hours", () => {
    expect(clampArrival(min(-5), START, END)).toEqual(START);
    expect(clampArrival(min(20), START, END)).toEqual(min(20));
    expect(clampArrival(min(90), START, END)).toEqual(min(59));
  });
});

describe("summarize", () => {
  const r = (userId: string, status: SummaryRow["status"], late = false): SummaryRow => ({ userId, status, late });

  it("counts here over invited minus excused and optional", () => {
    const s = summarize({
      rows: [r("a", "Here"), r("b", "Here", true), r("c", "Absent"), r("d", "Excused"), r("e", null)],
      invitedUserIds: ["a", "b", "c", "d", "e", "f"],
    });
    expect(s).toEqual({
      here: 2,
      late: 1,
      absent: 1,
      excused: 1,
      notMarked: 2,
      optionalNotCounted: 0,
      denominator: 5,
      rate: 2 / 5,
    });
  });

  it("leaves optional people out unless they came, then counts them on both sides", () => {
    const s = summarize({
      rows: [r("a", "Here"), r("o1", "Here"), r("o2", "Absent"), r("b", null)],
      invitedUserIds: ["a", "b", "o1", "o2", "o3"],
      optionalUserIds: ["o1", "o2", "o3"],
    });
    expect(s).toMatchObject({ here: 2, notMarked: 1, absent: 0, optionalNotCounted: 2, denominator: 3, rate: 2 / 3 });
  });

  it("counts walk-ins who aren't on the invite list as invited", () => {
    const s = summarize({ rows: [r("a", "Here"), r("walkin", "Here")], invitedUserIds: ["a", "b"] });
    expect(s).toMatchObject({ here: 2, notMarked: 1, denominator: 3 });
  });

  it("has no rate when nobody is expected", () => {
    const s = summarize({ rows: [r("d", "Excused")], invitedUserIds: ["d"] });
    expect(s).toMatchObject({ denominator: 0, rate: null });
  });
});

describe("attendanceSections", () => {
  it("groups rows into Here, Absent, Excused, Not marked and Optional", () => {
    const rows = [
      { userId: "a", status: "Here" as const },
      { userId: "o1", status: "Here" as const },
      { userId: "o2", status: "Absent" as const },
      { userId: "b", status: "Absent" as const },
      { userId: "c", status: "Excused" as const },
      { userId: "d", status: null },
    ];
    const s = attendanceSections({ rows, optionalUserIds: ["o1", "o2"] });
    const ids = (xs: { userId: string }[]) => xs.map((x) => x.userId);
    expect(ids(s.here)).toEqual(["a", "o1"]);
    expect(ids(s.absent)).toEqual(["b"]);
    expect(ids(s.excused)).toEqual(["c"]);
    expect(ids(s.notMarked)).toEqual(["d"]);
    expect(ids(s.optional)).toEqual(["o2"]);
  });
});

describe("change window", () => {
  const H = 60 * 60_000;

  it("ends 7 days after the sitting's end", () => {
    expect(changeWindowEndsAt(END)).toEqual(new Date(END.getTime() + 7 * 24 * H));
  });

  it("is open to markers at 6 days 23 hours and closed at 7 days", () => {
    const base = { canMark: true, isCoreOrAdmin: false, occurrenceEnd: END };
    expect(canChange({ ...base, now: new Date(END.getTime() + 6 * 24 * H + 23 * H) })).toBe(true);
    expect(canChange({ ...base, now: new Date(END.getTime() + 7 * 24 * H) })).toBe(false);
  });

  it("stays open to Core and Admin, and closed to people who can't mark", () => {
    const later = new Date(END.getTime() + 30 * 24 * H);
    expect(canChange({ canMark: true, isCoreOrAdmin: true, occurrenceEnd: END, now: later })).toBe(true);
    expect(canChange({ canMark: false, isCoreOrAdmin: false, occurrenceEnd: END, now: START })).toBe(false);
  });
});

describe("visibleTime", () => {
  const time = new Date("2026-12-10T19:04:00Z");

  it.each([
    ["their own row, without time access", "me", "me", false, time],
    ["someone else's row, with time access", "organizer", "me", true, time],
    ["someone else's row, without time access", "peer", "me", false, null],
  ])("shows %s", (_label, viewerId, rowUserId, canSeeTimes, expected) => {
    expect(visibleTime({ viewerId, rowUserId, canSeeTimes, time })).toEqual(expected);
  });

  it("returns null when there's no time", () => {
    expect(visibleTime({ viewerId: "me", rowUserId: "me", canSeeTimes: true, time: null })).toBeNull();
  });
});
