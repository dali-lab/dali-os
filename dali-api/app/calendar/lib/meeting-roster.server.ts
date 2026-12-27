import { prisma } from "~/lib/db.server";
import {
  resolveOccurrence,
  type Occurrence,
  type OccurrenceMeeting,
} from "~/calendar/lib/meeting-occurrences";

/** A meeting's occurrence for `at` (see resolveOccurrence), reading its
 *  exceptions only when there's a series for them to retime. */
export async function resolveMeetingOccurrence(
  meeting: OccurrenceMeeting & { id: string },
  at?: Date | null,
): Promise<Occurrence> {
  const exceptions =
    at && meeting.recurrenceRule
      ? await prisma.meetingException.findMany({
          where: { scheduledMeetingId: meeting.id },
          select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true },
        })
      : [];
  return resolveOccurrence(meeting, exceptions, at);
}

/**
 * Put the meeting's roster (participants + organizer) on one occurrence's
 * attendance, defaulting to the first. Idempotent. Rows are made per occurrence
 * as each one is opened, marked or checked into rather than fanned out up
 * front — a series can be open-ended.
 */
export async function seedMeetingRoster(
  meeting: {
    id: string;
    organizerId: string;
    participantUserIds: string[];
    selectedAt: Date | null;
    createdAt: Date;
  },
  occurrenceStart: Date = meeting.selectedAt ?? meeting.createdAt,
): Promise<void> {
  const attendeeIds = Array.from(new Set([...meeting.participantUserIds, meeting.organizerId]));
  await prisma.meetingAttendance.createMany({
    data: attendeeIds.map((userId) => ({ scheduledMeetingId: meeting.id, occurrenceStart, userId })),
    skipDuplicates: true,
  });
}

/**
 * seedMeetingRoster for an occurrence being looked at, but only on a meeting
 * that tracks attendance at all (it has a roster somewhere) — opening a plain
 * event's page mustn't start one.
 */
export async function ensureOccurrenceRoster(
  meeting: Parameters<typeof seedMeetingRoster>[0],
  occurrenceStart: Date,
): Promise<void> {
  const tracked = await prisma.meetingAttendance.findFirst({
    where: { scheduledMeetingId: meeting.id },
    select: { id: true },
  });
  if (tracked) await seedMeetingRoster(meeting, occurrenceStart);
}
