// Post-meeting nudge: once a transcript is Done and hasn't been inserted
// into its note, tell the recorder once. See specs/meeting-notes-model.md
// "5. Post-meeting nudge".

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { jobFailures } from "~/lib/job-failures.server";
import { claimLabel, sendClaimed, type MeetingReminderClaim } from "~/jobs/meeting-reminder-log.server";
import type { JobContext, JobResult } from "~/jobs/registry";

const MINUTE_MS = 60_000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const SCAN_TAKE = 500;
const CAP = 200;

function pageIdFromDocumentName(documentName: string): string | null {
  const [entity, id] = documentName.split(":");
  return entity === "doc" && id ? id : null;
}

export async function runMeetingNotesNudge({ now, settings }: JobContext): Promise<JobResult> {
  const delayMs = settings.delayMinutes * MINUTE_MS;

  // Scoped to rows touched in the last week so a very old Done recording
  // (e.g. restored from a DB snapshot) never fires a stale nudge.
  const recordings = await prisma.meetingRecording.findMany({
    where: {
      status: "Done",
      insertedAt: null,
      scheduledMeetingId: { not: null },
      occurrenceStart: { not: null },
      updatedAt: { gte: new Date(now.getTime() - SEVEN_DAYS_MS) },
    },
    select: {
      id: true,
      userId: true,
      documentName: true,
      scheduledMeetingId: true,
      occurrenceStart: true,
      scheduledMeeting: { select: { title: true, durationMinutes: true } },
    },
    take: SCAN_TAKE,
  });

  const failures = jobFailures("meeting-notes-nudge");
  let sent = 0;
  let attempted = 0;
  let capped = false;
  for (const rec of recordings) {
    if (attempted >= CAP) {
      capped = true;
      break;
    }
    // No meeting link (ad-hoc recording) — nothing to nudge about yet.
    if (!rec.scheduledMeetingId || !rec.occurrenceStart || !rec.scheduledMeeting) continue;

    const occurrenceEnd = rec.occurrenceStart.getTime() + rec.scheduledMeeting.durationMinutes * MINUTE_MS;
    if (now.getTime() - occurrenceEnd < delayMs) continue;

    const pageId = pageIdFromDocumentName(rec.documentName);
    if (!pageId) continue;

    const claim: MeetingReminderClaim = {
      scheduledMeetingId: rec.scheduledMeetingId,
      occurrenceStart: rec.occurrenceStart,
      userId: rec.userId,
      kind: "TranscriptReady",
    };
    const title = rec.scheduledMeeting.title;
    try {
      const outcome = await sendClaimed(claim, (dedupKey) =>
        notify({
          eventType: "meeting.transcript_ready",
          message: {
            vars: { itemTitle: title },
            link: `/documents/${pageId}?transcript=${rec.id}`,
            scheduledMeetingId: claim.scheduledMeetingId,
            occurrenceStart: claim.occurrenceStart,
            dedupKey,
          },
          recipients: [{ userId: rec.userId }],
        }),
      );
      if (outcome === "taken") continue;
      attempted += 1;
      if (outcome === "sent") sent += 1;
    } catch (err) {
      attempted += 1;
      failures.record(`transcript nudge ${rec.id} (${claimLabel(claim)})`, err);
    }
  }

  const notes: string[] = [];
  if (capped) notes.push(`stopped at ${CAP} nudges, the rest go next run`);
  if (recordings.length === SCAN_TAKE) notes.push(`scanned the first ${SCAN_TAKE} recordings only`);
  return { items: sent, ...failures.result(), ...(notes.length ? { note: notes.join("; ") } : {}) };
}
