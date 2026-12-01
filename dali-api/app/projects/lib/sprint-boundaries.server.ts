import { prisma } from "~/lib/db.server";
import { expandOccurrences, type OccurrenceException } from "~/calendar/lib/meeting-occurrences";
import { APPLICATION_TZ, getZonedYMD } from "~/lib/timezone";

const GUARD_MS = 14 * 86_400_000;

type MeetingForBoundaries = {
  selectedAt: Date | null;
  durationMinutes: number;
  recurrenceRule: string | null;
};

export function meetingDatesBetween(
  meeting: MeetingForBoundaries,
  exceptions: OccurrenceException[],
  startMs: number,
  endMs: number,
): number[] {
  const occurrences = expandOccurrences(
    meeting,
    exceptions,
    new Date(startMs - GUARD_MS),
    new Date(endMs + GUARD_MS),
  );
  const days = new Set<number>();
  for (const occ of occurrences) {
    const { year, month, day } = getZonedYMD(occ.start, APPLICATION_TZ);
    const dayMs = Date.UTC(year, month - 1, day);
    if (dayMs >= startMs && dayMs <= endMs) days.add(dayMs);
  }
  return [...days].sort((a, b) => a - b);
}

export async function loadMeetingDates(
  meetingId: string,
  startMs: number,
  endMs: number,
): Promise<number[]> {
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: {
      selectedAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      status: true,
      exceptions: {
        select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true },
      },
    },
  });
  if (!meeting || meeting.status === "Cancelled") return [];
  return meetingDatesBetween(meeting, meeting.exceptions, startMs, endMs);
}
