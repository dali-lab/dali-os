import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/mcp/registry", () => {
  class McpError extends Error {
    status: number;
    constructor(message: string, status = 400) {
      super(message);
      this.name = "McpError";
      this.status = status;
    }
  }
  class McpNotFoundError extends McpError {
    constructor(message = "Not found") { super(message, 404); this.name = "McpNotFoundError"; }
  }
  class McpForbiddenError extends McpError {
    constructor(message = "Forbidden") { super(message, 403); this.name = "McpForbiddenError"; }
  }
  class McpInvalidError extends McpError {
    constructor(message = "Invalid params") { super(message, 400); this.name = "McpInvalidError"; }
  }
  return { McpError, McpNotFoundError, McpForbiddenError, McpInvalidError };
});
vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn(), isProjectMember: vi.fn(), currentTerm: vi.fn(async () => null) };
});
vi.mock("~/calendar/lib/attendance-write.server", () => ({ setAttendanceStatus: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { setAttendanceStatus } from "~/calendar/lib/attendance-write.server";
import {
  runMarkMeetingAttendance,
  MARK_MEETING_ATTENDANCE_DEF,
} from "~/mcp/tools/calendar-extra/mark-meeting-attendance";

const mockPrisma = prisma as unknown as {
  scheduledMeeting: { findUnique: ReturnType<typeof vi.fn> };
};

const ROW = {
  id: "att1",
  scheduledMeetingId: "m1",
  occurrenceStart: new Date("2026-08-10T14:00:00Z"),
  userId: "u2",
  status: "Here",
  present: true,
  late: true,
  arrivedAt: new Date("2026-08-10T14:12:00Z"),
  checkedInAt: new Date("2026-08-10T14:12:00Z"),
  markedAt: new Date("2026-08-10T14:12:00Z"),
  markedByUserId: "u-org",
  absenceNote: null,
  source: "Marker",
};
const OK = { kind: "ok", changed: true, row: ROW } as never;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("mark_meeting_attendance", () => {
  it("requires mcp:write scope", () => {
    expect(MARK_MEETING_ATTENDANCE_DEF.requiredScope).toBe("mcp:write");
  });

  it("throws McpNotFoundError when meeting is missing", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(null);
    await expect(
      runMarkMeetingAttendance("u1", { meetingId: "missing", userId: "u2", present: true }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("throws McpNotFoundError when the meeting keeps no roster", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "u1",
      projectId: null,
      meetingType: null,
      notebookId: null,
      attendanceMode: "None",
      participantUserIds: [],
    });
    await expect(
      runMarkMeetingAttendance("u1", { meetingId: "m1", userId: "u2", present: true }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("admits a typeless meeting that has a notebook", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "u-org",
      projectId: null,
      meetingType: null,
      notebookId: "nb1",
      attendanceMode: "None",
      participantUserIds: [],
    });
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    vi.mocked(setAttendanceStatus).mockResolvedValue(OK);

    const out = await runMarkMeetingAttendance("u-org", { meetingId: "m1", userId: "u2", present: true });
    expect(out).toMatchObject({ ok: true, changed: true });
    expect(setAttendanceStatus).toHaveBeenCalledWith({
      meetingId: "m1",
      occurrenceStart: null,
      userId: "u2",
      status: "Here",
      actorId: "u-org",
      actorIsCoreOrAdmin: false,
      source: "Marker",
    });
  });

  it("throws McpForbiddenError for non-member non-Core non-organizer", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "u-org",
      projectId: "p1",
      meetingType: "Team",
    });
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    await expect(
      runMarkMeetingAttendance("u-other", { meetingId: "m1", userId: "u2", present: true }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("succeeds for organizer", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "u-org",
      projectId: null,
      meetingType: "Other",
    });
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    vi.mocked(setAttendanceStatus).mockResolvedValue(OK);

    const out = await runMarkMeetingAttendance("u-org", { meetingId: "m1", userId: "u2", present: true });
    expect(out).toMatchObject({ ok: true, changed: true, attendance: { userId: "u2", status: "Here" } });
    expect(setAttendanceStatus).toHaveBeenCalledWith({
      meetingId: "m1",
      occurrenceStart: null,
      userId: "u2",
      status: "Here",
      actorId: "u-org",
      actorIsCoreOrAdmin: false,
      source: "Marker",
    });
  });

  it("succeeds for Core caller", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "u-org",
      projectId: null,
      meetingType: "Other",
    });
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    vi.mocked(setAttendanceStatus).mockResolvedValue(OK);

    const out = await runMarkMeetingAttendance("u-core", { meetingId: "m1", userId: "u2", present: false });
    expect(out.ok).toBe(true);
    expect(setAttendanceStatus).toHaveBeenCalledWith(
      expect.objectContaining({ status: null, actorIsCoreOrAdmin: true, source: "Marker" }),
    );
  });

  it("throws McpForbiddenError with the deadline once the change window has closed", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "u-org",
      projectId: null,
      meetingType: "Other",
    });
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    vi.mocked(setAttendanceStatus).mockResolvedValue({
      kind: "window_closed",
      endsAt: new Date("2026-12-24T20:30:00Z"),
    });

    await expect(
      runMarkMeetingAttendance("u-org", { meetingId: "m1", userId: "u2", present: true }),
    ).rejects.toMatchObject({ name: "McpForbiddenError", message: expect.stringContaining("2026-12-24T20:30:00.000Z") });
  });

  it("throws McpInvalidError when the write is refused", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "u-org",
      projectId: null,
      meetingType: "Other",
    });
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    vi.mocked(setAttendanceStatus).mockResolvedValue({ kind: "invalid", error: "User was not invited to this meeting" });

    await expect(
      runMarkMeetingAttendance("u-core", { meetingId: "m1", userId: "u-uninvited", present: true }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  describe("statuses", () => {
    const meeting = { id: "m1", organizerId: "u-org", projectId: "p1", meetingType: "Team" };

    beforeEach(() => {
      mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting);
      vi.mocked(isCore).mockResolvedValue(false);
      vi.mocked(isProjectMember).mockResolvedValue(true);
      vi.mocked(setAttendanceStatus).mockResolvedValue(OK);
    });

    it("offers status, late, arrivedAt, note and reason beside present", () => {
      expect(Object.keys(MARK_MEETING_ATTENDANCE_DEF.inputSchema.properties)).toEqual(
        expect.arrayContaining(["status", "present", "late", "arrivedAt", "note", "reason"]),
      );
      expect(MARK_MEETING_ATTENDANCE_DEF.inputSchema.properties.status.enum).toEqual(["Here", "Absent", "Excused", null]);
    });

    it("writes Excused with the reason everyone sees", async () => {
      await runMarkMeetingAttendance("u-org", {
        meetingId: "m1",
        userId: "u2",
        status: "Excused",
        note: "Sick",
        reason: "Told me after",
      });
      expect(setAttendanceStatus).toHaveBeenCalledWith(
        expect.objectContaining({ status: "Excused", note: "Sick", reason: "Told me after", source: "Marker" }),
      );
    });

    it("clears the mark with a null status and lets status win over present", async () => {
      await runMarkMeetingAttendance("u-org", { meetingId: "m1", userId: "u2", status: null, present: true });
      expect(vi.mocked(setAttendanceStatus).mock.calls[0]![0].status).toBeNull();
    });

    it("sends late with an arrival time and leaves the status alone when only late changes", async () => {
      await runMarkMeetingAttendance("u-org", {
        meetingId: "m1",
        userId: "u2",
        late: true,
        arrivedAt: "2026-08-10T14:12:00.000Z",
      });
      const call = vi.mocked(setAttendanceStatus).mock.calls[0]![0];
      expect(call.status).toBeUndefined();
      expect(call).toMatchObject({ late: true, arrivedAt: new Date("2026-08-10T14:12:00.000Z") });
    });

    it("refuses a call with nothing to change, an unknown status or a bad arrival time", async () => {
      await expect(runMarkMeetingAttendance("u-org", { meetingId: "m1", userId: "u2" })).rejects.toMatchObject({
        name: "McpInvalidError",
      });
      await expect(
        runMarkMeetingAttendance("u-org", { meetingId: "m1", userId: "u2", status: "Late" as never }),
      ).rejects.toMatchObject({ name: "McpInvalidError" });
      await expect(
        runMarkMeetingAttendance("u-org", { meetingId: "m1", userId: "u2", late: true, arrivedAt: "soon" }),
      ).rejects.toMatchObject({ name: "McpInvalidError" });
      expect(setAttendanceStatus).not.toHaveBeenCalled();
    });

    it("hides another person's times from a project member who isn't a time viewer", async () => {
      const out = await runMarkMeetingAttendance("u-member", { meetingId: "m1", userId: "u2", status: "Here" });
      expect(out.attendance).toMatchObject({ status: "Here", late: true, checkedInAt: null, arrivedAt: null, markedAt: null });
    });

    it("shows times to the organizer", async () => {
      const out = await runMarkMeetingAttendance("u-org", { meetingId: "m1", userId: "u2", status: "Here" });
      expect(out.attendance).toMatchObject({ checkedInAt: "2026-08-10T14:12:00.000Z", arrivedAt: "2026-08-10T14:12:00.000Z" });
    });

    it("lets Core mark past the change window", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      await runMarkMeetingAttendance("u-core", { meetingId: "m1", userId: "u2", status: "Absent" });
      expect(setAttendanceStatus).toHaveBeenCalledWith(expect.objectContaining({ status: "Absent", actorIsCoreOrAdmin: true }));
    });
  });
});
