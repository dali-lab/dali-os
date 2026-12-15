// "Record this meeting?" notification: one minute (configurable) before a
// Confirmed occurrence starts, offered to its ORGANIZER only — see
// specs/meeting-transcription.md "Record this meeting? prompt" (1). The
// in-page banner and the desktop one-tap surface are separate; this job only
// owns the bell/desktop-banner/Slack notification.

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { expandOccurrences, noteForOccurrence, rruleUntilBasic } from "~/calendar/lib/meeting-occurrences";
import { reconcileBeforeSend } from "~/calendar/lib/google-reconcile.server";
import { listMeetingsWithOccurrenceIn } from "~/calendar/lib/due-meetings.server";
import { meetingOccurrenceHref } from "~/calendar/lib/meeting-href";
import { isGoogleEventCancelled } from "~/calendar/lib/google-calendar.server";
import { jobFailures } from "~/lib/job-failures.server";
import { claimLabel, sendClaimed, type MeetingReminderClaim } from "~/jobs/meeting-reminder-log.server";
import type { JobContext, JobResult } from "~/jobs/registry";

const MINUTE_MS = 60_000;
// Guard band for the expansion scan, same reasoning as meeting-reminders: an
// override can move an occurrence's effective start well away from its
// original start, so expand wide and filter effective starts to
// [now, now+lead] after. The configurable lead tops out at 10 minutes, so the
// band is much narrower than meeting-reminders' (whose lead goes to 12h).
const BAND_BEFORE_MS = 15 * MINUTE_MS;
const BAND_AFTER_MS = 60 * MINUTE_MS;
const CAP = 200;

type GoogleBacked = {
  id: string;
  recurrenceRule: string | null;
  externalEventId: string | null;
  organizerCalendarLinkId: string | null;
  organizerCalendarId: string | null;
};

// A meeting tracked from Google is cancelled on Google, not in DALI, and so is
// an occurrence someone deletes straight from Google Calendar: the row still
// reads Confirmed with no exception. A Google error fails open, since a stray
// prompt beats a missed recording.
async function cancelledOnGoogle(meeting: GoogleBacked, originalStart: Date): Promise<boolean> {
  if (!meeting.externalEventId || !meeting.organizerCalendarLinkId) return false;
  const eventId = meeting.recurrenceRule
    ? `${meeting.externalEventId}_${rruleUntilBasic(originalStart)}`
    : meeting.externalEventId;
  try {
    return await isGoogleEventCancelled({
      linkId: meeting.organizerCalendarLinkId,
      calendarId: meeting.organizerCalendarId ?? undefined,
      eventId,
    });
  } catch (err) {
    console.error(`[jobs] record prompt ${meeting.id}: Google status check failed`, err);
    return false;
  }
}

export async function runMeetingRecordPrompts({ now, settings }: JobContext): Promise<JobResult> {
  const leadMs = settings.leadMinutes * MINUTE_MS;
  const windowStart = new Date(now.getTime() - BAND_BEFORE_MS);
  const windowEnd = new Date(now.getTime() + BAND_AFTER_MS);
  const leadEnd = now.getTime() + leadMs;
  const meetings = await listMeetingsWithOccurrenceIn({
    windowStart,
    windowEnd,
    where: { recordPrompt: true },
    select: {
      id: true,
      title: true,
      organizerId: true,
      selectedAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      exceptions: true,
      meetingType: true,
      meetingUrl: true,
      externalEventId: true,
      organizerCalendarLinkId: true,
      organizerCalendarId: true,
      notePages: { select: { id: true, meetingOccurrenceStart: true } },
      project: { select: { recordingPolicy: true } },
    },
  });

  const failures = jobFailures("meeting-record-prompts");
  let sent = 0;
  let attempted = 0;
  let capped = false;
  for (const meeting of meetings) {
    if (attempted >= CAP) {
      capped = true;
      break;
    }
    if (meeting.project?.recordingPolicy === "Disabled") continue;
    // Nothing to record into: a meeting with no type and no existing note
    // can't resolve one here (attachMeetingNote needs an interactive type
    // pick), so there's no reasonable "Record" destination to offer yet.
    if (!meeting.meetingType && meeting.notePages.length === 0) continue;

    let occurrences = expandOccurrences(
      meeting,
      meeting.exceptions,
      windowStart,
      windowEnd,
    ).filter((o) => o.start.getTime() >= now.getTime() && o.start.getTime() <= leadEnd);
    if (occurrences.length === 0) continue;

    if (meeting.externalEventId) {
      const claimed = await prisma.meetingReminderLog.count({
        where: {
          scheduledMeetingId: meeting.id,
          kind: "RecordPrompt",
          occurrenceStart: { in: occurrences.map((o) => o.originalStart) },
        },
      });
      if (claimed < occurrences.length && (await reconcileBeforeSend(meeting.id, true))) {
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

    for (const occ of occurrences) {
      if (attempted >= CAP) {
        capped = true;
        break;
      }

      const existingRecording = await prisma.meetingRecording.findFirst({
        where: {
          scheduledMeetingId: meeting.id,
          occurrenceStart: occ.originalStart,
          status: { notIn: ["Failed"] },
        },
        select: { id: true },
      });
      if (existingRecording) continue;
      if (await cancelledOnGoogle(meeting, occ.originalStart)) continue;

      const notePageId = noteForOccurrence(meeting.notePages, occ.originalStart)?.id ?? null;
      const link = notePageId
        ? `/documents/${notePageId}?record=1`
        : meetingOccurrenceHref(meeting.id, occ.originalStart.toISOString());
      const claim: MeetingReminderClaim = {
        scheduledMeetingId: meeting.id,
        occurrenceStart: occ.originalStart,
        userId: meeting.organizerId,
        kind: "RecordPrompt",
      };

      try {
        const outcome = await sendClaimed(claim, (dedupKey) =>
          notify({
            eventType: "meeting.record_prompt",
            message: {
              vars: { itemTitle: meeting.title },
              link,
              scheduledMeetingId: meeting.id,
              occurrenceStart: occ.originalStart,
              dedupKey,
            },
            recipients: [{ userId: meeting.organizerId }],
          }),
        );
        if (outcome === "taken") continue;
        attempted += 1;
        if (outcome === "sent") sent += 1;
      } catch (err) {
        attempted += 1;
        failures.record(`record prompt ${claimLabel(claim)}`, err);
      }
    }
  }

  return {
    items: sent,
    ...failures.result(),
    ...(capped ? { note: `stopped at ${CAP} prompts, the rest go next run` } : {}),
  };
}
