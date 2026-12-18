import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { jobFailures } from "~/lib/job-failures.server";
import { listMeetingsWithOccurrenceIn } from "~/calendar/lib/due-meetings.server";
import { expandOccurrences, noteForOccurrence, type Occurrence } from "~/calendar/lib/meeting-occurrences";
import { meetingOccurrenceHref } from "~/calendar/lib/meeting-href";
import { APPLICATION_TZ, getZonedYMD, zonedWallTimeUtc } from "~/lib/timezone";
import { claimLabel, claimMeetingReminder, sendClaimed, type MeetingReminderClaim } from "~/jobs/meeting-reminder-log.server";
import {
  firstNamesSentence,
  fullName,
  loadOccurrenceRoster,
  loadPeople,
  sendMarkedAbsent,
  unmarkedRequired,
} from "~/jobs/meeting-attendance-common.server";
import type { JobContext, JobResult } from "~/jobs/registry";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const LOOKBACK_MS = 48 * HOUR_MS;
const OVERRIDE_BAND_MS = 7 * 24 * HOUR_MS;
const CAP = 200;

export function nextMorning(end: Date, hour: number): Date {
  const { year, month, day } = getZonedYMD(end, APPLICATION_TZ);
  return zonedWallTimeUtc(year, month, day + 1, hour, 0, APPLICATION_TZ);
}

type WrapMeeting = {
  id: string;
  title: string;
  organizerId: string;
  participantUserIds: string[];
  optionalUserIds: string[];
  notePages: { id: string; meetingOccurrenceStart: Date | null }[];
};

function markLink(meeting: WrapMeeting, occ: Occurrence): string {
  const note = noteForOccurrence(meeting.notePages, occ.originalStart);
  return note ? `/documents/${note.id}` : meetingOccurrenceHref(meeting.id, occ.originalStart.toISOString());
}

export async function runMeetingAttendanceWrapUp({ now, settings }: JobContext): Promise<JobResult> {
  const failures = jobFailures("meeting-attendance-wrap-up");
  const meetings = await listMeetingsWithOccurrenceIn({
    windowStart: new Date(now.getTime() - LOOKBACK_MS),
    windowEnd: now,
    where: {
      attendanceMode: "Roster",
      OR: [{ meetingType: { not: null } }, { notebookId: { not: null } }],
    },
    select: {
      id: true,
      title: true,
      organizerId: true,
      participantUserIds: true,
      optionalUserIds: true,
      selectedAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      exceptions: {
        select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true },
      },
      notePages: { select: { id: true, meetingOccurrenceStart: true } },
    },
  });

  let sent = 0;
  let attempted = 0;
  let capped = false;
  for (const meeting of meetings) {
    if (meeting.participantUserIds.filter((id) => id !== meeting.organizerId).length === 0) continue;
    const ended = expandOccurrences(
      meeting,
      meeting.exceptions,
      new Date(now.getTime() - LOOKBACK_MS - OVERRIDE_BAND_MS),
      new Date(now.getTime() + OVERRIDE_BAND_MS),
    ).filter((o) => o.end.getTime() <= now.getTime() && o.end.getTime() > now.getTime() - LOOKBACK_MS);

    for (const occ of ended) {
      if (attempted >= CAP) {
        capped = true;
        break;
      }
      const morning = now.getTime() >= nextMorning(occ.end, settings.morningHour).getTime();
      const claim: MeetingReminderClaim = {
        scheduledMeetingId: meeting.id,
        occurrenceStart: occ.originalStart,
        userId: meeting.organizerId,
        kind: morning ? "WrapUpNextDay" : "WrapUp",
      };
      const done = await prisma.meetingReminderLog.findFirst({ where: claim, select: { id: true } });
      if (done) continue;
      try {
        const outcome = morning
          ? await nextDay(meeting, occ, claim, failures)
          : await atEnd(meeting, occ, claim);
        attempted += outcome.attempted;
        sent += outcome.sent;
      } catch (err) {
        attempted += 1;
        failures.record(`wrap-up ${claimLabel(claim)}`, err);
      }
    }
  }

  return {
    items: sent,
    ...failures.result(),
    ...(capped ? { note: `stopped at ${CAP} notifications, the rest go next run` } : {}),
  };
}

async function sendUnmarked(
  meeting: WrapMeeting,
  occ: Occurrence,
  claim: MeetingReminderClaim,
  unmarked: string[],
): Promise<number> {
  const people = await loadPeople(unmarked);
  const names = firstNamesSentence(unmarked.map((id) => people.get(id)));
  const base = {
    link: markLink(meeting, occ),
    scheduledMeetingId: meeting.id,
    occurrenceStart: occ.originalStart,
  };
  const outcome = await sendClaimed(claim, (dedupKey) =>
    notify({
      eventType: claim.kind === "WrapUp" ? "meeting.attendance_wrap_up" : "meeting.attendance_not_taken",
      message:
        claim.kind === "WrapUpNextDay"
          ? { ...base, dedupKey, vars: { itemTitle: meeting.title, itemDetail: names } }
          : unmarked.length === 1
            ? {
                ...base,
                dedupKey,
                copyKey: "meeting.attendance_wrap_up.one",
                vars: { itemTitle: meeting.title, personName: fullName(people.get(unmarked[0]!)) },
              }
            : {
                ...base,
                dedupKey,
                vars: { itemTitle: meeting.title, count: String(unmarked.length), itemDetail: names },
              },
      recipients: [{ userId: meeting.organizerId }],
    }),
  );
  return outcome === "sent" ? 1 : 0;
}

async function atEnd(meeting: WrapMeeting, occ: Occurrence, claim: MeetingReminderClaim) {
  const { rows, pendingUserIds } = await loadOccurrenceRoster(meeting.id, occ.originalStart);
  const unmarked = unmarkedRequired(meeting, rows, pendingUserIds);
  if (unmarked.length === 0) {
    await claimMeetingReminder(claim);
    return { attempted: 0, sent: 0 };
  }
  return { attempted: 1, sent: await sendUnmarked(meeting, occ, claim, unmarked) };
}

async function nextDay(
  meeting: WrapMeeting,
  occ: Occurrence,
  claim: MeetingReminderClaim,
  failures: ReturnType<typeof jobFailures>,
) {
  const { rows, pendingUserIds } = await loadOccurrenceRoster(meeting.id, occ.originalStart);
  const optional = new Set(meeting.optionalUserIds);
  const markerAbsent = rows
    .filter(
      (r) =>
        r.status === "Absent" && r.source === "Marker" && !optional.has(r.userId) && r.userId !== meeting.organizerId,
    )
    .map((r) => r.userId);

  let attempted = 0;
  let sent = 0;
  let noticeFailed = false;
  if (markerAbsent.length > 0) {
    const people = await loadPeople([meeting.organizerId, ...markerAbsent]);
    for (const userId of markerAbsent) {
      attempted += 1;
      try {
        const outcome = await sendMarkedAbsent({
          meeting,
          occ,
          member: people.get(userId),
          memberId: userId,
          organizer: people.get(meeting.organizerId),
          copyKey: "meeting.marked_absent.marker",
        });
        if (outcome === "sent") sent += 1;
      } catch (err) {
        noticeFailed = true;
        failures.record(`marked absent notice ${claimLabel({ ...claim, userId, kind: "MarkedAbsent" })}`, err);
      }
    }
  }
  if (noticeFailed) return { attempted, sent };

  const unmarked = unmarkedRequired(meeting, rows, pendingUserIds);
  if (unmarked.length === 0) {
    await claimMeetingReminder(claim);
    return { attempted, sent };
  }
  attempted += 1;
  sent += await sendUnmarked(meeting, occ, claim, unmarked);
  return { attempted, sent };
}
