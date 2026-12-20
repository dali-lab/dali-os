// Who has scanned in at a door display, for the check-in list beside the
// scanner and the lab-wide "12 of 48 checked in" counter. Reads the same
// MeetingAttendance rows setAttendanceStatus writes, so a check-in on one
// iPad shows up on every other one at their next poll.

import { prisma } from "~/lib/db.server";
import { resolvePhotoUrl } from "~/lib/photo";
import { summarize } from "~/calendar/lib/attendance-summary";

export type DisplayCheckIn = {
  id: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  at: string;
};

export type DisplayCheckIns = {
  count: number;
  expected: number;
  recent: DisplayCheckIn[];
};

export async function getDisplayCheckIns(
  meetingId: string,
  occurrenceStart: Date,
  limit: number,
): Promise<DisplayCheckIns> {
  const [meeting, rows] = await Promise.all([
    prisma.scheduledMeeting.findUnique({
      where: { id: meetingId },
      select: { organizerId: true, participantUserIds: true, optionalUserIds: true },
    }),
    prisma.meetingAttendance.findMany({
      where: { scheduledMeetingId: meetingId, occurrenceStart },
      select: {
        present: true,
        status: true,
        markedAt: true,
        checkedInAt: true,
        user: { select: { id: true, firstName: true, lastName: true, photoUrl: true } },
      },
    }),
  ]);
  const expected = summarize({
    rows: rows.map((r) => ({ userId: r.user.id, status: r.status })),
    invitedUserIds: meeting ? [meeting.organizerId, ...meeting.participantUserIds] : [],
    optionalUserIds: meeting?.optionalUserIds ?? [],
  }).denominator;
  const shownAt = (r: (typeof rows)[number]) => r.checkedInAt ?? r.markedAt ?? occurrenceStart;
  const present = rows.filter((r) => r.present).sort((a, b) => shownAt(b).getTime() - shownAt(a).getTime());
  return {
    count: present.length,
    expected,
    recent: await Promise.all(
      present.slice(0, limit).map(async (r) => ({
        id: r.user.id,
        firstName: r.user.firstName,
        lastName: r.user.lastName,
        photoUrl: await resolvePhotoUrl(r.user.photoUrl),
        at: shownAt(r).toISOString(),
      })),
    ),
  };
}

/** Whether `userId` is already marked present at this occurrence. */
export async function isCheckedIn(meetingId: string, occurrenceStart: Date, userId: string) {
  const row = await prisma.meetingAttendance.findFirst({
    where: { scheduledMeetingId: meetingId, occurrenceStart, userId, present: true },
    select: { id: true },
  });
  return row !== null;
}
