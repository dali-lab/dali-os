// Backstop for recordings whose client never confirmed Stop cleanly, or
// whose transcription job never called back. See specs/meeting-transcription
// .md "Jobs" (a)(b)(c)(d), plus (e) deleting audio past its retention.

import { prisma } from "~/lib/db.server";
import {
  RETRY_PENDING_MARKER,
  applyResult,
  deleteRecordings,
  finalizeEmpty,
  startProcessing,
} from "~/calendar/lib/meeting-recording.server";
import { deletePrefix } from "~/lib/transcription/chunks.server";
import { SYSTEM } from "~/lib/events/actor";
import { jobFailures } from "~/lib/job-failures.server";
import type { JobContext, JobResult } from "~/jobs/registry";

const TAKE = 50;
const LAST_CHUNK_STALE_MS = 10 * 60_000;
const PROCESSING_TIMEOUT_MS = 30 * 60_000;
const PENDING_UNCLAIMED_MS = 30 * 60_000;
const STOPPED_UNFINISHED_MS = 30 * 60_000;
const AUDIO_RETENTION_MS = 24 * 60 * 60_000;

export async function runRecordingFinalizer({ now }: JobContext): Promise<JobResult> {
  const failures = jobFailures("recording-finalizer");
  let done = 0;

  const each = async <T extends { id: string }>(rows: T[], branch: string, handle: (rec: T) => Promise<unknown>) => {
    for (const rec of rows) {
      try {
        if ((await handle(rec)) !== false) done += 1;
      } catch (err) {
        failures.record(`${branch} ${rec.id}`, err);
      }
    }
  };

  const dispatch = async (rec: { id: string }): Promise<boolean> => {
    const outcome = await startProcessing(rec);
    if (outcome.status === "failed") throw new Error(outcome.error);
    return outcome.status === "dispatched";
  };

  // (a) lastChunkAt only moves on a real upload; a row that never got a chunk falls back to updatedAt.
  const abandoned = await prisma.meetingRecording.findMany({
    where: {
      status: "Recording",
      OR: [
        { lastChunkAt: { lt: new Date(now.getTime() - LAST_CHUNK_STALE_MS) } },
        { lastChunkAt: null, updatedAt: { lt: new Date(now.getTime() - LAST_CHUNK_STALE_MS) } },
      ],
    },
    take: TAKE,
  });
  await each(abandoned, "abandoned", (rec) => (rec.channels.length > 0 ? dispatch(rec) : finalizeEmpty(rec)));

  // (b) A dispatched job that never called back: retry once, fail on the second timeout.
  const stuck = await prisma.meetingRecording.findMany({
    where: { status: "Processing", updatedAt: { lt: new Date(now.getTime() - PROCESSING_TIMEOUT_MS) } },
    take: TAKE,
  });
  await each(stuck, "stuck", async (rec) => {
    if (rec.error === RETRY_PENDING_MARKER) {
      await applyResult(rec, { channels: {}, error: "Transcription timed out." });
      return;
    }
    const released = await prisma.meetingRecording.updateMany({
      where: { id: rec.id, status: "Processing" },
      data: { status: "Stopped", error: RETRY_PENDING_MARKER },
    });
    if (released.count === 0) return false;
    return dispatch(rec);
  });

  // (c) updatedAt, because Continue puts an old row back in Pending.
  const unclaimed = await prisma.meetingRecording.findMany({
    where: { status: "Pending", updatedAt: { lt: new Date(now.getTime() - PENDING_UNCLAIMED_MS) } },
    take: TAKE,
  });
  await each(unclaimed, "unclaimed", async (rec) => {
    if (rec.channels.length > 0) return dispatch(rec);
    await deletePrefix(rec.id);
    await deleteRecordings([rec], SYSTEM, { reason: "unclaimed" });
  });

  // (d) The owner pressed Stop but never pressed Transcribe or Discard.
  const stoppedUnfinished = await prisma.meetingRecording.findMany({
    where: { status: "Stopped", finalizedAt: null, updatedAt: { lt: new Date(now.getTime() - STOPPED_UNFINISHED_MS) } },
    take: TAKE,
  });
  await each(stoppedUnfinished, "stopped", (rec) => (rec.channels.length > 0 ? dispatch(rec) : finalizeEmpty(rec)));

  // (e) Finished recordings keep their audio for a day.
  const expiredAudio = await prisma.meetingRecording.findMany({
    where: { finalizedAt: { lt: new Date(now.getTime() - AUDIO_RETENTION_MS) }, audioDeletedAt: null },
    take: TAKE,
  });
  await each(expiredAudio, "expired audio", async (rec) => {
    await deletePrefix(rec.id);
    await prisma.meetingRecording.update({ where: { id: rec.id }, data: { audioDeletedAt: now } });
  });

  const counts = { abandoned, stuck, unclaimed, stoppedUnfinished, expiredAudio };
  const capped = Object.entries(counts).filter(([, rows]) => rows.length === TAKE).map(([name]) => name);
  const note = [
    Object.entries(counts).map(([name, rows]) => `${name}=${rows.length}`).join(" "),
    ...(capped.length ? [`${capped.join(", ")} hit the ${TAKE}-row limit, the rest go next run`] : []),
  ].join("; ");
  return { items: done, ...failures.result(), note };
}
