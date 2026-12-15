import { prisma } from "~/lib/db.server";
import {
  notifyDelivered,
  notifyPartners,
  requirePartnerNotifyRecipients,
} from "~/partners/lib/partner-notify.server";
import { OPEN_STAGES } from "~/partners/lib/partner-application";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";

const CAP = 200;

export async function runPartnerNextStepReminders({ now }: JobContext): Promise<JobResult> {
  const tomorrowUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );

  const candidates = await prisma.partnerApplication.findMany({
    where: {
      stage: { in: [...OPEN_STAGES] },
      nextStepDueAt: { not: null, lt: tomorrowUtc },
    },
    select: { id: true, title: true, nextStep: true, nextStepDueAt: true },
    orderBy: { nextStepDueAt: "asc" },
    take: CAP,
  });

  const due = candidates.flatMap(({ nextStepDueAt, ...app }) => (nextStepDueAt ? [{ ...app, nextStepDueAt }] : []));
  if (due.length === 0) return { items: 0 };
  const recipientUserIds = await requirePartnerNotifyRecipients();

  const failures = jobFailures("partner-next-step-reminders");
  let notified = 0;
  for (const app of due) {
    try {
      const res = await notifyPartners({
        eventType: "partner.next_step_due",
        title: `Next step due: "${app.title}"`,
        // "" not null: notify() swaps a nullish body for the template's.
        body: app.nextStep ?? "",
        link: `/core/partners?application=${app.id}`,
        dedupKey: `partner-next-step:${app.id}:${app.nextStepDueAt.toISOString()}`,
        recipientUserIds,
      });
      if (notifyDelivered(res)) notified += 1;
    } catch (err) {
      failures.record(`application ${app.id}`, err);
    }
  }

  return { items: notified, ...failures.result() };
}
