// Fills User.slackUserId for members and provisioned hires who joined the
// workspace after their provisioning step ran; nothing else re-checks them.

import { prisma } from "~/lib/db.server";
import { syncSlackUserId } from "~/slack/lib/slack-sync.server";
import { slackConfigured } from "~/slack/lib/slack-client";
import { getAppEnv } from "~/lib/app-env";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";

export async function runSlackIdentitySync(ctx: JobContext): Promise<JobResult> {
  if (!slackConfigured()) {
    if (getAppEnv() === "prod") throw new Error("SLACK_BOT_TOKEN is not set");
    return { items: 0, note: "SLACK_BOT_TOKEN not set, skipped" };
  }
  const max = ctx.settings.maxApiPerRun ?? 200;

  const candidates = await prisma.user.findMany({
    where: {
      slackUserId: null,
      OR: [{ daliMember: { isNot: null } }, { daliEmail: { not: null } }],
      NOT: {
        daliEmail: null,
        dartmouthEmail: null,
        personalEmail: null,
      },
    },
    orderBy: { createdAt: "desc" },
    take: max,
    select: { id: true },
  });

  const failures = jobFailures("slack-identity-sync");
  let resolved = 0;
  for (const c of candidates) {
    try {
      const res = await syncSlackUserId(c.id, { throwOnLookupError: true });
      if (res.slackUserId) resolved += 1;
    } catch (err) {
      failures.record(`user ${c.id}`, err);
    }
  }

  const checked = candidates.length - failures.count;
  return {
    items: checked,
    ...failures.result(),
    note: `${checked} checked, ${resolved} newly linked${
      candidates.length === max ? " (hit the per-run cap)" : ""
    }`,
  };
}
