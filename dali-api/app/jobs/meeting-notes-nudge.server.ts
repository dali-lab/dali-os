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
export const SCAN_PAGE = 500;
export const MAX_SCAN_PAGES = 4;
const CAP = 200;

function pageIdFromDocumentName(documentName: string): string | null {
  const [entity, id] = documentName.split(":");
  return entity === "doc" && id ? id : null;
}

type EligibleRecording = {
  id: string;
  updatedAt: Date;
  userId: string;
  documentName: string;
  scheduledMeetingId: string;
  occurrenceStart: Date;
  title: string;
  durationMinutes: number;
};

async function* eligibleRecordings(now: Date): AsyncGenerator<EligibleRecording | null> {
  let after = { updatedAt: new Date(now.getTime() - SEVEN_DAYS_MS), id: "" };
  for (let page = 0; page < MAX_SCAN_PAGES; page++) {
    const rows = await prisma.$queryRaw<EligibleRecording[]>`
      SELECT r."id", r."updatedAt", r."userId", r."documentName", r."scheduledMeetingId", r."occurrenceStart",
        m."title", m."durationMinutes"
      FROM "MeetingRecording" r
      JOIN "ScheduledMeeting" m ON m."id" = r."scheduledMeetingId"
      WHERE r."status" = 'Done' AND r."insertedAt" IS NULL AND r."occurrenceStart" IS NOT NULL
        AND (r."updatedAt", r."id") > (${after.updatedAt}::timestamp, ${after.id}::text)
        AND NOT EXISTS (
          SELECT 1 FROM "MeetingReminderLog" l
          WHERE l."scheduledMeetingId" = r."scheduledMeetingId" AND l."occurrenceStart" = r."occurrenceStart"
            AND l."userId" = r."userId" AND l."kind" = 'TranscriptReady'
        )
      ORDER BY r."updatedAt", r."id"
      LIMIT ${SCAN_PAGE + 1}`;
    const more = rows.length > SCAN_PAGE;
    const pageRows = more ? rows.slice(0, SCAN_PAGE) : rows;
    yield* pageRows;
    if (!more) return;
    after = pageRows[pageRows.length - 1];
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
    const occurrenceEnd = rec.occurrenceStart.getTime() + rec.durationMinutes * MINUTE_MS;
    if (now.getTime() - occurrenceEnd < delayMs) continue;

    const pageId = pageIdFromDocumentName(rec.documentName);
    if (!pageId) continue;

    const claim: MeetingReminderClaim = {
      scheduledMeetingId: rec.scheduledMeetingId,
      occurrenceStart: rec.occurrenceStart,
      userId: rec.userId,
      kind: "TranscriptReady",
    };
    const title = rec.title;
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
  if (scanLimited) notes.push(`checked the oldest ${SCAN_PAGE * MAX_SCAN_PAGES} waiting recordings only`);
  return { items: sent, ...failures.result(), ...(notes.length ? { note: notes.join("; ") } : {}) };
}
