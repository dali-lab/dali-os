import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { changeWindowEndsAt, type AttendanceSource, type AttendanceStatus } from "~/calendar/lib/attendance-summary";
import { meetingOccurrenceHref } from "~/calendar/lib/meeting-href";
import { formatInTimeZone, resolveUserTimeZone } from "~/lib/timezone";
import { sendClaimed } from "~/jobs/meeting-reminder-log.server";
import type { Occurrence } from "~/calendar/lib/meeting-occurrences";

export type RosterMeeting = {
  id: string;
  title: string;
  organizerId: string;
  participantUserIds: string[];
  optionalUserIds: string[];
};

export type RosterRow = {
  userId: string;
  status: AttendanceStatus | null;
  late: boolean;
  source: AttendanceSource | null;
};

export type Person = { id: string; firstName: string; lastName: string; timeZone: string | null };

export function invitedUserIds(meeting: RosterMeeting): string[] {
  return Array.from(new Set([...meeting.participantUserIds, meeting.organizerId]));
}

export async function loadOccurrenceRoster(meetingId: string, originalStart: Date) {
  const [rows, pending] = await Promise.all([
    prisma.meetingAttendance.findMany({
      where: { scheduledMeetingId: meetingId, occurrenceStart: originalStart },
      select: { userId: true, status: true, late: true, source: true },
    }) as Promise<RosterRow[]>,
    prisma.meetingExcuseRequest.findMany({
      where: { scheduledMeetingId: meetingId, occurrenceStart: originalStart, state: "Pending" },
      select: { userId: true },
    }),
  ]);
  return { rows, pendingUserIds: new Set(pending.map((p) => p.userId)) };
}

// Required people with no status and no undecided "Can't make it" request.
export function unmarkedRequired(
  meeting: RosterMeeting,
  rows: RosterRow[],
  pendingUserIds: Set<string>,
): string[] {
  const optional = new Set(meeting.optionalUserIds);
  const statusByUser = new Map(rows.map((r) => [r.userId, r.status]));
  return invitedUserIds(meeting).filter(
    (id) => !optional.has(id) && !pendingUserIds.has(id) && (statusByUser.get(id) ?? null) === null,
  );
}

export async function loadPeople(ids: string[]): Promise<Map<string, Person>> {
  if (ids.length === 0) return new Map();
  const users: Person[] = await prisma.user.findMany({
    where: { id: { in: Array.from(new Set(ids)) } },
    select: { id: true, firstName: true, lastName: true, timeZone: true },
  });
  return new Map(users.map((u) => [u.id, u]));
}

export function fullName(person: Person | undefined): string {
  return person ? `${person.firstName} ${person.lastName}`.trim() : "Someone";
}

const NAMES_SHOWN = 5;

export function firstNamesSentence(people: (Person | undefined)[]): string {
  const names = people.map((p) => p?.firstName || "Someone");
  if (names.length > NAMES_SHOWN) {
    return `${names.slice(0, NAMES_SHOWN).join(", ")} and ${names.length - NAMES_SHOWN} more.`;
  }
  if (names.length <= 1) return `${names[0] ?? ""}.`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}.`;
}

export function deadlineLabel(occurrenceEnd: Date, person: Person | undefined): string {
  return formatInTimeZone(changeWindowEndsAt(occurrenceEnd), resolveUserTimeZone(person), {
    month: "short",
    day: "numeric",
  });
}

export async function sendMarkedAbsent(args: {
  meeting: RosterMeeting;
  occ: Occurrence;
  member: Person | undefined;
  memberId: string;
  organizer: Person | undefined;
  copyKey: "meeting.marked_absent" | "meeting.marked_absent.marker";
}): Promise<"sent" | "muted" | "taken"> {
  const { meeting, occ, memberId } = args;
  return sendClaimed(
    { scheduledMeetingId: meeting.id, occurrenceStart: occ.originalStart, userId: memberId, kind: "MarkedAbsent" },
    (dedupKey) =>
      notify({
        eventType: "meeting.marked_absent",
        message: {
          copyKey: args.copyKey,
          vars: {
            itemTitle: meeting.title,
            personName: fullName(args.organizer),
            when: deadlineLabel(occ.end, args.member),
          },
          link: meetingOccurrenceHref(meeting.id, occ.originalStart.toISOString()),
          scheduledMeetingId: meeting.id,
          occurrenceStart: occ.originalStart,
          dedupKey,
        },
        recipients: [{ userId: memberId }],
      }),
  );
}
