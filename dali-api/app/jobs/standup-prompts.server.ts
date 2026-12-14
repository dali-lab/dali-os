// Weekday standup prompt in each Active project's Slack channel. Rides the
// digest wall-clock gate (once per day at sendHourEt, lastSuccessAt as the
// posted-today cursor) plus a weekend skip; channel posts are prod-gated
// like every unattended Slack send.

import { prisma } from "~/lib/db.server";
import { slackConfigured } from "~/slack/lib/slack-client";
import { shouldRunDigest, weekdayInZone } from "~/lib/notification-digest.server";
import { slackSendAllowed } from "~/slack/lib/send-gate";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";
import { getAppEnv } from "~/lib/app-env";

const PROMPT =
  ":sunny: Standup time! What did you get done yesterday, what's up next, and is anything blocking you?";

export async function runStandupPrompts({
  now,
  lastSuccessAt,
  settings,
}: JobContext): Promise<JobResult> {
  const weekday = weekdayInZone(now);
  if (weekday === 0 || weekday === 6) {
    return { items: 0, note: "weekend — skipped" };
  }
  if (!shouldRunDigest("Daily", lastSuccessAt, now, { sendHourEt: settings.sendHourEt })) {
    return { items: 0, note: "outside send window" };
  }
  if (!slackConfigured()) {
    if (getAppEnv() === "prod") throw new Error("SLACK_BOT_TOKEN is not set");
    return { items: 0, note: "slack not configured" };
  }
  if (!slackSendAllowed()) {
    return { items: 0, note: "not prod" };
  }

  const projects = await prisma.project.findMany({
    where: { status: "Active", slackChannelId: { not: null } },
    select: { id: true, slackChannelId: true },
  });

  const utcDay = new Date(now).toISOString().slice(0, 10);
  const failures = jobFailures("standup-prompts");
  const ids: Array<string | null> = [];
  for (const project of projects) {
    try {
      const { id } = await enqueueOutbound({
        channel: "slack_channel",
        target: project.slackChannelId!,
        slackText: PROMPT,
        dedupKey: `slack.standup:${project.id}:${utcDay}`,
        eventType: "standup",
      });
      ids.push(id);
    } catch (err) {
      failures.record(`project ${project.id}`, err);
    }
  }
  await drainNow(ids);
  return { items: ids.filter(Boolean).length, ...failures.result() };
}
