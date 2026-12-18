import { describe, it, expect, beforeEach, vi } from "vitest";
import { emit } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { createTimeEntry, updateTimeEntryById } from "~/calendar/lib/time-entry-writes.server";
import { selfCheckIn, setAttendanceStatus, type AttendanceRow } from "~/calendar/lib/attendance-write.server";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/calendar/lib/time-entry-writes.server", () => ({
  createTimeEntry: vi.fn().mockResolvedValue({}),
  updateTimeEntryById: vi.fn().mockResolvedValue({}),
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

type Mocked = Record<string, Record<string, ReturnType<typeof vi.fn>>> & {
  $queryRaw: ReturnType<typeof vi.fn>;
  $transaction: ReturnType<typeof vi.fn>;
};
const p = prisma as unknown as Mocked;

const START = new Date("2026-09-24T15:00:00Z");
const END = new Date("2026-09-24T16:00:00Z");
const min = (n: number) => new Date(START.getTime() + n * 60_000);
const DAY = 24 * 60 * 60_000;

const MEETING = {
  id: "m1",
  status: "Scheduled",
  projectId: "proj-1",
  organizerId: "org-1",
  participantUserIds: ["u2"],
  durationMinutes: 60,
  selectedAt: START,
  createdAt: new Date("2026-09-01T12:00:00Z"),
  recurrenceRule: null,
  externalEventId: null,
};

const blank = (over: Partial<AttendanceRow> = {}): AttendanceRow => ({
  id: "att1",
  scheduledMeetingId: "m1",
  occurrenceStart: START,
  userId: "u2",
  status: null,
  present: false,
  late: false,
  arrivedAt: null,
  checkedInAt: null,
  markedAt: null,
  markedByUserId: null,
  absenceNote: null,
  source: null,
  ...over,
});

let current: AttendanceRow;

function mark(over: Partial<Parameters<typeof setAttendanceStatus>[0]> = {}) {
  return setAttendanceStatus({
    meetingId: "m1",
    occurrenceStart: START,
    userId: "u2",
    status: "Here",
    actorId: "org-1",
    source: "Marker",
    now: min(2),
    ...over,
  });
}

const updateData = () => p.meetingAttendance.update.mock.calls[0]![0].data;
const historyData = () => p.meetingAttendanceChange.create.mock.calls[0]![0].data;

beforeEach(() => {
  vi.clearAllMocks();
  p.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
  p.scheduledMeeting.findUnique.mockResolvedValue(MEETING);
  current = blank();
  p.meetingAttendance.findUnique.mockImplementation(async () => current);
  p.meetingAttendance.findFirst.mockResolvedValue(null);
  p.meetingAttendance.update.mockImplementation(async ({ data }: { data: Partial<AttendanceRow> }) => ({ ...current, ...data }));
  p.meetingException.findFirst.mockResolvedValue(null);
  p.meetingException.findMany.mockResolvedValue([]);
  vi.mocked(prisma.timeEntry.findUnique).mockResolvedValue(null);
  vi.mocked(isCore).mockResolvedValue(false);
});

describe("setAttendanceStatus", () => {
  it("ensures the row and locks it before reading", async () => {
    await mark();
    const key = { scheduledMeetingId: "m1", occurrenceStart: START, userId: "u2" };
    expect(p.meetingAttendance.createMany).toHaveBeenCalledWith({ data: [key], skipDuplicates: true });
    const sql = (p.$queryRaw.mock.calls[0]![0] as string[]).join("?");
    expect(sql).toContain("FOR UPDATE");
    expect(p.$queryRaw.mock.invocationCallOrder[0]!).toBeLessThan(p.meetingAttendance.findUnique.mock.invocationCallOrder[0]!);
  });

  it("writes status, the present mirror, who and when, and the first check-in time", async () => {
    const res = await mark();
    expect(res).toMatchObject({ kind: "ok", changed: true });
    expect(updateData()).toEqual({
      status: "Here",
      present: true,
      late: false,
      arrivedAt: null,
      absenceNote: null,
      markedAt: min(2),
      markedByUserId: "org-1",
      source: "Marker",
      checkedInAt: min(2),
    });
  });

  it("never overwrites the first check-in time", async () => {
    current = blank({ status: "Absent", checkedInAt: min(-5) });
    await mark();
    expect(updateData()).not.toHaveProperty("checkedInAt");
  });

  it("appends a history row with from and to", async () => {
    current = blank({ status: "Absent", absenceNote: "Sick" });
    await mark({ status: "Excused", note: "Doctor", reason: "Sent a note" });
    expect(historyData()).toEqual({
      scheduledMeetingId: "m1",
      occurrenceStart: START,
      userId: "u2",
      fromStatus: "Absent",
      toStatus: "Excused",
      fromLate: false,
      toLate: false,
      arrivedAt: null,
      fromNote: "Sick",
      toNote: "Doctor",
      reason: "Sent a note",
      actorUserId: "org-1",
      source: "Marker",
      at: min(2),
    });
  });

  it("returns a conflict with the current row when the expected status is stale", async () => {
    current = blank({ status: "Here", present: true, markedByUserId: "ada" });
    const res = await mark({ status: "Absent", expectedStatus: null });
    expect(res).toEqual({ kind: "conflict", current });
    expect(p.meetingAttendance.update).not.toHaveBeenCalled();
    expect(p.meetingAttendanceChange.create).not.toHaveBeenCalled();
  });

  it("writes when the expected status matches", async () => {
    current = blank({ status: "Here", present: true });
    const res = await mark({ status: "Absent", expectedStatus: "Here" });
    expect(res).toMatchObject({ kind: "ok", changed: true });
  });

  it("makes a repeat self check-in or scan a no-op, with no history", async () => {
    current = blank({ status: "Here", present: true });
    for (const source of ["SelfCheckIn", "Scan"] as const) {
      expect(await mark({ source, actorId: "u2" })).toMatchObject({ kind: "ok", changed: false });
    }
    expect(p.meetingAttendance.update).not.toHaveBeenCalled();
    expect(p.meetingAttendanceChange.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("writes nothing when a marker repeats the same status", async () => {
    current = blank({ status: "Absent" });
    expect(await mark({ status: "Absent" })).toMatchObject({ kind: "ok", changed: false });
    expect(p.meetingAttendanceChange.create).not.toHaveBeenCalled();
  });

  it("lets a self check-in turn an Excused row into Here", async () => {
    current = blank({ status: "Excused" });
    expect(await mark({ source: "SelfCheckIn", actorId: "u2" })).toMatchObject({ kind: "ok", changed: true });
    expect(updateData()).toMatchObject({ status: "Here", present: true, source: "SelfCheckIn" });
  });

  it("does not bump markedAt for a note-only edit", async () => {
    current = blank({ status: "Absent", markedAt: min(1) });
    await mark({ status: undefined, note: "  Flu  " });
    expect(updateData()).toEqual({ status: "Absent", present: false, late: false, arrivedAt: null, absenceNote: "Flu" });
    expect(historyData()).toMatchObject({ fromStatus: "Absent", toStatus: "Absent", fromNote: null, toNote: "Flu" });
    expect(emit).not.toHaveBeenCalled();
  });

  it("clears a note given as empty", async () => {
    current = blank({ status: "Absent", absenceNote: "Flu" });
    await mark({ status: undefined, note: "   " });
    expect(updateData()).toMatchObject({ absenceNote: null });
  });

  describe("emit", () => {
    it("emits the mark once with the status, as the marker", async () => {
      await mark();
      expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
        type: "meeting.attendance_marked",
        entityId: "att1",
        actor: { kind: "member", userId: "org-1" },
        data: { meetingId: "m1", occurrenceStart: START.toISOString(), userId: "u2", present: true, status: "Here" },
      });
    });

    it("emits as the system for a System write", async () => {
      await mark({ status: "Absent", source: "System", actorId: null, now: new Date(END.getTime() + 20 * 60_000) });
      expect(emit).toHaveBeenCalledWith(prisma, expect.objectContaining({ actor: { kind: "system" } }));
    });

    it("emits nothing and writes no hours when the write throws", async () => {
      p.meetingAttendance.update.mockRejectedValueOnce(new Error("db down"));
      await expect(mark()).rejects.toThrow("db down");
      expect(emit).not.toHaveBeenCalled();
      expect(createTimeEntry).not.toHaveBeenCalled();
    });
  });

  describe("who can be marked", () => {
    it("refuses someone who isn't on the roster", async () => {
      expect(await mark({ userId: "stranger" })).toEqual({ kind: "invalid", error: "User was not invited to this meeting" });
      expect(p.meetingAttendance.createMany).not.toHaveBeenCalled();
    });

    it("adds a walk-in when asked", async () => {
      current = blank({ userId: "stranger" });
      expect(await mark({ userId: "stranger", addIfMissing: true, source: "Scan" })).toMatchObject({ kind: "ok" });
    });

    it("404s an unknown meeting", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(null);
      expect(await mark()).toEqual({ kind: "not_found" });
    });

    it("refuses a cancelled meeting or occurrence only when asked", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue({ ...MEETING, status: "Cancelled" });
      expect(await mark({ refuseCancelled: true })).toEqual({ kind: "invalid", error: "This meeting is cancelled" });
      p.scheduledMeeting.findUnique.mockResolvedValue(MEETING);
      p.meetingException.findFirst.mockResolvedValue({ id: "ex1" });
      expect(await mark({ refuseCancelled: true })).toEqual({ kind: "invalid", error: "This meeting is cancelled" });
      expect(await mark()).toMatchObject({ kind: "ok" });
    });
  });

  describe("change window", () => {
    const at = (ms: number) => new Date(END.getTime() + ms);

    it("lets a marker change until 7 days after the end, then refuses with the deadline", async () => {
      expect(await mark({ now: at(7 * DAY - 60 * 60_000) })).toMatchObject({ kind: "ok" });
      expect(await mark({ now: at(7 * DAY) })).toEqual({ kind: "window_closed", endsAt: at(7 * DAY) });
      expect(isCore).toHaveBeenCalledWith("org-1");
    });

    it("lets Core and Admin change after the window", async () => {
      expect(await mark({ now: at(30 * DAY), actorIsCoreOrAdmin: true })).toMatchObject({ kind: "ok" });
      vi.mocked(isCore).mockResolvedValue(true);
      expect(await mark({ now: at(30 * DAY) })).toMatchObject({ kind: "ok" });
    });

    it("never blocks System or pass writes", async () => {
      expect(await mark({ now: at(30 * DAY), source: "System", status: "Absent", actorId: null })).toMatchObject({ kind: "ok" });
      expect(await mark({ now: at(30 * DAY), source: "Scan" })).toMatchObject({ kind: "ok" });
    });

    it("uses a rescheduled sitting's own end", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue({ ...MEETING, recurrenceRule: "FREQ=WEEKLY" });
      p.meetingException.findMany.mockResolvedValue([
        { originalStart: START, overrideStart: new Date(START.getTime() + 2 * DAY), overrideDurationMin: 60, cancelled: false },
      ]);
      const movedEnd = new Date(END.getTime() + 2 * DAY);
      expect(await mark({ now: new Date(movedEnd.getTime() + 7 * DAY - 60_000) })).toMatchObject({ kind: "ok" });
      expect(await mark({ now: new Date(movedEnd.getTime() + 7 * DAY) })).toMatchObject({ kind: "window_closed" });
    });
  });

  describe("late", () => {
    it("is automatic for a self check-in after the 10 minute cutoff", async () => {
      await mark({ source: "SelfCheckIn", actorId: "u2", now: min(11) });
      expect(updateData()).toMatchObject({ late: true, arrivedAt: min(11) });
    });

    it("is not late at exactly 10 minutes", async () => {
      await mark({ source: "Scan", now: min(10) });
      expect(updateData()).toMatchObject({ late: false, arrivedAt: min(10) });
    });

    it("defaults a marker's first Here after the cutoff to late, and lets them say on time", async () => {
      await mark({ now: min(12) });
      expect(updateData()).toMatchObject({ late: true, arrivedAt: min(12) });
      vi.clearAllMocks();
      p.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
      await mark({ now: min(12), late: false });
      expect(updateData()).toMatchObject({ late: false, arrivedAt: null });
    });

    it("keeps bulk Mark everyone here on time", async () => {
      await mark({ now: min(12), bulk: true });
      expect(updateData()).toMatchObject({ late: false });
    });

    it("allows Here, late before the cutoff", async () => {
      await mark({ now: min(4), late: true });
      expect(updateData()).toMatchObject({ late: true, arrivedAt: min(4) });
    });

    it("has no default after the end and clamps a late arrival into the sitting", async () => {
      await mark({ now: new Date(END.getTime() + 60 * 60_000) });
      expect(updateData()).toMatchObject({ late: false, arrivedAt: null });
      vi.clearAllMocks();
      p.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
      await mark({ now: new Date(END.getTime() + 60 * 60_000), late: true, arrivedAt: new Date(END.getTime() + 5 * 60_000) });
      expect(updateData()).toMatchObject({ late: true, arrivedAt: new Date(END.getTime() - 60_000) });
    });

    it("never makes a System write late", async () => {
      await mark({ status: "Absent", source: "System", actorId: null, now: min(50) });
      expect(updateData()).toMatchObject({ late: false });
    });

    it("writes a history row for a late-only change", async () => {
      current = blank({ status: "Here", present: true });
      await mark({ status: undefined, late: true, arrivedAt: min(20) });
      expect(historyData()).toMatchObject({ fromStatus: "Here", toStatus: "Here", fromLate: false, toLate: true, arrivedAt: min(20) });
      expect(updateData()).not.toHaveProperty("markedAt");
    });
  });

  describe("hours", () => {
    const key = { scheduledMeetingId: "m1", occurrenceStart: START, userId: "u2" };

    it("logs the full sitting for someone on time, as the marker", async () => {
      await mark({ now: new Date(END.getTime() + 60 * 60_000) });
      expect(createTimeEntry).toHaveBeenCalledWith(
        expect.objectContaining({ ...key, source: "Meeting", date: START, startTime: START, endTime: END, hours: 1 }),
        { kind: "member", userId: "org-1" },
        prisma,
      );
    });

    it("starts a late person's hours at their arrival", async () => {
      await mark({ now: min(30) });
      expect(createTimeEntry).toHaveBeenCalledWith(expect.objectContaining({ startTime: min(30), hours: 0.5 }), expect.anything(), prisma);
    });

    it("creates the entry only once", async () => {
      vi.mocked(prisma.timeEntry.findUnique).mockResolvedValue({ id: "te1", source: "Meeting" } as never);
      await mark();
      expect(createTimeEntry).not.toHaveBeenCalled();
      expect(updateTimeEntryById).not.toHaveBeenCalled();
    });

    it("moves the meeting entry's start when Late is set later, and restores it when cleared", async () => {
      vi.mocked(prisma.timeEntry.findUnique).mockResolvedValue({ id: "te1", source: "Meeting" } as never);
      current = blank({ status: "Here", present: true });
      await mark({ status: undefined, late: true, arrivedAt: min(15) });
      expect(updateTimeEntryById).toHaveBeenCalledWith("te1", { startTime: min(15), hours: 0.75 }, expect.anything(), prisma);

      vi.mocked(updateTimeEntryById).mockClear();
      current = blank({ status: "Here", present: true, late: true, arrivedAt: min(15) });
      await mark({ status: undefined, late: false });
      expect(updateTimeEntryById).toHaveBeenCalledWith("te1", { startTime: START, hours: 1 }, expect.anything(), prisma);
    });

    it("leaves an entry the person logged themselves alone", async () => {
      vi.mocked(prisma.timeEntry.findUnique).mockResolvedValue({ id: "te1", source: "Manual" } as never);
      current = blank({ status: "Here", present: true });
      await mark({ status: undefined, late: true, arrivedAt: min(15) });
      expect(updateTimeEntryById).not.toHaveBeenCalled();
    });

    it("keeps logged hours when someone is un-marked", async () => {
      current = blank({ status: "Here", present: true });
      await mark({ status: "Absent" });
      expect(prisma.timeEntry.deleteMany).not.toHaveBeenCalled();
      expect(createTimeEntry).not.toHaveBeenCalled();
    });

    it("doesn't recreate a deleted entry on a note edit", async () => {
      current = blank({ status: "Here", present: true });
      await mark({ status: undefined, note: "Left early" });
      expect(createTimeEntry).not.toHaveBeenCalled();
    });
  });
});

describe("selfCheckIn", () => {
  const SELF = {
    id: "m1",
    attendanceMode: "SelfCheckIn",
    selectedAt: START,
    durationMinutes: 60,
    recurrenceRule: null,
    exceptions: [],
  };

  beforeEach(() => {
    p.scheduledMeeting.findUnique.mockImplementation(async ({ select }: { select: Record<string, unknown> }) =>
      "exceptions" in select ? SELF : MEETING,
    );
  });

  it("checks the person in as themselves", async () => {
    expect(await selfCheckIn("m1", "u2", min(3))).toEqual({ kind: "ok", changed: true });
    expect(updateData()).toMatchObject({ status: "Here", source: "SelfCheckIn", markedByUserId: "u2", checkedInAt: min(3) });
  });

  it("is a no-op the second time", async () => {
    current = blank({ status: "Here", present: true });
    expect(await selfCheckIn("m1", "u2", min(3))).toEqual({ kind: "ok", changed: false });
  });

  it("refuses outside the window", async () => {
    expect(await selfCheckIn("m1", "u2", new Date(END.getTime() + 16 * 60_000))).toEqual({ kind: "closed" });
    expect(await selfCheckIn("m1", "u2", new Date(START.getTime() - 16 * 60_000))).toEqual({ kind: "closed" });
  });

  it("is not found for a meeting without self check-in", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue({ ...SELF, attendanceMode: "Roster" });
    expect(await selfCheckIn("m1", "u2", min(3))).toEqual({ kind: "not_found" });
    p.scheduledMeeting.findUnique.mockResolvedValue(null);
    expect(await selfCheckIn("m1", "u2", min(3))).toEqual({ kind: "not_found" });
  });

  it("needs a scheduled time", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue({ ...SELF, selectedAt: null });
    expect(await selfCheckIn("m1", "u2", min(3))).toEqual({
      kind: "invalid",
      error: "This meeting doesn't have a scheduled time yet",
    });
  });
});
