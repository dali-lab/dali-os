// Applicant-facing, so delivery stays on hiring's direct email pipeline
// (interview-emails.ts), outside the member preference layer.

import type { NotificationType } from "~/generated/prisma/enums";
import { prisma } from "~/lib/db.server";
import { sendInterviewReminderEmails } from "~/hiring/lib/interview-emails";
import { jobFailures } from "~/lib/job-failures.server";
import type { JobContext, JobResult } from "~/jobs/registry";

const HOUR_MS = 60 * 60_000;
const KIND = "HourBefore" as const;

const SLOT_LABEL: Partial<Record<NotificationType, string>> = {
  InterviewReminderApplicant: "applicant reminder",
  InterviewReminderInterviewer: "interviewer reminder",
};

export async function runInterviewReminders({ now }: JobContext): Promise<JobResult> {
  const upcoming = await prisma.interview.findMany({
    where: {
      status: "Scheduled",
      startTime: { gt: now, lte: new Date(now.getTime() + HOUR_MS) },
    },
    select: { id: true },
  });

  const failures = jobFailures("interview-reminders");
  const missing = new Set<string>();
  let sent = 0;
  for (const interview of upcoming) {
    try {
      await prisma.interviewReminderLog.create({
        data: { interviewId: interview.id, kind: KIND },
      });
    } catch (err) {
      if ((err as { code?: string }).code === "P2002") continue;
      throw err;
    }
    try {
      const outcome = await sendInterviewReminderEmails(interview.id);
      sent += outcome.enqueued;
      for (const slot of outcome.missingSlots) missing.add(SLOT_LABEL[slot] ?? slot);
    } catch (err) {
      failures.record(`interview ${interview.id}`, err);
      await prisma.interviewReminderLog
        .deleteMany({ where: { interviewId: interview.id, kind: KIND } })
        .catch((releaseErr) => console.error(`[jobs] interview-reminders could not release ${interview.id}:`, releaseErr));
    }
  }

  return {
    items: sent,
    ...failures.result(),
    ...(missing.size ? { note: `No hiring email set for the ${[...missing].join(" and ")}` } : {}),
  };
}
