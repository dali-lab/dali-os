import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { expandOccurrences } from "~/calendar/lib/meeting-occurrences";
import { reconcileBeforeSend } from "~/calendar/lib/google-reconcile.server";
import { listMeetingsWithOccurrenceIn } from "~/calendar/lib/due-meetings.server";
import { APPLICATION_TZ, formatInstantWithZoneLabel, resolveUserTimeZone } from "~/lib/timezone";
import { jobFailures } from "~/lib/job-failures.server";
import { meetingOccurrenceHref } from "~/calendar/lib/meeting-href";
import { claimLabel, sendClaimed, type MeetingReminderClaim } from "~/jobs/meeting-reminder-log.server";
import type { JobContext, JobResult } from "~/jobs/registry";

const MINUTE_MS = 60_000;
// Guard band for the expansion scan: overrides can move an occurrence's
// effective start well away from its original start, so expand wide and
// filter effective starts to [now, now+lead] after. 16h forward covers the
// max configurable lead (12h) plus override drift.
const BAND_BEFORE_MS = 60 * MINUTE_MS;
const BAND_AFTER_MS = 16 * 3_600_000;
const CAP = 200;

export async function runMeetingReminders({ now, settings }: JobContext): Promise<JobResult> {
  const leadMs = settings.leadMinutes * MINUTE_MS;
  const windowStart = new Date(now.getTime() - BAND_BEFORE_MS);
  const windowEnd = new Date(now.getTime() + BAND_AFTER_MS);
  const leadEnd = now.getTime() + leadMs;
  const meetings = await listMeetingsWithOccurrenceIn({
    windowStart,
    windowEnd,
    select: {
      id: true,
      title: true,
      organizerId: true,
      participantUserIds: true,
      optionalUserIds: true,
      selectedAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      exceptions: true,
      externalEventId: true,
    },
  });

  const failures = jobFailures("meeting-reminders");
  let sent = 0;
  let attempted = 0;
  let capped = false;
  for (const meeting of meetings) {
    if (attempted >= CAP) {
      capped = true;
      break;
    }
    let occurrences = expandOccurrences(
      meeting,
      meeting.exceptions,
      windowStart,
      windowEnd,
    ).filter((o) => o.start.getTime() >= now.getTime() && o.start.getTime() <= leadEnd);
    if (occurrences.length === 0) continue;

    if (meeting.externalEventId) {
      const claimed = await prisma.meetingReminderLog.count({
        where: { scheduledMeetingId: meeting.id, occurrenceStart: { in: occurrences.map((o) => o.originalStart) } },
      });
      const everyone = new Set([meeting.organizerId, ...meeting.participantUserIds]).size;
      if (claimed < everyone * occurrences.length && (await reconcileBeforeSend(meeting.id, true))) {
        const fresh = await prisma.scheduledMeeting.findUnique({
          where: { id: meeting.id },
          select: { status: true, selectedAt: true, durationMinutes: true, recurrenceRule: true, exceptions: true },
        });
        if (!fresh || fresh.status !== "Confirmed") continue;
        occurrences = expandOccurrences(fresh, fresh.exceptions, windowStart, windowEnd).filter(
          (o) => o.start.getTime() >= now.getTime() && o.start.getTime() <= leadEnd,
        );
        if (occurrences.length === 0) continue;
      }
    }

    // A Declined RSVP (on the invite notification) mutes reminders for that
    // person; flipping back to Accepted/Tentative un-mutes.
    const declinedRows = await prisma.notification.findMany({
      where: { scheduledMeetingId: meeting.id, rsvp: "Declined" },
      select: { recipientUserId: true },
    });
    const declined = new Set(declinedRows.map((r) => r.recipientUserId));

    // Resolve each recipient's display zone once so the reminder body reads in
    // their own local time (with a zone label), not a hardcoded ET.
    const recipientIds = Array.from(
      new Set([meeting.organizerId, ...meeting.participantUserIds]),
    );
    const tzRows = await prisma.user.findMany({
      where: { id: { in: recipientIds } },
      select: { id: true, timeZone: true },
    });
    const tzByUser = new Map(tzRows.map((r) => [r.id, resolveUserTimeZone(r)]));

    const optional = new Set(meeting.optionalUserIds);
    for (const occ of occurrences) {
      const recipients = new Set([meeting.organizerId, ...meeting.participantUserIds]);
      for (const userId of recipients) {
        if (declined.has(userId) || (optional.has(userId) && userId !== meeting.organizerId)) continue;
        if (attempted >= CAP) {
          capped = true;
          break;
        }
        const claim: MeetingReminderClaim = {
          scheduledMeetingId: meeting.id,
          occurrenceStart: occ.originalStart,
          userId,
          kind: "Reminder",
        };
        try {
          const outcome = await sendClaimed(claim, (dedupKey) =>
            notify({
              eventType: "meeting.reminder",
              message: {
                kind: "MeetingReminder",
                vars: {
                  itemTitle: meeting.title,
                  when: formatInstantWithZoneLabel(occ.start, tzByUser.get(userId) ?? APPLICATION_TZ),
                },
                link: `/calendar?meeting=${meeting.id}`,
                ...(userId === meeting.organizerId
                  ? {}
                  : {
                      secondaryLink: {
                        label: "Can’t make it",
                        href: meetingOccurrenceHref(meeting.id, occ.originalStart.toISOString()),
                      },
                    }),
                scheduledMeetingId: meeting.id,
                dueAt: occ.start,
                dedupKey,
              },
              recipients: [{ userId }],
            }),
          );
          if (outcome === "taken") continue;
          attempted += 1;
          if (outcome === "sent") sent += 1;
        } catch (err) {
          attempted += 1;
          failures.record(`reminder ${claimLabel(claim)}`, err);
        }
      }
    }
  }

  return {
    items: sent,
    ...failures.result(),
    ...(capped ? { note: `stopped at ${CAP} reminders, the rest go next run` } : {}),
  };
}
