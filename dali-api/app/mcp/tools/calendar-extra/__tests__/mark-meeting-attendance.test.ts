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
  return { ...real, isCore: vi.fn(), isProjectMember: vi.fn() };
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

const OK = { kind: "ok", changed: true } as never;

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
    expect(out).toEqual({ ok: true });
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
    expect(out).toEqual({ ok: true });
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
    expect(out).toEqual({ ok: true });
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
});
