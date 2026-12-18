import { beforeEach, describe, expect, it, vi } from "vitest";

const { db } = vi.hoisted(() => ({
  db: {
    scheduledMeeting: { findMany: vi.fn(), findFirst: vi.fn() },
    meetingException: { findMany: vi.fn() },
    meetingAttendance: { groupBy: vi.fn() },
    meetingAttendanceChange: { findMany: vi.fn() },
    meetingExcuseRequest: { findMany: vi.fn() },
    projectAssignment: { findMany: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));
const term = vi.hoisted(() => vi.fn());
vi.mock("~/lib/roles", () => ({ currentTerm: term }));

const access = vi.hoisted(() => vi.fn());
vi.mock("~/calendar/lib/tracked-edit.server", () => ({ trackedEditAccess: access }));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/display", () => ({
  fullName: (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`,
}));

import { loadAttendanceCard, loadAttendanceFeed, OLDER_PAGE_SIZE } from "../attendance-feed.server";

const NOW = new Date("2026-10-30T12:00:00.000Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const viewer = { userId: "viewer", core: false };

function attendanceRow(
  occurrenceStart: Date,
  userId = "ada",
  absenceNote: string | null = null,
  extra: Record<string, unknown> = {},
) {
  return {
    occurrenceStart,
    status: "Here" as string | null,
    present: true,
    late: false,
    arrivedAt: null as Date | null,
    checkedInAt: null as Date | null,
    markedAt: null as Date | null,
    markedByUserId: null as string | null,
    source: null as string | null,
    absenceNote,
    userId,
    user: { id: userId, firstName: userId, lastName: "Lovelace", daliEmail: `${userId}@example.edu` },
    ...extra,
  };
}

function meeting(id: string, attendance: ReturnType<typeof attendanceRow>[], extra: object = {}) {
  return {
    id,
    title: `Meeting ${id}`,
    selectedAt: hoursAgo(1000),
    durationMinutes: 60,
    meetingType: "Standup",
    meetingTypeLabel: null,
    isCoreMeeting: false,
    organizerId: "organizer",
    project: null,
    organizer: { firstName: "Grace", lastName: "Hopper", daliEmail: "grace@example.edu" },
    attendanceMode: "Roster",
    optionalUserIds: [] as string[],
    exceptions: [],
    attendance,
    ...extra,
  };
}

function setup(detail: ReturnType<typeof meeting>[], olderKeys: object[], currentMeetingIds: string[] = []) {
  db.scheduledMeeting.findMany.mockImplementation(async (args: { select: { title?: boolean } }) =>
    args.select.title ? detail : detail.map((m) => ({ id: m.id })),
  );
  db.meetingAttendance.groupBy.mockImplementation(async (args: { by: string[] }) =>
    args.by.length === 2 ? olderKeys : currentMeetingIds.map((scheduledMeetingId) => ({ scheduledMeetingId })),
  );
}

const olderCall = () =>
  db.meetingAttendance.groupBy.mock.calls.map((c) => c[0]).find((a) => a.by.length === 2);
const currentCall = () =>
  db.meetingAttendance.groupBy.mock.calls.map((c) => c[0]).find((a) => a.by.length === 1);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.clearAllMocks();
  db.meetingException.findMany.mockResolvedValue([]);
  db.meetingExcuseRequest.findMany.mockResolvedValue([]);
  db.projectAssignment.findMany.mockResolvedValue([]);
  db.meetingAttendanceChange.findMany.mockResolvedValue([]);
  db.user.findMany.mockResolvedValue([]);
  term.mockResolvedValue({ id: "fall" });
});

describe("loadAttendanceFeed", () => {
  it("returns nothing when the viewer has no meetings", async () => {
    setup([], []);
    await expect(loadAttendanceFeed(viewer, {})).resolves.toEqual({ items: [], nextCursor: null });
    expect(db.meetingAttendance.groupBy).not.toHaveBeenCalled();
  });

  it("scopes visibility to meetings the viewer organizes or is invited to", async () => {
    setup([], []);
    await loadAttendanceFeed(viewer, {});
    const where = db.scheduledMeeting.findMany.mock.calls[0][0].where;
    expect(where.status).toEqual({ not: "Cancelled" });
    expect(where.AND[0]).toEqual({
      OR: [{ organizerId: "viewer" }, { participantUserIds: { has: "viewer" } }],
    });
  });

  it("keeps recent and unscheduled occurrences in the current set", async () => {
    setup([meeting("m1", [attendanceRow(hoursAgo(1))])], [], ["m1"]);
    await loadAttendanceFeed(viewer, {});
    expect(currentCall().where.OR).toEqual(
      expect.arrayContaining([
        { occurrenceStart: { gte: hoursAgo(24) } },
        { meeting: { selectedAt: null } },
      ]),
    );
  });

  it("moves a rescheduled occurrence out of history and into the current set", async () => {
    const original = hoursAgo(500);
    setup([meeting("m1", [attendanceRow(original)])], [], ["m1"]);
    db.meetingException.findMany.mockResolvedValue([{ scheduledMeetingId: "m1", originalStart: original }]);
    await loadAttendanceFeed(viewer, {});
    const key = { scheduledMeetingId: "m1", occurrenceStart: original };
    expect(currentCall().where.OR).toContainEqual(key);
    expect(JSON.stringify(olderCall().where)).toContain('"NOT"');
    expect(olderCall().where.AND[0].NOT).toEqual({ OR: [key] });
  });

  it("marks only ended occurrences as past, and leaves unscheduled ones upcoming", async () => {
    setup(
      [
        meeting("ended", [attendanceRow(hoursAgo(2))]),
        meeting("unscheduled", [attendanceRow(hoursAgo(1))], { selectedAt: null }),
      ],
      [],
      ["ended", "unscheduled"],
    );
    const { items } = await loadAttendanceFeed(viewer, {});
    const byId = Object.fromEntries(items.map((c) => [c.meetingId, c]));
    expect(byId.ended.isPast).toBe(true);
    expect(byId.unscheduled).toMatchObject({ isPast: false, startsAt: null });
  });

  it("drops a cancelled occurrence", async () => {
    const start = hoursAgo(2);
    setup(
      [meeting("m1", [attendanceRow(start)], { exceptions: [{ originalStart: start, overrideStart: null, cancelled: true }] })],
      [],
      ["m1"],
    );
    await expect(loadAttendanceFeed(viewer, {})).resolves.toMatchObject({ items: [] });
  });

  it.each([
    ["a repeating meeting", "FREQ=WEEKLY", true],
    ["a one-off", null, false],
  ])("marks %s so the card knows whether to cancel one date", async (_label, recurrenceRule, recurring) => {
    setup([meeting("m1", [attendanceRow(hoursAgo(2))], { recurrenceRule })], [], ["m1"]);
    const { items } = await loadAttendanceFeed(viewer, {});
    expect(items[0]!.recurring).toBe(recurring);
  });

  it("flags a tracked meeting and whether the organizer can cancel it in Google", async () => {
    const tracked = { googleEventOrigin: "Tracked", externalEventId: "evt1" };
    setup([meeting("m1", [attendanceRow(hoursAgo(2))], tracked)], [], ["m1"]);
    access.mockResolvedValue({ editable: true });
    const yes = await loadAttendanceFeed({ userId: "organizer", core: false }, {});
    expect(yes.items[0]).toMatchObject({ tracked: true, savesToGoogle: true });

    access.mockResolvedValue({ editable: false, message: "no" });
    const no = await loadAttendanceFeed({ userId: "organizer", core: false }, {});
    expect(no.items[0]).toMatchObject({ tracked: true, savesToGoogle: false });
  });

  it("never asks Google about a meeting DALI OS created or one the viewer cannot edit", async () => {
    access.mockClear();
    setup([meeting("m1", [attendanceRow(hoursAgo(2))], { googleEventOrigin: "Created", externalEventId: "evt1" })], [], ["m1"]);
    const created = await loadAttendanceFeed({ userId: "organizer", core: false }, {});
    expect(created.items[0]).toMatchObject({ tracked: false, savesToGoogle: false });
    setup([meeting("m1", [attendanceRow(hoursAgo(2))], { googleEventOrigin: "Tracked", externalEventId: "evt1" })], [], ["m1"]);
    await loadAttendanceFeed(viewer, {});
    expect(access).not.toHaveBeenCalled();
  });

  it("shows each person’s reason to everyone invited, not only to markers", async () => {
    setup([meeting("m1", [attendanceRow(hoursAgo(2), "ada", "Midterm exam", { status: "Excused", present: false })])], [], ["m1"]);
    const { items } = await loadAttendanceFeed(viewer, {});
    expect(items[0].canManage).toBe(false);
    expect(items[0].attendees[0].reason).toBe("Midterm exam");
  });

  it("lets a member of the event's project mark it", async () => {
    db.projectAssignment.findMany.mockResolvedValue([{ projectId: "p1" }]);
    setup(
      [meeting("m1", [attendanceRow(hoursAgo(2), "ada", "excused")], { project: { id: "p1", name: "Alpha" } })],
      [],
      ["m1"],
    );
    const { items } = await loadAttendanceFeed(viewer, {});
    expect(items[0]).toMatchObject({ canManage: true, canEdit: false, scope: "Alpha" });
  });

  describe("older pages", () => {
    const keys = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        scheduledMeetingId: `m${i}`,
        occurrenceStart: hoursAgo(100 + i),
      }));

    it("overfetches one key and returns a cursor at the last kept key", async () => {
      const raw = keys(OLDER_PAGE_SIZE + 1);
      setup([meeting("m0", [attendanceRow(raw[0].occurrenceStart)])], raw);
      const { nextCursor } = await loadAttendanceFeed(viewer, { cursor: "" });
      expect(olderCall().take).toBe(OLDER_PAGE_SIZE + 1);
      const last = raw[OLDER_PAGE_SIZE - 1];
      expect(nextCursor).toBe(`${last.occurrenceStart.toISOString()}|${last.scheduledMeetingId}`);
    });

    it("continues strictly after the cursor", async () => {
      setup([meeting("m0", [])], []);
      const at = hoursAgo(100);
      await loadAttendanceFeed(viewer, { cursor: `${at.toISOString()}|m5` });
      expect(olderCall().where.AND[1]).toEqual({
        OR: [{ occurrenceStart: { lt: at } }, { occurrenceStart: at, scheduledMeetingId: { lt: "m5" } }],
      });
    });

    it("reads a malformed cursor as the first older page", async () => {
      setup([meeting("m0", [])], []);
      await loadAttendanceFeed(viewer, { cursor: "garbage" });
      expect(olderCall().where.AND[1]).toEqual({});
    });

    it("keeps paging when every occurrence on a page was cancelled", async () => {
      const raw = keys(OLDER_PAGE_SIZE + 1);
      const start = raw[0].occurrenceStart;
      setup(
        [meeting("m0", [attendanceRow(start)], { exceptions: [{ originalStart: start, overrideStart: null, cancelled: true }] })],
        raw,
      );
      const { items, nextCursor } = await loadAttendanceFeed(viewer, { cursor: "" });
      expect(items).toEqual([]);
      expect(nextCursor).not.toBeNull();
    });

    it("returns only history when given a cursor, without reloading the current set", async () => {
      setup([meeting("m0", [])], []);
      await loadAttendanceFeed(viewer, { cursor: "" });
      expect(currentCall()).toBeUndefined();
    });
  });

  describe("search", () => {
    it("searches the title and attendee names on the server", async () => {
      setup([], []);
      await loadAttendanceFeed(viewer, { q: "  ada " });
      const search = db.scheduledMeeting.findMany.mock.calls[0][0].where.AND[2].OR;
      const contains = { contains: "ada", mode: "insensitive" };
      expect(search).toContainEqual({ title: contains });
      expect(JSON.stringify(search)).toContain('"attendance"');
    });

    it("adds no search clause for a blank query", async () => {
      setup([], []);
      await loadAttendanceFeed(viewer, { q: "   " });
      expect(db.scheduledMeeting.findMany.mock.calls[0][0].where.AND).toHaveLength(2);
    });
  });

  describe("times", () => {
    const checkedIn = hoursAgo(2.9);
    const rows = () => [
      attendanceRow(hoursAgo(3), "viewer", null, { source: "SelfCheckIn", checkedInAt: hoursAgo(2.95), markedAt: hoursAgo(2.95) }),
      attendanceRow(hoursAgo(3), "maya", null, { source: "SelfCheckIn", checkedInAt: checkedIn, markedAt: checkedIn }),
    ];
    const byId = (items: Awaited<ReturnType<typeof loadAttendanceFeed>>["items"]) =>
      Object.fromEntries(items[0]!.attendees.map((a) => [a.userId, a]));

    it("shows an attendee only their own check-in time", async () => {
      setup([meeting("m1", rows())], [], ["m1"]);
      const { items } = await loadAttendanceFeed(viewer, {});
      expect(items[0].canSeeTimes).toBe(false);
      expect(byId(items).viewer.checkedInAt).toBe(hoursAgo(2.95).toISOString());
      expect(byId(items).maya).toMatchObject({ checkedInAt: null, markedAt: null, status: "Here" });
    });

    it.each([
      ["the organizer", { userId: "organizer", core: false }, []],
      ["Core", { userId: "viewer", core: true }, []],
      ["a P3 mentor on the project this term", viewer, [{ projectId: "p1", level: "P3", termId: "fall" }]],
    ])("shows other people’s times to %s", async (_label, who, assignments) => {
      db.projectAssignment.findMany.mockResolvedValue(assignments);
      setup([meeting("m1", rows(), { project: { id: "p1", name: "Evergreen" } })], [], ["m1"]);
      const { items } = await loadAttendanceFeed(who, {});
      expect(items[0].canSeeTimes).toBe(true);
      expect(byId(items).maya.checkedInAt).toBe(checkedIn.toISOString());
    });

    it.each([
      ["a P3 mentor from another term", [{ projectId: "p1", level: "P3", termId: "spring" }]],
      ["a plain project member", [{ projectId: "p1", level: "P1", termId: "fall" }]],
    ])("hides other people’s times from %s", async (_label, assignments) => {
      db.projectAssignment.findMany.mockResolvedValue(assignments);
      setup([meeting("m1", rows(), { project: { id: "p1", name: "Evergreen" } })], [], ["m1"]);
      const { items } = await loadAttendanceFeed(viewer, {});
      expect(items[0]).toMatchObject({ canManage: true, canSeeTimes: false });
      expect(byId(items).maya.checkedInAt).toBeNull();
    });

    it("hides a late arrival time but keeps the Late flag", async () => {
      setup(
        [meeting("m1", [attendanceRow(hoursAgo(3), "maya", null, { late: true, arrivedAt: hoursAgo(2.7) })])],
        [],
        ["m1"],
      );
      const { items } = await loadAttendanceFeed(viewer, {});
      expect(items[0].attendees[0]).toMatchObject({ late: true, arrivedAt: null });
    });
  });

  describe("summary", () => {
    it("counts here over invited minus excused and optional people who stayed away", async () => {
      const at = hoursAgo(3);
      setup(
        [
          meeting(
            "m1",
            [
              attendanceRow(at, "a"),
              attendanceRow(at, "b", null, { late: true }),
              attendanceRow(at, "c", null, { status: "Absent", present: false }),
              attendanceRow(at, "d", "Midterm", { status: "Excused", present: false }),
              attendanceRow(at, "e", null, { status: null, present: false }),
              attendanceRow(at, "f"),
              attendanceRow(at, "g", null, { status: null, present: false }),
            ],
            { optionalUserIds: ["f", "g"] },
          ),
        ],
        [],
        ["m1"],
      );
      const { items } = await loadAttendanceFeed(viewer, {});
      expect(items[0].summary).toMatchObject({ here: 3, late: 1, absent: 1, excused: 1, notMarked: 1, optionalNotCounted: 1, denominator: 5 });
      expect(items[0].optionalCount).toBe(2);
      expect(items[0].attendees.find((a) => a.userId === "f")).toMatchObject({ optional: true, status: "Here" });
    });
  });

  describe("attendance not taken", () => {
    const unmarked = (h: number) => [attendanceRow(hoursAgo(h), "ada", null, { status: null, present: false })];

    it("flags a self check-in off meeting with people unmarked 48 h after the end", async () => {
      setup([meeting("m1", unmarked(50))], [], ["m1"]);
      const { items } = await loadAttendanceFeed(viewer, {});
      expect(items[0].attendanceNotTaken).toBe(true);
    });

    it.each([
      ["inside 48 h of the end", unmarked(48.5), {}],
      ["with self check-in on", unmarked(60), { attendanceMode: "SelfCheckIn" }],
      ["once everyone is marked", [attendanceRow(hoursAgo(60), "ada", null, { status: "Absent", present: false })], {}],
      ["when the only unmarked person is optional", unmarked(60), { optionalUserIds: ["ada"] }],
    ])("doesn’t flag a meeting %s", async (_label, rows, extra) => {
      setup([meeting("m1", rows, extra)], [], ["m1"]);
      const { items } = await loadAttendanceFeed(viewer, {});
      expect(items[0].attendanceNotTaken).toBe(false);
    });
  });

  describe("change window", () => {
    it("lets the organizer change a past sitting until 7 days after its end", async () => {
      setup([meeting("m1", [attendanceRow(hoursAgo(24 * 6))])], [], ["m1"]);
      const { items } = await loadAttendanceFeed({ userId: "organizer", core: false }, {});
      expect(items[0]).toMatchObject({ canChange: true, changesClosed: false });
      expect(items[0].changesClosedAt).toBe(new Date(hoursAgo(24 * 6).getTime() + 3_600_000 + 7 * 86_400_000).toISOString());
    });

    it("closes changes after 7 days for the organizer but not for Core", async () => {
      setup([meeting("m1", [attendanceRow(hoursAgo(24 * 8))])], [], ["m1"]);
      const organizer = await loadAttendanceFeed({ userId: "organizer", core: false }, {});
      expect(organizer.items[0]).toMatchObject({ canChange: false, changesClosed: true, canManage: true });
      const core = await loadAttendanceFeed({ userId: "viewer", core: true }, {});
      expect(core.items[0]).toMatchObject({ canChange: true, changesClosed: true });
    });

    it("never offers changes to an invitee who can’t mark, or before the sitting ends", async () => {
      setup([meeting("m1", [attendanceRow(hoursAgo(2))])], [], ["m1"]);
      expect((await loadAttendanceFeed(viewer, {})).items[0].canChange).toBe(false);
      setup([meeting("m1", [attendanceRow(hoursAgo(0.5))])], [], ["m1"]);
      expect((await loadAttendanceFeed({ userId: "organizer", core: false }, {})).items[0].canChange).toBe(false);
    });

    it("uses a rescheduled sitting’s own end and duration", async () => {
      const original = hoursAgo(24 * 10);
      setup(
        [
          meeting("m1", [attendanceRow(original)], {
            exceptions: [{ originalStart: original, overrideStart: hoursAgo(3), overrideDurationMin: 30, cancelled: false }],
          }),
        ],
        [],
        ["m1"],
      );
      const { items } = await loadAttendanceFeed({ userId: "organizer", core: false }, {});
      expect(items[0]).toMatchObject({ endsAt: hoursAgo(2.5).toISOString(), canChange: true });
    });
  });

  describe("how it was recorded", () => {
    const at = hoursAgo(30);
    const closedAt = hoursAgo(28);
    const fixedAt = hoursAgo(10);
    const history = [
      { scheduledMeetingId: "m1", occurrenceStart: at, userId: "maya", fromStatus: null, toStatus: "Absent", fromLate: false, toLate: false, reason: null, actorUserId: null, source: "System", at: closedAt },
      { scheduledMeetingId: "m1", occurrenceStart: at, userId: "maya", fromStatus: "Absent", toStatus: "Here", fromLate: false, toLate: false, reason: "Forgot to scan", actorUserId: "riley", source: "Marker", at: fixedAt },
    ];
    const row = () =>
      attendanceRow(at, "maya", null, { source: "Marker", markedByUserId: "riley", markedAt: fixedAt });

    beforeEach(() => {
      db.meetingAttendanceChange.findMany.mockResolvedValue(history);
      db.user.findMany.mockResolvedValue([{ id: "riley", firstName: "Riley", lastName: "Park", daliEmail: "r@x.edu" }]);
    });

    it("gives the last change and what it was before, with names and times, to time viewers", async () => {
      setup([meeting("m1", [row()])], [], ["m1"]);
      const { items } = await loadAttendanceFeed({ userId: "organizer", core: false }, {});
      expect(items[0].attendees[0]).toMatchObject({
        markedByName: "Riley Park",
        markedAfterMeeting: true,
        lastChange: { fromStatus: "Absent", toStatus: "Here", actorName: "Riley Park", reason: "Forgot to scan", at: fixedAt.toISOString() },
        before: { toStatus: "Absent", source: "System", at: closedAt.toISOString() },
      });
    });

    it("keeps the same story for other invitees, without the times", async () => {
      setup([meeting("m1", [row()])], [], ["m1"]);
      const { items } = await loadAttendanceFeed(viewer, {});
      expect(items[0].attendees[0]).toMatchObject({
        markedAfterMeeting: true,
        markedAt: null,
        lastChange: { fromStatus: "Absent", actorName: "Riley Park", reason: "Forgot to scan", at: null },
        before: { source: "System", at: null },
      });
    });

    it("counts a pass scanned after the end as marked after the meeting, for everyone", async () => {
      setup([meeting("m1", [attendanceRow(at, "maya", null, { source: "Scan", markedAt: fixedAt })])], [], ["m1"]);
      const { items } = await loadAttendanceFeed(viewer, {});
      expect(items[0].attendees[0]).toMatchObject({ markedAfterMeeting: true, markedAt: null });
    });

    it("has no last change for a first mark", async () => {
      db.meetingAttendanceChange.findMany.mockResolvedValue([history[0]]);
      setup([meeting("m1", [attendanceRow(at, "maya", null, { status: "Absent", present: false, source: "System" })])], [], ["m1"]);
      const { items } = await loadAttendanceFeed(viewer, {});
      expect(items[0].attendees[0]).toMatchObject({ lastChange: null, before: null, markedAfterMeeting: false });
    });
  });

  it("says when check-in opens only while it hasn’t yet", async () => {
    const soon = new Date(NOW.getTime() + 3_600_000);
    setup([meeting("m1", [attendanceRow(soon)], { attendanceMode: "SelfCheckIn" })], [], ["m1"]);
    expect((await loadAttendanceFeed(viewer, {})).items[0]).toMatchObject({
      selfCheckIn: true,
      started: false,
      checkInOpensAt: new Date(soon.getTime() - 15 * 60_000).toISOString(),
    });
    setup([meeting("m1", [attendanceRow(hoursAgo(0.1))], { attendanceMode: "SelfCheckIn" })], [], ["m1"]);
    expect((await loadAttendanceFeed(viewer, {})).items[0]).toMatchObject({ started: true, checkInOpensAt: null });
  });

  describe("loadAttendanceCard", () => {
    it("returns nothing for a meeting the viewer isn’t invited to", async () => {
      db.scheduledMeeting.findFirst.mockResolvedValue(null);
      await expect(loadAttendanceCard(viewer, "m1", hoursAgo(2))).resolves.toBeNull();
      expect(db.scheduledMeeting.findFirst.mock.calls[0][0].where).toMatchObject({
        id: "m1",
        AND: [{ OR: [{ organizerId: "viewer" }, { participantUserIds: { has: "viewer" } }] }, { attendance: { some: {} } }],
      });
    });

    it("carries the sitting's pending Can't make it requests, and only that sitting's", async () => {
      const at = hoursAgo(2);
      db.scheduledMeeting.findFirst.mockResolvedValue({ id: "m1" });
      setup([meeting("m1", [attendanceRow(at, "ada"), attendanceRow(at, "bo")])], []);
      db.meetingExcuseRequest.findMany.mockResolvedValue([
        { id: "r1", userId: "bo", reason: "Exam", scheduledMeetingId: "m1", occurrenceStart: at },
        { id: "r2", userId: "ada", reason: "Other week", scheduledMeetingId: "m1", occurrenceStart: hoursAgo(200) },
      ]);
      db.user.findMany.mockResolvedValue([]);
      const card = await loadAttendanceCard(viewer, "m1", at);
      expect(card?.pendingRequests).toEqual([{ id: "r1", userId: "bo", name: "bo Lovelace", reason: "Exam" }]);
      expect(db.meetingExcuseRequest.findMany.mock.calls[0][0].where).toEqual({
        state: "Pending",
        OR: [{ scheduledMeetingId: "m1", occurrenceStart: at }],
      });
    });

    it("returns the one sitting asked for", async () => {
      const at = hoursAgo(2);
      db.scheduledMeeting.findFirst.mockResolvedValue({ id: "m1" });
      setup([meeting("m1", [attendanceRow(at)])], []);
      const card = await loadAttendanceCard(viewer, "m1", at);
      expect(card).toMatchObject({ meetingId: "m1", occurrenceStart: at.toISOString() });
      expect(db.scheduledMeeting.findMany.mock.calls.at(-1)![0].select.attendance.where).toEqual({
        scheduledMeetingId: "m1",
        occurrenceStart: at,
      });
    });
  });
});
