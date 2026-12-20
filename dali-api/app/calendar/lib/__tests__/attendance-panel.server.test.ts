import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/s3.server", () => ({
  isS3Configured: () => true,
  getDownloadUrl: vi.fn(async (key: string) => `https://signed.example/${key}`),
}));

import { prisma } from "~/lib/db.server";
import { loadAttendancePanel } from "~/calendar/lib/attendance-panel.server";
import type { AttendanceCaps } from "~/calendar/lib/attendance-access.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const START = new Date("2026-12-17T20:00:00.000Z");
const END = new Date("2026-12-17T21:00:00.000Z");
const OCC = { originalStart: START, start: START, end: END };
const MEETING = { id: "m1", title: "Prod Tales", attendanceMode: "SelfCheckIn", optionalUserIds: ["opt"] };

const user = (first: string, last: string) => ({ firstName: first, lastName: last, daliEmail: null, photoUrl: null });

const ROWS = [
  {
    userId: "ava",
    status: "Here",
    late: true,
    absenceNote: null,
    source: "SelfCheckIn",
    markedByUserId: "ava",
    markedAt: new Date("2026-12-17T20:19:00.000Z"),
    checkedInAt: new Date("2026-12-17T20:19:00.000Z"),
    arrivedAt: new Date("2026-12-17T20:19:00.000Z"),
    user: user("Ava", "Brooks"),
  },
  {
    userId: "maya",
    status: "Here",
    late: false,
    absenceNote: null,
    source: "Marker",
    markedByUserId: "riley",
    markedAt: new Date("2026-12-18T15:12:00.000Z"),
    checkedInAt: new Date("2026-12-18T15:12:00.000Z"),
    arrivedAt: null,
    user: user("Maya", "Chen"),
  },
  {
    userId: "noah",
    status: "Absent",
    late: false,
    absenceNote: "Sick",
    source: "System",
    markedByUserId: null,
    markedAt: new Date("2026-12-17T21:15:00.000Z"),
    checkedInAt: null,
    arrivedAt: null,
    user: user("Noah", "Kim"),
  },
];

const CHANGES = [
  {
    userId: "maya",
    fromStatus: "Absent",
    toStatus: "Here",
    fromLate: false,
    toLate: false,
    actorUserId: "riley",
    reason: "Phone died at the door.",
    source: "Marker",
    at: new Date("2026-12-18T15:12:00.000Z"),
  },
  {
    userId: "maya",
    fromStatus: null,
    toStatus: "Absent",
    fromLate: false,
    toLate: false,
    actorUserId: null,
    reason: null,
    source: "System",
    at: new Date("2026-12-17T21:15:00.000Z"),
  },
  {
    userId: "maya",
    fromStatus: null,
    toStatus: null,
    fromLate: false,
    toLate: false,
    actorUserId: null,
    reason: null,
    source: "Marker",
    at: new Date("2026-12-17T19:00:00.000Z"),
  },
];

const caps = (over: Partial<AttendanceCaps> = {}): AttendanceCaps => ({
  canMark: false,
  canSeeTimes: false,
  isCoreOrAdmin: false,
  isOrganizer: false,
  ...over,
});

const load = (viewerId: string, c: AttendanceCaps, now = new Date("2026-12-18T16:00:00.000Z")) =>
  loadAttendancePanel({ meeting: MEETING, occurrence: OCC, viewerId, caps: c, now });

beforeEach(() => {
  vi.clearAllMocks();
  db.meetingAttendance.findMany.mockResolvedValue(ROWS);
  db.meetingAttendanceChange.findMany.mockResolvedValue(CHANGES);
  db.meetingExcuseRequest.findMany.mockResolvedValue([
    { id: "req1", userId: "priya", reason: "Exam at 3.", user: { firstName: "Priya", lastName: "Nair", daliEmail: null } },
  ]);
  db.user.findMany.mockResolvedValue([
    { id: "riley", firstName: "Riley", lastName: "Park", daliEmail: null },
    { id: "core", firstName: "Cora", lastName: "Lee", daliEmail: null },
  ]);
});

describe("loadAttendancePanel", () => {
  it("signs uploaded photos instead of sending the stored key", async () => {
    db.meetingAttendance.findMany.mockResolvedValue([{ ...ROWS[0], user: { ...user("Ava", "Brooks"), photoUrl: "uploads/ava.png" } }]);
    const panel = await load("riley", caps());
    expect(panel.rows[0]!.photoUrl).toBe("https://signed.example/uploads/ava.png");
  });

  it("reads only this sitting's rows, history and pending requests", async () => {
    await load("riley", caps({ canMark: true, canSeeTimes: true, isOrganizer: true }));
    const key = { scheduledMeetingId: "m1", occurrenceStart: START };
    expect(db.meetingAttendance.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: key }));
    expect(db.meetingAttendanceChange.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: key, orderBy: { at: "desc" } }));
    expect(db.meetingExcuseRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ...key, state: "Pending" } }),
    );
  });

  it("gives a time viewer everyone's times, the last change and what came before", async () => {
    const panel = await load("riley", caps({ canMark: true, canSeeTimes: true, isOrganizer: true }));
    const ava = panel.rows.find((r) => r.userId === "ava")!;
    expect(ava).toMatchObject({ checkedInAt: "2026-12-17T20:19:00.000Z", arrivedAt: "2026-12-17T20:19:00.000Z", late: true });
    const maya = panel.rows.find((r) => r.userId === "maya")!;
    expect(maya).toMatchObject({ markedByName: "Riley Park", markedAfterMeeting: true });
    expect(maya.lastChange).toEqual({
      fromStatus: "Absent",
      toStatus: "Here",
      fromLate: false,
      toLate: false,
      actorName: "Riley Park",
      reason: "Phone died at the door.",
      source: "Marker",
      at: "2026-12-18T15:12:00.000Z",
    });
    expect(maya.before).toMatchObject({ toStatus: "Absent", source: "System", at: "2026-12-17T21:15:00.000Z" });
  });

  it("strips other people's times for an attendee but keeps statuses, Late, reasons, marked after the meeting and who changed what", async () => {
    const panel = await load("ava", caps());
    const maya = panel.rows.find((r) => r.userId === "maya")!;
    expect(maya).toMatchObject({ checkedInAt: null, arrivedAt: null, markedAt: null, markedAfterMeeting: true });
    expect(maya.lastChange).toMatchObject({ actorName: "Riley Park", reason: "Phone died at the door.", at: null });
    expect(maya.before?.at).toBeNull();
    const noah = panel.rows.find((r) => r.userId === "noah")!;
    expect(noah).toMatchObject({ status: "Absent", reason: "Sick", source: "System", markedAt: null });
    const ava = panel.rows.find((r) => r.userId === "ava")!;
    expect(ava).toMatchObject({ checkedInAt: "2026-12-17T20:19:00.000Z", late: true });
  });

  it("strips times for a plain project member who can mark", async () => {
    const panel = await load("pm", caps({ canMark: true }));
    expect(panel.rows.every((r) => r.checkedInAt === null && r.arrivedAt === null && r.markedAt === null)).toBe(true);
    expect(panel.canMark).toBe(true);
  });

  it("lets markers change inside 7 days, locks them out after, and keeps Core in", async () => {
    const before = new Date(END.getTime() + 7 * 86_400_000 - 60 * 60_000);
    const after = new Date(END.getTime() + 7 * 86_400_000);
    expect((await load("riley", caps({ canMark: true, isOrganizer: true }), before)).canChangeNow).toBe(true);
    const locked = await load("riley", caps({ canMark: true, isOrganizer: true }), after);
    expect(locked.canChangeNow).toBe(false);
    expect(locked.changeWindowEndsAt).toBe("2026-12-24T21:00:00.000Z");
    expect(locked.rows.find((r) => r.userId === "maya")?.lastChange?.reason).toBe("Phone died at the door.");
    expect((await load("core", caps({ canMark: true, isCoreOrAdmin: true, canSeeTimes: true }), after)).canChangeNow).toBe(true);
    expect((await load("ava", caps(), before)).canChangeNow).toBe(false);
  });

  it("hands the viewer their own latest request, leaving withdrawn ones out", async () => {
    db.meetingExcuseRequest.findFirst.mockResolvedValue({ id: "req9", reason: "Exam", state: "Declined" });
    const panel = await load("ava", caps());
    expect(db.meetingExcuseRequest.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { scheduledMeetingId: "m1", occurrenceStart: START, userId: "ava", state: { not: "Withdrawn" } },
        orderBy: { createdAt: "desc" },
      }),
    );
    expect(panel.ownRequest).toEqual({ id: "req9", reason: "Exam", state: "Declined" });
  });

  it("marks optional people, lists pending requests and names the viewer", async () => {
    const panel = await load("core", caps({ isCoreOrAdmin: true, canMark: true }));
    expect(panel.optionalUserIds).toEqual(["opt"]);
    expect(panel.pendingRequests).toEqual([{ id: "req1", userId: "priya", name: "Priya Nair", reason: "Exam at 3." }]);
    expect(panel.names).toMatchObject({ ava: "Ava Brooks", riley: "Riley Park", core: "Cora Lee" });
    expect(db.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ["core", "riley"] } } }));
    expect(panel.selfCheckIn).toBe(true);
  });
});
