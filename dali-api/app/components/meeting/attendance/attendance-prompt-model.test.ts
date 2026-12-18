import { describe, expect, it } from "vitest";
import {
  bodyForChoice,
  bodyForTap,
  bulkTargets,
  gridRows,
  needsAbsentConfirm,
  newlyCheckedIn,
  optimistic,
  relativeAgo,
  summaryParts,
  tileNote,
} from "./attendance-prompt-model";
import type { AttendancePanelData, PanelRow } from "./types";

const row = (over: Partial<PanelRow> & { userId: string }): PanelRow => ({
  name: over.userId,
  photoUrl: null,
  optional: false,
  status: null,
  late: false,
  reason: null,
  source: null,
  markedByUserId: null,
  markedByName: null,
  markedAfterMeeting: false,
  checkedInAt: null,
  arrivedAt: null,
  markedAt: null,
  lastChange: null,
  before: null,
  ...over,
});

const panel = (rows: PanelRow[], over: Partial<AttendancePanelData> = {}): AttendancePanelData => ({
  meetingId: "m1",
  meetingTitle: "Design sync",
  occurrenceStart: "2026-12-18T20:00:00.000Z",
  startIso: "2026-12-18T20:00:00.000Z",
  endIso: "2026-12-18T21:00:00.000Z",
  viewerId: "org",
  selfCheckIn: false,
  canMark: true,
  canSeeTimes: true,
  isCoreOrAdmin: false,
  isOrganizer: true,
  canChangeNow: true,
  changeWindowEndsAt: "2026-12-25T21:00:00.000Z",
  rows,
  optionalUserIds: rows.filter((r) => r.optional).map((r) => r.userId),
  pendingRequests: [],
  names: {},
  ...over,
});

describe("bodyForChoice", () => {
  it("leaves Late to the server's default on a first Here, and clears it when switching a late Here back", () => {
    expect(bodyForChoice("here", { status: null, late: false })).toEqual({ status: "here" });
    expect(bodyForChoice("here", { status: "Here", late: true })).toEqual({ status: "here", late: false });
  });

  it("sends Late explicitly for Here, late, and plain statuses otherwise", () => {
    expect(bodyForChoice("here-late", { status: null, late: false })).toEqual({ status: "here", late: true });
    expect(bodyForChoice("absent", { status: "Here", late: false })).toEqual({ status: "absent" });
    expect(bodyForChoice("excused", { status: null, late: false })).toEqual({ status: "excused" });
  });
});

describe("bodyForTap", () => {
  it("marks an unmarked, absent or excused person here", () => {
    expect(bodyForTap({ status: null, source: null })).toEqual({ status: "here" });
    expect(bodyForTap({ status: "Absent", source: "Marker" })).toEqual({ status: "here" });
    expect(bodyForTap({ status: "Excused", source: "Marker" })).toEqual({ status: "here" });
  });

  it("un-marks a marker's Here but never undoes a pass scan or self check-in by tapping", () => {
    expect(bodyForTap({ status: "Here", source: "Marker" })).toEqual({ status: null });
    expect(bodyForTap({ status: "Here", source: "Scan" })).toBeNull();
    expect(bodyForTap({ status: "Here", source: "SelfCheckIn" })).toBeNull();
  });
});

describe("optimistic", () => {
  it("applies the status, drops Late off a non-Here row, and records the marker as the source", () => {
    const late = row({ userId: "a", status: "Here", late: true, source: "Marker" });
    expect(optimistic(late, { status: "absent" })).toMatchObject({ status: "Absent", late: false, source: "Marker" });
    expect(optimistic(row({ userId: "b" }), { status: "here", late: true })).toMatchObject({ status: "Here", late: true });
    expect(optimistic(late, { status: null })).toMatchObject({ status: null, source: null });
    expect(optimistic(late, { note: "  Dentist " })).toMatchObject({ status: "Here", reason: "Dentist" });
  });
});

describe("needsAbsentConfirm", () => {
  it("asks first only when the person checked in or had their pass scanned", () => {
    expect(needsAbsentConfirm({ status: "Here", source: "Scan" })).toBe(true);
    expect(needsAbsentConfirm({ status: "Here", source: "SelfCheckIn" })).toBe(true);
    expect(needsAbsentConfirm({ status: "Here", source: "Marker" })).toBe(false);
    expect(needsAbsentConfirm({ status: null, source: null })).toBe(false);
  });
});

describe("roster helpers", () => {
  const rows = [
    row({ userId: "zoe", name: "Zoe P." }),
    row({ userId: "ada", name: "Ada L.", status: "Here", source: "Marker" }),
    row({ userId: "opt", name: "Bea O.", optional: true }),
    row({ userId: "pri", name: "Priya N." }),
    row({ userId: "leo", name: "Leo T.", status: "Excused" }),
  ];
  const p = panel(rows, { pendingRequests: [{ id: "r1", userId: "pri", name: "Priya N.", reason: "Exam" }] });

  it("keeps people with a pending request out of the grid and puts optional people last", () => {
    expect(gridRows(p).map((r) => r.userId)).toEqual(["ada", "leo", "zoe", "opt"]);
  });

  it("marks everyone here only for required people nobody has marked yet", () => {
    expect(bulkTargets(p).map((r) => r.userId)).toEqual(["zoe"]);
  });

  it("counts here over the invited minus excused and optional", () => {
    expect(summaryParts(p)).toEqual({ here: 1, of: 3, excused: 1, late: 0 });
  });
});

describe("newlyCheckedIn", () => {
  it("finds people who arrived by pass scan or check-in since the last payload", () => {
    const before = [row({ userId: "a" }), row({ userId: "b" }), row({ userId: "c", status: "Here", source: "Scan" })];
    const after = [
      row({ userId: "a", status: "Here", source: "Scan" }),
      row({ userId: "b", status: "Here", source: "Marker" }),
      row({ userId: "c", status: "Here", source: "Scan" }),
      row({ userId: "d", status: "Here", source: "Scan" }),
    ];
    expect(newlyCheckedIn(before, after).map((r) => r.userId)).toEqual(["a"]);
  });
});

describe("tileNote", () => {
  it("says how someone is here, or their status, with a dot for Absent and Excused", () => {
    expect(tileNote(row({ userId: "a", status: "Here", source: "Scan" }), false)).toEqual({ text: "Checked in", dot: null });
    expect(tileNote(row({ userId: "a", status: "Here", source: "Scan" }), true)).toEqual({ text: "Checked in just now", dot: null });
    expect(tileNote(row({ userId: "a", status: "Here", source: "Marker", late: true }), false)).toEqual({ text: "Late", dot: null });
    expect(tileNote(row({ userId: "a", status: "Here", source: "Marker" }), false)).toBeNull();
    expect(tileNote(row({ userId: "a", status: "Absent" }), false)).toEqual({ text: "Absent", dot: "Absent" });
    expect(tileNote(row({ userId: "a", status: "Excused" }), false)).toEqual({ text: "Excused", dot: "Excused" });
    expect(tileNote(row({ userId: "a", optional: true }), false)).toEqual({ text: "Optional", dot: null });
  });
});

describe("relativeAgo", () => {
  it("reads just now under a minute, then minutes", () => {
    expect(relativeAgo(0, 59_000)).toBe("just now");
    expect(relativeAgo(0, 125_000)).toBe("2 min ago");
  });
});
