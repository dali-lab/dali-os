import { prisma } from "~/lib/db.server";
import { setAttendanceStatus, type SetAttendanceResult } from "~/calendar/lib/attendance-write.server";
import { getAttendanceCaps } from "~/calendar/lib/attendance-access.server";
import { attendanceRowForViewer } from "~/calendar/lib/attendance-response.server";
import { ATTENDANCE_STATUSES, type AttendanceStatus } from "~/calendar/lib/attendance-summary";
import { ABSENCE_NOTE_MAX } from "~/components/AbsenceNoteButton";
import { parseOccurrenceParam, tracksAttendance } from "~/calendar/lib/meeting-occurrences";
import {
  classifyWalletScanFailure,
  memberIdFromToken,
  verifyWalletToken,
  walletTokensConfigured,
} from "~/wallet/lib/wallet-token.server";
import { resolvePhotoUrl } from "~/lib/photo";
import { McpNotFoundError, McpForbiddenError, McpInvalidError } from "../../registry";

export const MARK_MEETING_ATTENDANCE_DEF = {
  name: "mark_meeting_attendance",
  description:
    "Mark a participant's attendance for a meeting, by userId or by scanning their wallet-pass barcode (memberToken, which marks them Here and returns the member). With userId, set status (Here, Absent, Excused, or null for not marked), late, arrivedAt and a note (the reason everyone invited sees); the older present flag still works. Allowed for the meeting organizer, Core members, or project members of the meeting's project, until 7 days after the sitting ends; after that only Core and Admin. Returns the row, with times only if you can see attendance times (organizer, P3 mentors on the project this term, Core) or it's your own. Without a token, only meetings with an attendance roster (a type, a notebook, self check-in or invited people) can be marked.",
  inputSchema: {
    type: "object" as const,
    properties: {
      meetingId: {
        type: "string",
        minLength: 1,
        description: "ScheduledMeeting.id.",
      },
      userId: {
        type: "string",
        minLength: 1,
        description: "User.id of the participant to mark. Use this or memberToken.",
      },
      memberToken: {
        type: "string",
        minLength: 1,
        description: "Signed wallet-pass member token from the scanned barcode. Use this or userId.",
      },
      status: {
        type: ["string", "null"],
        enum: [...ATTENDANCE_STATUSES, null],
        description: "Here, Absent or Excused; null clears the mark (not marked). Use with userId.",
      },
      present: {
        type: "boolean",
        description: "Older form of status: true = Here, false = not marked. Ignored when status is given.",
      },
      late: {
        type: "boolean",
        description: "Whether the person arrived late. Only applies to Here.",
      },
      arrivedAt: {
        type: ["string", "null"],
        description: "When a late person arrived (ISO 8601). Defaults to now during the meeting.",
      },
      note: {
        type: ["string", "null"],
        maxLength: ABSENCE_NOTE_MAX,
        description: "Reason shown to everyone invited, e.g. why someone is excused. Empty or null clears it.",
      },
      reason: {
        type: "string",
        maxLength: ABSENCE_NOTE_MAX,
        description: "Why you're changing an earlier mark. Kept in the attendance history.",
      },
      occurrenceStart: {
        type: "string",
        description:
          "For a recurring meeting, when the occurrence to mark starts (ISO 8601). Omit for a one-off meeting or its first occurrence; with memberToken, omitting it scans into the occurrence happening now.",
      },
    },
    required: ["meetingId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

type Input = {
  meetingId: string;
  userId?: string;
  memberToken?: string;
  status?: AttendanceStatus | null;
  present?: boolean;
  late?: boolean;
  arrivedAt?: string | null;
  note?: string | null;
  reason?: string;
  occurrenceStart?: string;
};

type MarkResult = {
  ok: true;
  changed?: boolean;
  attendance?: ReturnType<typeof attendanceRowForViewer>;
  member?: { id: string; firstName: string; lastName: string; photoUrl: string | null };
};

const MARK_FIELDS = ["status", "present", "late", "arrivedAt", "note"] as const;

export async function runMarkMeetingAttendance(callerId: string, input: Input): Promise<MarkResult> {
  if (!input.userId === !input.memberToken) {
    throw new McpInvalidError("Pass exactly one of userId or memberToken");
  }
  if (input.memberToken) {
    if (input.present === false || (input.status !== undefined && input.status !== "Here")) {
      throw new McpInvalidError("A scanned pass can only mark someone Here");
    }
    if (!walletTokensConfigured()) throw new McpInvalidError("Wallet check-in isn't enabled");
  } else if (MARK_FIELDS.every((f) => input[f] === undefined)) {
    throw new McpInvalidError("Pass status, present, late, arrivedAt or note with userId");
  }
  if (input.status !== undefined && input.status !== null && !ATTENDANCE_STATUSES.includes(input.status)) {
    throw new McpInvalidError("status must be Here, Absent, Excused or null");
  }
  const arrivedAt = input.arrivedAt === undefined ? undefined : input.arrivedAt ? new Date(input.arrivedAt) : null;
  if (arrivedAt && Number.isNaN(arrivedAt.getTime())) throw new McpInvalidError("arrivedAt must be an ISO 8601 time");

  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: input.meetingId },
    select: {
      id: true,
      organizerId: true,
      projectId: true,
      meetingType: true,
      notebookId: true,
      attendanceMode: true,
      participantUserIds: true,
    },
  });

  if (!meeting || (!input.memberToken && !tracksAttendance(meeting))) {
    throw new McpNotFoundError("Meeting not found");
  }

  const caps = await getAttendanceCaps({ user: { sub: callerId } }, meeting);
  if (!caps.canMark) throw new McpForbiddenError();
  const viewer = { viewerId: callerId, canSeeTimes: caps.canSeeTimes };

  if (input.memberToken) {
    return scanAttendee(callerId, meeting.id, input.memberToken, parseOccurrenceParam(input.occurrenceStart), viewer);
  }

  const status =
    input.status !== undefined ? input.status : input.present !== undefined ? (input.present ? "Here" : null) : undefined;
  const result = await setAttendanceStatus({
    meetingId: meeting.id,
    occurrenceStart: parseOccurrenceParam(input.occurrenceStart),
    userId: input.userId!,
    status,
    late: input.late,
    arrivedAt,
    note: input.note,
    reason: input.reason,
    actorId: callerId,
    actorIsCoreOrAdmin: caps.isCoreOrAdmin,
    source: "Marker",
  });
  throwOnFailure(result, "Attendance update failed");
  return { ok: true, changed: result.changed, attendance: attendanceRowForViewer(result.row, viewer) };
}

function throwOnFailure(result: SetAttendanceResult, fallback: string): asserts result is Extract<SetAttendanceResult, { kind: "ok" }> {
  if (result.kind === "ok") return;
  if (result.kind === "not_found") throw new McpNotFoundError("Not found");
  if (result.kind === "window_closed") {
    throw new McpForbiddenError(`Changes to this meeting's attendance closed ${result.endsAt.toISOString()}. Core can still change it.`);
  }
  if (result.kind === "invalid") throw new McpInvalidError(result.error);
  throw new McpInvalidError(fallback);
}

async function scanAttendee(
  callerId: string,
  meetingId: string,
  memberToken: string,
  occurrence: Date | null,
  viewer: { viewerId: string; canSeeTimes: boolean },
): Promise<MarkResult> {
  const scannedId = memberIdFromToken(memberToken);
  const scanned = scannedId
    ? await prisma.user.findUnique({
        where: { id: scannedId },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          photoUrl: true,
          walletPassSecret: true,
        },
      })
    : null;

  const verified = scanned
    ? verifyWalletToken(memberToken, scanned.walletPassSecret)
    : ({ ok: false } as const);

  if (!scanned || !verified.ok) {
    console.error(
      `mark_meeting_attendance: rejected pass (meeting=${meetingId}, member=${scannedId ?? "?"}, reason=${classifyWalletScanFailure(
        memberToken,
        scanned,
      )})`,
    );
    throw new McpInvalidError("Invalid or revoked pass");
  }

  const result = await setAttendanceStatus({
    meetingId,
    occurrenceStart: occurrence ?? new Date(),
    userId: scanned.id,
    status: "Here",
    actorId: callerId,
    source: "Scan",
    refuseCancelled: true,
  });
  throwOnFailure(result, "Scan check-in failed");

  return {
    ok: true,
    changed: result.changed,
    attendance: attendanceRowForViewer(result.row, viewer),
    member: {
      id: scanned.id,
      firstName: scanned.firstName,
      lastName: scanned.lastName,
      photoUrl: await resolvePhotoUrl(scanned.photoUrl),
    },
  };
}
