import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { withEvents } from "~/lib/events/emit.server";
import { rekeyOccurrences } from "~/calendar/lib/occurrence-keys.server";
import { selfCheckIn, setAttendanceStatus } from "~/calendar/lib/attendance-write.server";
import { makeMeeting, makeUser } from "~/lib/__tests__/integration-fixtures.calendar";

const START = new Date("2026-09-24T15:00:00Z");
const END = new Date("2026-09-24T16:00:00Z");
const min = (n: number) => new Date(START.getTime() + n * 60_000);
const DAY = 24 * 60 * 60_000;

async function setup(overrides: Parameters<typeof makeMeeting>[1] = {}) {
  const org = await makeUser("Ada", "Organizer");
  const ava = await makeUser("Ava", "Member");
  const meeting = await makeMeeting(org.id, {
    selectedAt: START,
    participantUserIds: [ava.id],
    meetingType: "Other",
    ...overrides,
  });
  const mark = (over: Partial<Parameters<typeof setAttendanceStatus>[0]> = {}) =>
    setAttendanceStatus({
      meetingId: meeting.id,
      occurrenceStart: START,
      userId: ava.id,
      status: "Here",
      actorId: org.id,
      source: "Marker",
      now: min(2),
      ...over,
    });
  const row = () =>
    prisma.meetingAttendance.findUniqueOrThrow({
      where: { scheduledMeetingId_occurrenceStart_userId: { scheduledMeetingId: meeting.id, occurrenceStart: START, userId: ava.id } },
    });
  const history = () => prisma.meetingAttendanceChange.findMany({ where: { userId: ava.id }, orderBy: { at: "asc" } });
  return { org, ava, meeting, mark, row, history };
}

describe("setAttendanceStatus against Postgres", () => {
  it("lets only one of two concurrent writers with the same expected status win", async () => {
    const { mark, history, row } = await setup();
    const results = await Promise.all([
      mark({ status: "Here", expectedStatus: null }),
      mark({ status: "Absent", expectedStatus: null }),
    ]);
    const kinds = results.map((r) => r.kind).sort();
    expect(kinds).toEqual(["conflict", "ok"]);
    const winner = results.find((r) => r.kind === "ok")!;
    const loser = results.find((r) => r.kind === "conflict")!;
    expect(loser.kind === "conflict" && loser.current.status).toBe(winner.kind === "ok" && winner.row.status);
    expect(await history()).toHaveLength(1);
    expect((await row()).status).toBe(winner.kind === "ok" ? winner.row.status : null);
  });

  it("writes one history row per change, in order", async () => {
    const { mark, history, org } = await setup();
    await mark({ status: "Here", now: min(2) });
    await mark({ status: "Absent", note: "Left", now: min(3) });
    await mark({ status: "Excused", reason: "Had a note", now: min(4) });
    const rows = await history();
    expect(rows.map((r) => [r.fromStatus, r.toStatus])).toEqual([
      [null, "Here"],
      ["Here", "Absent"],
      ["Absent", "Excused"],
    ]);
    expect(rows[1]).toMatchObject({ fromNote: null, toNote: "Left", actorUserId: org.id, source: "Marker" });
    expect(rows[2]).toMatchObject({ reason: "Had a note", fromNote: "Left", toNote: "Left" });
  });

  it("makes a repeat self check-in a no-op and never moves the first check-in time", async () => {
    const { meeting, ava, row, history, mark } = await setup({ attendanceMode: "SelfCheckIn" });
    expect(await selfCheckIn(meeting.id, ava.id, min(1))).toEqual({ kind: "ok", changed: true });
    expect(await selfCheckIn(meeting.id, ava.id, min(3))).toEqual({ kind: "ok", changed: false });
    expect(await history()).toHaveLength(1);
    expect((await row()).checkedInAt).toEqual(min(1));

    await mark({ status: "Absent", now: min(20) });
    await mark({ status: "Here", now: min(25) });
    expect((await row()).checkedInAt).toEqual(min(1));
    expect(await history()).toHaveLength(3);
  });

  it("refuses a row whose present flag disagrees with its status", async () => {
    const { mark, row } = await setup();
    await mark();
    const { id } = await row();
    await expect(prisma.meetingAttendance.update({ where: { id }, data: { present: false } })).rejects.toThrow(
      /MeetingAttendance_present_mirrors_status/,
    );
    await expect(prisma.meetingAttendance.update({ where: { id }, data: { status: "Absent" } })).rejects.toThrow(
      /MeetingAttendance_present_mirrors_status/,
    );
  });

  describe("change window", () => {
    it("closes to a non-Core marker 7 days after the end, and stays open to Core, Admin and System", async () => {
      const { mark, org } = await setup();
      expect(await mark({ now: new Date(END.getTime() + 7 * DAY - 60_000) })).toMatchObject({ kind: "ok" });
      expect(await mark({ status: "Absent", now: new Date(END.getTime() + 7 * DAY) })).toEqual({
        kind: "window_closed",
        endsAt: new Date(END.getTime() + 7 * DAY),
      });

      const later = new Date(END.getTime() + 30 * DAY);
      expect(await mark({ status: "Absent", now: later, source: "System", actorId: null })).toMatchObject({ kind: "ok" });

      await prisma.adminMembership.create({ data: { userId: org.id } });
      expect(await mark({ status: "Excused", now: later })).toMatchObject({ kind: "ok", changed: true });
    });
  });

  describe("hours", () => {
    const entries = (userId: string) => prisma.timeEntry.findMany({ where: { userId } });

    it("creates the meeting entry once, for the full sitting when on time", async () => {
      const { mark, ava } = await setup();
      await mark({ now: min(2) });
      await mark({ status: "Absent", now: min(3) });
      await mark({ status: "Here", now: min(4) });
      const rows = await entries(ava.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ source: "Meeting", startTime: START, endTime: END, hours: 1 });
    });

    it("moves the start for Late and restores it when Late is cleared", async () => {
      const { mark, ava } = await setup();
      await mark({ now: min(2) });
      await mark({ status: undefined, late: true, arrivedAt: min(30), now: min(40) });
      expect((await entries(ava.id))[0]).toMatchObject({ startTime: min(30), hours: 0.5 });
      await mark({ status: undefined, late: false, now: min(45) });
      expect((await entries(ava.id))[0]).toMatchObject({ startTime: START, hours: 1 });
    });

    it("starts a late self check-in's hours at the arrival", async () => {
      const { meeting, ava } = await setup({ attendanceMode: "SelfCheckIn" });
      await selfCheckIn(meeting.id, ava.id, min(15));
      expect((await entries(ava.id))[0]).toMatchObject({ startTime: min(15), hours: 0.75 });
    });
  });

  it("allows one pending excuse request per person and occurrence", async () => {
    const { meeting, ava } = await setup();
    const req = { scheduledMeetingId: meeting.id, occurrenceStart: START, userId: ava.id, reason: "Exam" };
    const first = await prisma.meetingExcuseRequest.create({ data: req });
    await expect(prisma.meetingExcuseRequest.create({ data: req })).rejects.toThrow();
    await prisma.meetingExcuseRequest.update({ where: { id: first.id }, data: { state: "Declined" } });
    await expect(prisma.meetingExcuseRequest.create({ data: req })).resolves.toMatchObject({ state: "Pending" });
  });

  it("carries history and excuse requests when a series is rekeyed", async () => {
    const { meeting, ava, mark } = await setup({ recurrenceRule: "FREQ=WEEKLY;COUNT=4" });
    await mark();
    await prisma.meetingExcuseRequest.create({
      data: { scheduledMeetingId: meeting.id, occurrenceStart: START, userId: ava.id, reason: "Exam" },
    });
    await withEvents((tx) => rekeyOccurrences(meeting.id, { kind: "shift", ms: 60 * 60_000 }, tx));
    const moved = min(60);
    expect((await prisma.meetingAttendanceChange.findFirstOrThrow()).occurrenceStart).toEqual(moved);
    expect((await prisma.meetingExcuseRequest.findFirstOrThrow()).occurrenceStart).toEqual(moved);
  });
});

describe("the attendance v2 backfill", () => {
  const dir = resolve(__dirname, "../../../../prisma/migrations");
  const file = readdirSync(dir).find((d) => d.endsWith("_attendance_v2"))!;
  const sql = readFileSync(resolve(dir, file, "migration.sql"), "utf8");
  const backfill = sql
    .slice(sql.indexOf('ALTER TABLE "MeetingAttendance" ADD CONSTRAINT'))
    .split(";")
    .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
    .filter(Boolean);

  it("turns present rows into Here, gives only self-recorded rows a check-in time, and leaves the rest Not marked", async () => {
    const org = await makeUser("Ada", "Organizer");
    const self = await makeUser("Sam", "Self");
    const marked = await makeUser("Mo", "Marked");
    const unchecked = await makeUser("Una", "Unchecked");
    const meeting = await makeMeeting(org.id, { selectedAt: START, attendanceMode: "SelfCheckIn" });
    const roster = await makeMeeting(org.id, { selectedAt: START });

    await prisma.$executeRawUnsafe(
      'ALTER TABLE "MeetingAttendance" DROP CONSTRAINT "MeetingAttendance_present_mirrors_status"',
    );
    try {
      const base = { scheduledMeetingId: meeting.id, occurrenceStart: START };
      await prisma.meetingAttendance.createMany({
        data: [
          { ...base, userId: self.id, present: true, markedByUserId: self.id, markedAt: min(1) },
          { ...base, userId: marked.id, present: true, markedByUserId: org.id, markedAt: min(30) },
          { ...base, userId: unchecked.id, present: false, markedByUserId: org.id, markedAt: min(30), absenceNote: "Sick" },
        ],
      });
      await prisma.scheduledMeeting.update({ where: { id: meeting.id }, data: { selfCheckInSince: null } });
    } finally {
      for (const statement of backfill) await prisma.$executeRawUnsafe(statement);
    }

    const rows = await prisma.meetingAttendance.findMany({ where: { scheduledMeetingId: meeting.id } });
    const by = (id: string) => rows.find((r) => r.userId === id)!;
    expect(by(self.id)).toMatchObject({ status: "Here", checkedInAt: min(1), late: false, source: null });
    expect(by(marked.id)).toMatchObject({ status: "Here", checkedInAt: null, late: false });
    expect(by(unchecked.id)).toMatchObject({ status: null, present: false, absenceNote: "Sick", late: false });

    const meetings = await prisma.scheduledMeeting.findMany({ select: { id: true, createdAt: true, selfCheckInSince: true } });
    expect(meetings.find((m) => m.id === meeting.id)!.selfCheckInSince).toEqual(meeting.createdAt);
    expect(meetings.find((m) => m.id === roster.id)!.selfCheckInSince).toBeNull();

    const constraint = await prisma.$queryRawUnsafe<{ convalidated: boolean }[]>(
      `SELECT convalidated FROM pg_constraint WHERE conname = 'MeetingAttendance_present_mirrors_status'`,
    );
    expect(constraint).toEqual([{ convalidated: true }]);
  });
});
