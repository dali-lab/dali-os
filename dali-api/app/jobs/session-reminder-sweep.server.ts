import { prisma } from "~/lib/db.server";
import { notifySessionReminder } from "~/education/lib/notifications.server";
import { jobFailures } from "~/lib/job-failures.server";
import type { JobContext, JobResult } from "~/jobs/registry";

const HOUR_MS = 3_600_000;
const BATCH = 50;

export async function runSessionReminderSweep({ now, settings }: JobContext): Promise<JobResult> {
  const sessions = await prisma.educationSession.findMany({
    where: {
      reminderSentAt: null,
      datetime: {
        gt: now,
        lte: new Date(now.getTime() + settings.leadHours * HOUR_MS),
      },
      offering: { status: "Published", closedOutAt: null },
    },
    select: {
      id: true,
      sequence: true,
      title: true,
      datetime: true,
      location: true,
      offeringId: true,
      offering: { select: { title: true } },
    },
    take: BATCH,
  });

  const failures = jobFailures("session-reminder-sweep");
  let sent = 0;
  let empty = 0;
  for (const session of sessions) {
    try {
      const { recipients } = await notifySessionReminder({
        sessionId: session.id,
        offeringId: session.offeringId,
        offeringTitle: session.offering.title,
        sequence: session.sequence,
        sessionTitle: session.title,
        datetime: session.datetime,
        location: session.location,
      });
      await prisma.educationSession.update({
        where: { id: session.id },
        data: { reminderSentAt: now },
      });
      if (recipients > 0) sent += 1;
      else empty += 1;
    } catch (err) {
      failures.record(`session ${session.id}`, err);
    }
  }

  const notes: string[] = [];
  if (empty > 0) notes.push(`${empty} session(s) had no enrolled students`);
  if (sessions.length === BATCH) notes.push(`stopped at ${BATCH} sessions, the rest go next run`);
  return { items: sent, ...failures.result(), ...(notes.length ? { note: notes.join("; ") } : {}) };
}
