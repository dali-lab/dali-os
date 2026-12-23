import { prisma } from "~/lib/db.server";
import { sendExtensionNoticeIfDue } from "~/hiring/lib/extension-notice";
import { jobFailures } from "~/lib/job-failures.server";
import type { JobContext, JobResult } from "~/jobs/registry";

export async function runExtensionNotices({ now }: JobContext): Promise<JobResult> {
  const due = await prisma.applicationCycle.findMany({
    where: {
      extensionNoticeSentAt: null,
      originalCloseDate: { lt: now },
      closeDate: { gt: now },
    },
    select: { id: true, name: true },
  });

  const failures = jobFailures("extension-notices");
  const noTemplate: string[] = [];
  let sent = 0;
  for (const cycle of due) {
    let res;
    try {
      res = await sendExtensionNoticeIfDue(cycle.id);
    } catch (err) {
      failures.record(`cycle ${cycle.id}`, err);
      continue;
    }
    if (res.outcome === "preflight_skipped") {
      if (res.missing === "gmail") {
        throw new Error("The applications Gmail account is not connected, so extension notices can't be sent");
      }
      noTemplate.push(cycle.name);
    } else if (res.outcome === "sent") {
      sent += res.succeeded;
      if (res.failed > 0) {
        failures.record(`cycle ${cycle.id}`, new Error(`${res.failed} of ${res.attempted} extension notices could not be queued`));
      }
    }
  }

  return {
    items: sent,
    ...failures.result(),
    ...(noTemplate.length ? { note: `No extension notice email set for ${noTemplate.join(", ")}` } : {}),
  };
}
