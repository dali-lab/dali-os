// Post-meeting nudge: once a transcript is Done and hasn't been inserted
// into its note, tell the recorder once. See specs/meeting-notes-model.md
// "5. Post-meeting nudge".

import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { jobFailures } from "~/lib/job-failures.server";
import { claimLabel, sendClaimed, type MeetingReminderClaim } from "~/jobs/meeting-reminder-log.server";
import type { JobContext, JobResult } from "~/jobs/registry";

const MINUTE_MS = 60_000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
export const SCAN_PAGE = 500;
export const MAX_SCAN_PAGES = 4;
const CAP = 200;

function pageIdFromDocumentName(documentName: string): string | null {
  const [entity, id] = documentName.split(":");
  return entity === "doc" && id ? id : null;
}

const RECORDING_SELECT = {
  id: true,
  updatedAt: true,
  userId: true,
  documentName: true,
  scheduledMeetingId: true,
  occurrenceStart: true,
  scheduledMeeting: { select: { title: true, durationMinutes: true } },
} as const;

type EligibleRecording = Prisma.MeetingRecordingGetPayload<{ select: typeof RECORDING_SELECT }>;

async function* eligibleRecordings(now: Date): AsyncGenerator<EligibleRecording | null> {
  let after: { id: string; updatedAt: Date } | null = null;
  for (let page = 0; page < MAX_SCAN_PAGES; page++) {
    // Scoped to rows touched in the last week so a very old Done recording
    // (e.g. restored from a DB snapshot) never fires a stale nudge.
    const rows: EligibleRecording[] = await prisma.meetingRecording.findMany({
      where: {
        status: "Done",
        insertedAt: null,
        scheduledMeetingId: { not: null },
        occurrenceStart: { not: null },
        updatedAt: { gte: new Date(now.getTime() - SEVEN_DAYS_MS) },
        ...(after
          ? { OR: [{ updatedAt: { gt: after.updatedAt } }, { updatedAt: after.updatedAt, id: { gt: after.id } }] }
          : {}),
      },
      select: RECORDING_SELECT,
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      take: SCAN_PAGE,
    });
    yield* rows;
    if (rows.length < SCAN_PAGE) return;
    after = rows[rows.length - 1];
  }
  yield null;
}

export async function runMeetingNotesNudge({ now, settings }: JobContext): Promise<JobResult> {
  const delayMs = settings.delayMinutes * MINUTE_MS;
  const failures = jobFailures("meeting-notes-nudge");
  let sent = 0;
  let attempted = 0;
  let capped = false;
  let scanLimited = false;
  for await (const rec of eligibleRecordings(now)) {
    if (!rec) {
      scanLimited = true;
      break;
    }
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
  if (scanLimited) notes.push(`scanned the oldest ${SCAN_PAGE * MAX_SCAN_PAGES} recordings only`);
  return { items: sent, ...failures.result(), ...(notes.length ? { note: notes.join("; ") } : {}) };
}
