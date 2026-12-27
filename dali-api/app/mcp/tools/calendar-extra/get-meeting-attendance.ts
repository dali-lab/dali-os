import { prisma } from "~/lib/db.server";
import { getAttendanceCaps } from "~/calendar/lib/attendance-access.server";
import { summarize, visibleTime } from "~/calendar/lib/attendance-summary";
import { resolveMeetingOccurrence } from "~/calendar/lib/meeting-roster.server";
import { parseOccurrenceParam } from "~/calendar/lib/meeting-occurrences";
import { McpNotFoundError, McpForbiddenError } from "../../registry";

export const GET_MEETING_ATTENDANCE_DEF = {
  name: "get_meeting_attendance",
  description:
    "Get the attendance roster for a scheduled meeting. A recurring meeting keeps a roster per occurrence; pass occurrenceStart to pick one (default: the first). Each attendee has a status (Here, Absent, Excused, or null when not marked), late, optional and the reason everyone invited sees. summary counts the sitting the way the app does: attendanceRate is here divided by invited minus excused and optional people, with optional people who came counted on both sides. Times (checkedInAt, arrivedAt, markedAt) are returned only to the organizer, P3 mentors on the meeting's project this term, and Core, plus your own. Caller must be the organizer, Core, or a project member for project-scoped meetings.",
  inputSchema: {
    type: "object" as const,
    properties: {
      meetingId: {
        type: "string",
        minLength: 1,
        description: "ScheduledMeeting.id to fetch attendance for.",
      },
      occurrenceStart: {
        type: "string",
        description: "For a recurring meeting, when the occurrence starts (ISO 8601).",
      },
    },
    required: ["meetingId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Input = { meetingId: string; occurrenceStart?: string };

export async function runGetMeetingAttendance(userId: string, input: Input) {
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: input.meetingId },
    select: {
      id: true,
      title: true,
      organizerId: true,
      projectId: true,
      meetingType: true,
      selectedAt: true,
      createdAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      externalEventId: true,
      participantUserIds: true,
      optionalUserIds: true,
      attendance: {
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              daliEmail: true,
            },
          },
        },
      },
    },
  });

  // 404 if not found OR no meetingType (matches web route guard)
  if (!meeting || !meeting.meetingType) {
    throw new McpNotFoundError("Meeting not found");
  }

  const caps = await getAttendanceCaps({ user: { sub: userId } }, meeting);
  if (!caps.canMark) {
    throw new McpForbiddenError("You don't have access to this meeting's attendance");
  }

  const occurrence = await resolveMeetingOccurrence(meeting, parseOccurrenceParam(input.occurrenceStart));
  const key = occurrence.originalStart.getTime();
  const optional = new Set(meeting.optionalUserIds);
  const rows = meeting.attendance.filter((a) => a.occurrenceStart.getTime() === key);
  const time = (rowUserId: string, t: Date | null) =>
    visibleTime({ viewerId: userId, rowUserId, canSeeTimes: caps.canSeeTimes, time: t })?.toISOString() ?? null;
  const summary = summarize({
    rows,
    invitedUserIds: [meeting.organizerId, ...meeting.participantUserIds],
    optionalUserIds: meeting.optionalUserIds,
  });

  return {
    meetingId: meeting.id,
    title: meeting.title,
    occurrenceStart: occurrence.originalStart.toISOString(),
    summary: {
      here: summary.here,
      late: summary.late,
      absent: summary.absent,
      excused: summary.excused,
      notMarked: summary.notMarked,
      optionalNotCounted: summary.optionalNotCounted,
      expected: summary.denominator,
      attendanceRate: summary.rate === null ? null : Math.round(summary.rate * 100),
    },
    attendees: rows.map((a) => ({
      userId: a.userId,
      firstName: a.user.firstName,
      lastName: a.user.lastName,
      email: a.user.daliEmail,
      present: a.present,
      status: a.status,
      late: a.status === "Here" && a.late,
      optional: optional.has(a.userId),
      reason: a.absenceNote,
      source: a.source,
      checkedInAt: time(a.userId, a.checkedInAt),
      arrivedAt: a.late ? time(a.userId, a.arrivedAt) : null,
      markedAt: time(a.userId, a.markedAt),
    })),
  };
}
