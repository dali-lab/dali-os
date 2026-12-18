import { prisma } from "~/lib/db.server";
import { SYSTEM, emit, memberActor, withEvents, type EventTx } from "~/lib/events/emit.server";
import { isCore } from "~/lib/roles";
import { createTimeEntry, updateTimeEntryById } from "~/calendar/lib/time-entry-writes.server";
import { resolveMeetingOccurrence } from "~/calendar/lib/meeting-roster.server";
import { publishAttendanceChange } from "~/calendar/lib/attendance-events.server";
import {
  CHECK_IN_GRACE_MIN,
  isWithinCheckInWindow,
  type Occurrence,
} from "~/calendar/lib/meeting-occurrences";
import {
  changeWindowEndsAt,
  clampArrival,
  defaultLate,
  type AttendanceSource,
  type AttendanceStatus,
} from "~/calendar/lib/attendance-summary";

export type AttendanceRow = {
  id: string;
  scheduledMeetingId: string;
  occurrenceStart: Date;
  userId: string;
  status: AttendanceStatus | null;
  present: boolean;
  late: boolean;
  arrivedAt: Date | null;
  checkedInAt: Date | null;
  markedAt: Date | null;
  markedByUserId: string | null;
  absenceNote: string | null;
  source: AttendanceSource | null;
};

export type SetAttendanceInput = {
  meetingId: string;
  occurrenceStart?: Date | null;
  userId: string;
  status?: AttendanceStatus | null;
  late?: boolean;
  arrivedAt?: Date | null;
  note?: string | null;
  reason?: string | null;
  actorId: string | null;
  source: AttendanceSource;
  expectedStatus?: AttendanceStatus | null;
  bulk?: boolean;
  now?: Date;
  actorIsCoreOrAdmin?: boolean;
  addIfMissing?: boolean;
  refuseCancelled?: boolean;
};

export type SetAttendanceResult =
  | { kind: "ok"; row: AttendanceRow; changed: boolean; occurrence: Occurrence }
  | { kind: "conflict"; current: AttendanceRow }
  | { kind: "window_closed"; endsAt: Date }
  | { kind: "not_found" }
  | { kind: "invalid"; error: string };

const ROW_SELECT = {
  id: true,
  scheduledMeetingId: true,
  occurrenceStart: true,
  userId: true,
  status: true,
  present: true,
  late: true,
  arrivedAt: true,
  checkedInAt: true,
  markedAt: true,
  markedByUserId: true,
  absenceNote: true,
  source: true,
} as const;

const MEETING_SELECT = {
  id: true,
  status: true,
  projectId: true,
  organizerId: true,
  participantUserIds: true,
  durationMinutes: true,
  selectedAt: true,
  createdAt: true,
  recurrenceRule: true,
  externalEventId: true,
} as const;

async function isCancelledAt(
  meeting: { id: string; status: string; durationMinutes: number },
  at: Date,
): Promise<boolean> {
  if (meeting.status === "Cancelled") return true;
  const graceMs = CHECK_IN_GRACE_MIN * 60_000;
  const cancelled = await prisma.meetingException.findFirst({
    where: {
      scheduledMeetingId: meeting.id,
      cancelled: true,
      originalStart: {
        gte: new Date(at.getTime() - meeting.durationMinutes * 60_000 - graceMs),
        lte: new Date(at.getTime() + graceMs),
      },
    },
    select: { id: true },
  });
  return cancelled !== null;
}

const sameTime = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);
const isPassSource = (source: AttendanceSource) => source === "SelfCheckIn" || source === "Scan";

export async function setAttendanceStatus(input: SetAttendanceInput): Promise<SetAttendanceResult> {
  const now = input.now ?? new Date();
  const meeting = await prisma.scheduledMeeting.findUnique({ where: { id: input.meetingId }, select: MEETING_SELECT });
  if (!meeting) return { kind: "not_found" };
  if (input.refuseCancelled && (await isCancelledAt(meeting, input.occurrenceStart ?? now))) {
    return { kind: "invalid", error: "This meeting is cancelled" };
  }

  const invited =
    meeting.organizerId === input.userId ||
    meeting.participantUserIds.includes(input.userId) ||
    (await prisma.meetingAttendance.findFirst({
      where: { scheduledMeetingId: meeting.id, userId: input.userId },
      select: { id: true },
    })) !== null;
  if (!invited && !input.addIfMissing) return { kind: "invalid", error: "User was not invited to this meeting" };

  const occ = await resolveMeetingOccurrence(meeting, input.occurrenceStart);
  if (input.source === "Marker") {
    const endsAt = changeWindowEndsAt(occ.end);
    if (now.getTime() >= endsAt.getTime()) {
      const elevated = input.actorIsCoreOrAdmin ?? (input.actorId ? await isCore(input.actorId) : false);
      if (!elevated) return { kind: "window_closed", endsAt };
    }
  }

  const key = { scheduledMeetingId: meeting.id, occurrenceStart: occ.originalStart, userId: input.userId };
  const result = await withEvents(async (tx): Promise<SetAttendanceResult> => {
    await tx.meetingAttendance.createMany({ data: [key], skipDuplicates: true });
    await tx.$queryRaw`SELECT "id" FROM "MeetingAttendance" WHERE "scheduledMeetingId" = ${key.scheduledMeetingId} AND "occurrenceStart" = ${key.occurrenceStart} AND "userId" = ${key.userId} FOR UPDATE`;
    const current = (await tx.meetingAttendance.findUnique({
      where: { scheduledMeetingId_occurrenceStart_userId: key },
      select: ROW_SELECT,
    })) as AttendanceRow;

    if (input.expectedStatus !== undefined && current.status !== input.expectedStatus) {
      return { kind: "conflict", current };
    }
    if (isPassSource(input.source) && input.status === "Here" && current.status === "Here") {
      return { kind: "ok", row: current, changed: false, occurrence: occ };
    }

    const next = nextState(current, input, occ, now);
    const statusChanged = next.status !== current.status;
    const changed =
      statusChanged ||
      next.late !== current.late ||
      !sameTime(next.arrivedAt, current.arrivedAt) ||
      next.absenceNote !== current.absenceNote;
    if (!changed) return { kind: "ok", row: current, changed: false, occurrence: occ };

    const row = (await tx.meetingAttendance.update({
      where: { id: current.id },
      data: {
        status: next.status,
        present: next.status === "Here",
        late: next.late,
        arrivedAt: next.arrivedAt,
        absenceNote: next.absenceNote,
        ...(statusChanged
          ? { markedAt: now, markedByUserId: input.actorId, source: input.source }
          : {}),
        ...(statusChanged && next.status === "Here" && !current.checkedInAt ? { checkedInAt: now } : {}),
      },
      select: ROW_SELECT,
    })) as AttendanceRow;

    await tx.meetingAttendanceChange.create({
      data: {
        ...key,
        fromStatus: current.status,
        toStatus: next.status,
        fromLate: current.late,
        toLate: next.late,
        arrivedAt: next.arrivedAt,
        fromNote: current.absenceNote,
        toNote: next.absenceNote,
        reason: input.reason?.trim() || null,
        actorUserId: input.actorId,
        source: input.source,
        at: now,
      },
    });

    if (next.status === "Here") await syncTimeEntry(tx, meeting, occ, key, current, row, input.actorId);

    if (statusChanged) {
      await emit(tx, {
        type: "meeting.attendance_marked",
        entityId: row.id,
        actor: input.actorId ? memberActor(input.actorId) : SYSTEM,
        data: {
          meetingId: meeting.id,
          occurrenceStart: occ.originalStart.toISOString(),
          userId: input.userId,
          present: row.present,
          status: row.status,
        },
      });
    }
    return { kind: "ok", row, changed: true, occurrence: occ };
  });
  if (result.kind === "ok" && result.changed) publishAttendanceChange(meeting.id);
  return result;
}

function nextState(current: AttendanceRow, input: SetAttendanceInput, occ: Occurrence, now: Date) {
  const status = input.status === undefined ? current.status : input.status;
  const absenceNote = input.note === undefined ? current.absenceNote : input.note?.trim() || null;
  if (status !== "Here") return { status, late: false, arrivedAt: null, absenceNote };

  const becomingHere = current.status !== "Here";
  let late: boolean;
  if (input.late !== undefined) late = input.late;
  else if (!becomingHere) late = current.late;
  else
    late =
      defaultLate({
        source: input.source,
        at: now,
        occurrenceStart: occ.start,
        occurrenceEnd: occ.end,
        bulk: input.bulk,
      }) ?? false;

  let arrivedAt: Date | null;
  if (input.arrivedAt !== undefined) arrivedAt = input.arrivedAt;
  else if (!becomingHere) arrivedAt = current.arrivedAt;
  else arrivedAt = isPassSource(input.source) || late ? now : null;
  if (late) arrivedAt = clampArrival(arrivedAt ?? now, occ.start, occ.end);
  return { status, late, arrivedAt, absenceNote };
}

async function syncTimeEntry(
  tx: EventTx,
  meeting: { projectId: string | null; selectedAt: Date | null; createdAt: Date },
  occ: Occurrence,
  key: { scheduledMeetingId: string; occurrenceStart: Date; userId: string },
  before: AttendanceRow,
  after: AttendanceRow,
  actorId: string | null,
): Promise<void> {
  const hasTime = meeting.selectedAt !== null;
  const start = hasTime && after.late && after.arrivedAt ? after.arrivedAt : occ.start;
  const hours = (occ.end.getTime() - start.getTime()) / 3_600_000;
  const actor = actorId ? memberActor(actorId) : SYSTEM;
  const logged = await tx.timeEntry.findUnique({
    where: { scheduledMeetingId_occurrenceStart_userId: key },
    select: { id: true, source: true },
  });
  if (!logged) {
    if (before.status === "Here") return;
    await createTimeEntry(
      {
        ...key,
        source: "Meeting",
        projectId: meeting.projectId,
        date: hasTime ? occ.start : meeting.createdAt,
        hours,
        startTime: hasTime ? start : null,
        endTime: hasTime ? occ.end : null,
      },
      actor,
      tx,
    );
    return;
  }
  const lateMoved =
    before.status === "Here" && (before.late !== after.late || (after.late && !sameTime(before.arrivedAt, after.arrivedAt)));
  if (hasTime && lateMoved && logged.source === "Meeting") {
    await updateTimeEntryById(logged.id, { startTime: start, hours }, actor, tx);
  }
}

export type SelfCheckInResult =
  | { kind: "ok"; changed: boolean }
  | { kind: "not_found" }
  | { kind: "invalid"; error: string }
  | { kind: "closed" };

export async function selfCheckIn(meetingId: string, userId: string, now: Date = new Date()): Promise<SelfCheckInResult> {
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: {
      id: true,
      attendanceMode: true,
      selectedAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      exceptions: {
        select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true },
      },
    },
  });
  if (!meeting || meeting.attendanceMode !== "SelfCheckIn") return { kind: "not_found" };
  if (!meeting.selectedAt) return { kind: "invalid", error: "This meeting doesn't have a scheduled time yet" };
  if (!isWithinCheckInWindow(meeting, meeting.exceptions, now.getTime())) return { kind: "closed" };

  const result = await setAttendanceStatus({
    meetingId: meeting.id,
    occurrenceStart: now,
    userId,
    status: "Here",
    actorId: userId,
    source: "SelfCheckIn",
    now,
  });
  if (result.kind === "ok") return { kind: "ok", changed: result.changed };
  if (result.kind === "invalid" || result.kind === "not_found") return result;
  return { kind: "invalid", error: "Check-in failed" };
}
