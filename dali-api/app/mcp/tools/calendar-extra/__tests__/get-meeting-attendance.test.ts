import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock the registry to prevent the circular import chain from assembling the
// full REGISTRY_TOOLS map during test setup.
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

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember } from "~/lib/roles";
import {
  runGetMeetingAttendance,
  GET_MEETING_ATTENDANCE_DEF,
} from "~/mcp/tools/calendar-extra/get-meeting-attendance";

const mockPrisma = prisma as unknown as {
  scheduledMeeting: { findUnique: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("get_meeting_attendance", () => {
  it("requires the mcp:read scope", () => {
    expect(GET_MEETING_ATTENDANCE_DEF.requiredScope).toBe("mcp:read");
  });

  it("throws McpNotFoundError when meeting is missing", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(null);
    await expect(
      runGetMeetingAttendance("u1", { meetingId: "missing" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("throws McpNotFoundError when meetingType is null", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      title: "No Type",
      organizerId: "u1",
      projectId: null,
      meetingType: null,
      attendance: [],
    });
    await expect(
      runGetMeetingAttendance("u1", { meetingId: "m1" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("throws McpForbiddenError for non-member non-Core caller", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      title: "Meeting",
      organizerId: "u-organizer",
      projectId: "p1",
      meetingType: "Project",
      attendance: [],
    });
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    await expect(
      runGetMeetingAttendance("u1", { meetingId: "m1" }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("returns attendance roster for Core caller", async () => {
    const mockAttendance = [
      {
        occurrenceStart: new Date("2026-08-10T14:00:00Z"),
        userId: "u2",
        present: true,
        status: "Here",
        late: false,
        arrivedAt: null,
        checkedInAt: new Date("2026-08-10T14:05:00Z"),
        markedAt: new Date("2026-08-10T14:30:00Z"),
        absenceNote: null,
        source: "SelfCheckIn",
        user: {
          id: "u2",
          firstName: "Alice",
          lastName: "Smith",
          daliEmail: "alice@dali.dartmouth.edu",
        },
      },
    ];
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      title: "Lab All-Hands",
      organizerId: "u-org",
      projectId: null,
      meetingType: "Lab",
      selectedAt: new Date("2026-08-10T14:00:00Z"),
      createdAt: new Date("2026-08-01T12:00:00Z"),
      durationMinutes: 60,
      recurrenceRule: null,
      externalEventId: null,
      participantUserIds: ["u2"],
      optionalUserIds: [],
      attendance: mockAttendance,
    });
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);

    const out = await runGetMeetingAttendance("u-core", { meetingId: "m1" });
    expect(out.meetingId).toBe("m1");
    expect(out.attendees).toHaveLength(1);
    expect(out.attendees[0]).toMatchObject({
      userId: "u2",
      firstName: "Alice",
      present: true,
      status: "Here",
      checkedInAt: "2026-08-10T14:05:00.000Z",
      markedAt: "2026-08-10T14:30:00.000Z",
    });
  });

  describe("statuses and times", () => {
    const at = (min: number) => new Date(Date.UTC(2026, 7, 10, 14, min));
    const person = (userId: string, status: string | null, over: Record<string, unknown> = {}) => ({
      occurrenceStart: at(0),
      userId,
      present: status === "Here",
      status,
      late: false,
      arrivedAt: null,
      checkedInAt: status === "Here" ? at(2) : null,
      markedAt: at(3),
      absenceNote: null,
      source: "Marker",
      user: { id: userId, firstName: userId, lastName: "L", daliEmail: null },
      ...over,
    });
    const meeting = {
      id: "m1",
      title: "Studio",
      organizerId: "u-org",
      projectId: "p1",
      meetingType: "Project",
      selectedAt: at(0),
      createdAt: at(0),
      durationMinutes: 60,
      recurrenceRule: null,
      externalEventId: null,
      participantUserIds: ["late", "absent", "excused", "opt-came", "opt-away", "unmarked", "u-member"],
      optionalUserIds: ["opt-came", "opt-away"],
      attendance: [
        person("late", "Here", { late: true, arrivedAt: at(14), checkedInAt: at(14) }),
        person("absent", "Absent"),
        person("excused", "Excused", { absenceNote: "Doctor" }),
        person("opt-came", "Here"),
        person("u-member", "Here"),
      ],
    };

    beforeEach(() => {
      mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting);
      vi.mocked(isCore).mockResolvedValue(false);
      vi.mocked(isProjectMember).mockResolvedValue(true);
    });

    it("returns status, late, optional and reason, and counts the sitting like the app", async () => {
      const out = await runGetMeetingAttendance("u-org", { meetingId: "m1" });
      expect(out.summary).toEqual({
        here: 3,
        late: 1,
        absent: 1,
        excused: 1,
        notMarked: 2,
        optionalNotCounted: 1,
        expected: 6,
        attendanceRate: 50,
      });
      const byId = Object.fromEntries(out.attendees.map((a) => [a.userId, a]));
      expect(byId.late).toMatchObject({ status: "Here", late: true, optional: false, arrivedAt: "2026-08-10T14:14:00.000Z" });
      expect(byId.excused).toMatchObject({ status: "Excused", reason: "Doctor", present: false });
      expect(byId["opt-came"]).toMatchObject({ optional: true, status: "Here" });
    });

    it("shows a project member's own time but nobody else's", async () => {
      const out = await runGetMeetingAttendance("u-member", { meetingId: "m1" });
      const byId = Object.fromEntries(out.attendees.map((a) => [a.userId, a]));
      expect(byId.late).toMatchObject({ late: true, checkedInAt: null, arrivedAt: null, markedAt: null });
      expect(byId["u-member"].checkedInAt).toBe("2026-08-10T14:02:00.000Z");
      expect(byId.excused.reason).toBe("Doctor");
    });

    it("shows every time to the organizer", async () => {
      const out = await runGetMeetingAttendance("u-org", { meetingId: "m1" });
      expect(out.attendees.every((a) => a.markedAt !== null)).toBe(true);
    });
  });
});
