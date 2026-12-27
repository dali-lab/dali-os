import { prisma } from "~/lib/db.server";
import { requestSessionFeedback } from "~/education/lib/feedback.server";
import { jobFailures } from "~/lib/job-failures.server";
import type { JobContext, JobResult } from "~/jobs/registry";

const HOUR_MS = 3_600_000;
const BATCH = 50;

export async function runSessionFeedbackSweep({ now, settings }: JobContext): Promise<JobResult> {
  const sessions = await prisma.educationSession.findMany({
    where: {
      feedbackRequestedAt: null,
      datetime: {
        lte: new Date(now.getTime() - settings.graceHours * HOUR_MS),
        gte: new Date(now.getTime() - settings.lookbackDays * 24 * HOUR_MS),
      },
      offering: { status: "Published", closedOutAt: null },
    },
    select: {
      id: true,
      offeringId: true,
      attendances: {
        where: { status: "Present" },
        select: { application: { select: { applicantUserId: true } } },
      },
    },
    take: BATCH,
  });

  const failures = jobFailures("session-feedback-sweep");
  let asked = 0;
  let noForm = 0;
  let nobody = 0;
  for (const session of sessions) {
    try {
      let userIds = session.attendances.map((a) => a.application.applicantUserId);
      if (userIds.length === 0) {
        const enrollees = await prisma.educationApplication.findMany({
          where: { offeringId: session.offeringId, status: "Approved" },
          select: { applicantUserId: true },
        });
        userIds = enrollees.map((e) => e.applicantUserId);
      }
      if (userIds.length === 0) {
        nobody += 1;
        continue;
      }

      const outcome = await requestSessionFeedback({
        offeringId: session.offeringId,
        sessionId: session.id,
        presentUserIds: userIds,
      });
      if (outcome.status === "no-form") noForm += 1;
      if (outcome.status !== "done") continue;
      asked += outcome.asked;
      for (const f of outcome.failures) failures.record(`session ${session.id} user ${f.userId}`, f.error);
    } catch (err) {
      failures.record(`session ${session.id}`, err);
    }
  }

  const notes: string[] = [];
  if (noForm > 0) notes.push(`${noForm} session(s) have no published feedback form`);
  if (nobody > 0) notes.push(`${nobody} session(s) have nobody to ask`);
  if (sessions.length === BATCH) notes.push(`stopped at ${BATCH} sessions, the rest go next run`);
  return { items: asked, ...failures.result(), ...(notes.length ? { note: notes.join("; ") } : {}) };
}
