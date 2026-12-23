import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { jobFailures } from "~/lib/job-failures.server";
import { listMeetingsWithOccurrenceIn } from "~/calendar/lib/due-meetings.server";
import {
  CHECK_IN_GRACE_MIN,
  expandOccurrences,
  resolveOccurrence,
  type Occurrence,
} from "~/calendar/lib/meeting-occurrences";
import { meetingOccurrenceHref } from "~/calendar/lib/meeting-href";
import { summarize } from "~/calendar/lib/attendance-summary";
import { setAttendanceStatus } from "~/calendar/lib/attendance-write.server";
import { claimLabel, claimMeetingReminder, sendClaimed, type MeetingReminderClaim } from "~/jobs/meeting-reminder-log.server";
import {
  invitedUserIds,
  loadOccurrenceRoster,
  loadPeople,
  sendMarkedAbsent,
  unmarkedRequired,
} from "~/jobs/meeting-attendance-common.server";
import type { JobContext, JobResult } from "~/jobs/registry";

const MINUTE_MS = 60_000;
const GRACE_MS = CHECK_IN_GRACE_MIN * MINUTE_MS;
const OVERRIDE_BAND_MS = 7 * 24 * 60 * MINUTE_MS;
const RESET_LOOKBACK_MS = 30 * 24 * 60 * MINUTE_MS;
const CAP = 400;

const EXCEPTION_SELECT = {
  select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true },
} as const;

export function summaryLine(s: { here: number; denominator: number; excused: number; late: number }): string {
  const parts = [`${s.here} of ${s.denominator} here`];
  if (s.excused > 0) parts.push(`${s.excused} excused`);
  if (s.late > 0) parts.push(`${s.late} late`);
  return parts.join(" · ");
}

// A sitting moved back into the future after it closed gets a fresh close-out.
async function resetRescheduledSittings(now: Date, failures: ReturnType<typeof jobFailures>): Promise<number> {
  const logs = await prisma.meetingReminderLog.findMany({
    where: { kind: "CheckInClose", sentAt: { gte: new Date(now.getTime() - RESET_LOOKBACK_MS) } },
    select: {
      scheduledMeetingId: true,
      occurrenceStart: true,
      userId: true,
      meeting: {
        select: {
          selectedAt: true,
          createdAt: true,
          durationMinutes: true,
          recurrenceRule: true,
          externalEventId: true,
          exceptions: EXCEPTION_SELECT,
        },
      },
    },
    take: CAP,
  });
  let reset = 0;
  for (const log of logs) {
    const occ = resolveOccurrence(log.meeting, log.meeting.exceptions, log.occurrenceStart);
    if (occ.originalStart.getTime() !== log.occurrenceStart.getTime()) continue;
    if (now.getTime() >= occ.end.getTime() + GRACE_MS) continue;
    try {
      const absents = await prisma.meetingAttendance.findMany({
        where: {
          scheduledMeetingId: log.scheduledMeetingId,
          occurrenceStart: log.occurrenceStart,
          status: "Absent",
          source: "System",
        },
        select: { userId: true },
      });
      for (const { userId } of absents) {
        await setAttendanceStatus({
          meetingId: log.scheduledMeetingId,
          occurrenceStart: log.occurrenceStart,
          userId,
          status: null,
          expectedStatus: "Absent",
          actorId: null,
          source: "System",
          now,
        });
      }
      await prisma.meetingReminderLog.deleteMany({
        where: {
          scheduledMeetingId: log.scheduledMeetingId,
          occurrenceStart: log.occurrenceStart,
          kind: { in: ["CheckInClose", "MarkedAbsent"] },
        },
      });
      reset += 1;
    } catch (err) {
      failures.record(`reset ${log.scheduledMeetingId}/${log.occurrenceStart.toISOString()}`, err);
    }
  }
  return reset;
}

export async function runMeetingCheckInCloseOut({ now, settings }: JobContext): Promise<JobResult> {
  const failures = jobFailures("meeting-check-in-close-out");
  const lookbackMs = settings.lookbackHours * 60 * MINUTE_MS;
  const reset = await resetRescheduledSittings(now, failures);

  const meetings = await listMeetingsWithOccurrenceIn({
    windowStart: new Date(now.getTime() - lookbackMs - GRACE_MS),
    windowEnd: now,
    where: { attendanceMode: "SelfCheckIn", selfCheckInSince: { not: null } },
    select: {
      id: true,
      title: true,
      organizerId: true,
      participantUserIds: true,
      optionalUserIds: true,
      selfCheckInSince: true,
      selectedAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      exceptions: EXCEPTION_SELECT,
    },
  });

  let work = 0;
  let closed = 0;
  let capped = false;
  for (const meeting of meetings) {
    if (work >= CAP) {
      capped = true;
      break;
    }
    const since = meeting.selfCheckInSince!.getTime();
    const due = expandOccurrences(
      meeting,
      meeting.exceptions,
      new Date(now.getTime() - lookbackMs - OVERRIDE_BAND_MS),
      new Date(now.getTime() + OVERRIDE_BAND_MS),
    ).filter((o) => {
      const closesAt = o.end.getTime() + GRACE_MS;
      return closesAt <= now.getTime() && closesAt > now.getTime() - lookbackMs && o.start.getTime() - GRACE_MS >= since;
    });

    for (const occ of due) {
      if (work >= CAP) {
        capped = true;
        break;
      }
      const claim: MeetingReminderClaim = {
        scheduledMeetingId: meeting.id,
        occurrenceStart: occ.originalStart,
        userId: meeting.organizerId,
        kind: "CheckInClose",
      };
      const done = await prisma.meetingReminderLog.findFirst({ where: claim, select: { id: true } });
      if (done) continue;
      try {
        const result = await closeSitting(meeting, occ, claim, now, failures);
        work += result.work;
        if (result.closed) closed += 1;
      } catch (err) {
        work += 1;
        failures.record(`close-out ${claimLabel(claim)}`, err);
      }
    }
  }

  return {
    items: closed + reset,
    ...failures.result(),
    ...(capped ? { note: `stopped at ${CAP} writes, the rest go next run` } : {}),
  };
}

async function closeSitting(
  meeting: {
    id: string;
    title: string;
    organizerId: string;
    participantUserIds: string[];
    optionalUserIds: string[];
  },
  occ: Occurrence,
  claim: MeetingReminderClaim,
  now: Date,
  failures: ReturnType<typeof jobFailures>,
): Promise<{ work: number; closed: boolean }> {
  let work = 0;
  let writeFailed = false;
  const before = await loadOccurrenceRoster(meeting.id, occ.originalStart);
  for (const userId of unmarkedRequired(meeting, before.rows, before.pendingUserIds)) {
    work += 1;
    try {
      const result = await setAttendanceStatus({
        meetingId: meeting.id,
        occurrenceStart: occ.originalStart,
        userId,
        status: "Absent",
        expectedStatus: null,
        actorId: null,
        source: "System",
        now,
      });
      if (result.kind !== "ok" && result.kind !== "conflict") {
        writeFailed = true;
        failures.record(`mark absent ${claimLabel({ ...claim, userId })}`, new Error(result.kind));
      }
    } catch (err) {
      writeFailed = true;
      failures.record(`mark absent ${claimLabel({ ...claim, userId })}`, err);
    }
  }
  if (writeFailed) return { work, closed: false };

  const after = await loadOccurrenceRoster(meeting.id, occ.originalStart);
  const optional = new Set(meeting.optionalUserIds);
  const systemAbsent = after.rows
    .filter((r) => r.status === "Absent" && r.source === "System" && !optional.has(r.userId))
    .map((r) => r.userId);
  const people = await loadPeople([meeting.organizerId, ...systemAbsent]);
  const organizer = people.get(meeting.organizerId);

  let noticeFailed = false;
  for (const userId of systemAbsent) {
    if (userId === meeting.organizerId) continue;
    work += 1;
    try {
      await sendMarkedAbsent({
        meeting,
        occ,
        member: people.get(userId),
        memberId: userId,
        organizer,
        copyKey: "meeting.marked_absent",
      });
    } catch (err) {
      noticeFailed = true;
      failures.record(`marked absent notice ${claimLabel({ ...claim, userId, kind: "MarkedAbsent" })}`, err);
    }
  }

  if (noticeFailed) return { work, closed: false };
  if (systemAbsent.length === 0) {
    await claimMeetingReminder(claim);
    return { work, closed: true };
  }

  const summary = summarize({
    rows: after.rows,
    invitedUserIds: invitedUserIds(meeting),
    optionalUserIds: meeting.optionalUserIds,
  });
  work += 1;
  await sendClaimed(claim, (dedupKey) =>
    notify({
      eventType: "meeting.check_in_closed",
      message: {
        vars: {
          itemTitle: meeting.title,
          count: String(systemAbsent.length),
          itemDetail: summaryLine(summary),
        },
        link: meetingOccurrenceHref(meeting.id, occ.originalStart.toISOString()),
        scheduledMeetingId: meeting.id,
        occurrenceStart: occ.originalStart,
        dedupKey,
      },
      recipients: [{ userId: meeting.organizerId }],
    }),
  );
  return { work, closed: true };
}
