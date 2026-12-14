import type { JobContext, JobResult, JobSettingDef } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";
import { getAppEnv } from "~/lib/app-env";
import { DELIVERY_CONCURRENCY, pruneDeliveries, runDeliveryPass, webhookDeliverySkipReason } from "~/lib/webhooks/deliver.server";

export const WEBHOOK_DELIVER_SETTINGS: JobSettingDef[] = [
  { key: "maxPerRun", label: "Deliveries per run", unit: "deliveries", min: DELIVERY_CONCURRENCY, max: 2000, default: 200 },
  { key: "retentionDays", label: "Keep deliveries for", unit: "days", min: 1, max: 365, default: 30 },
];

export async function runWebhookDeliver({ now, settings }: JobContext): Promise<JobResult> {
  const skipped = webhookDeliverySkipReason();
  if (skipped && getAppEnv() === "prod") throw new Error(skipped);
  const failures = jobFailures("webhook-deliver");
  const tally = skipped
    ? null
    : await runDeliveryPass({ maxPerRun: settings.maxPerRun, failures });
  const pruned = await pruneDeliveries(now, settings.retentionDays);
  const notes = [
    skipped,
    tally && tally.receiverFailed > 0 ? `${tally.receiverFailed} failed at the receiver` : null,
    tally && tally.gaveUp > 0 ? `${tally.gaveUp} gave up` : null,
    tally && tally.claimed >= settings.maxPerRun ? `stopped at ${settings.maxPerRun}; the rest run next time` : null,
    pruned > 0 ? `pruned ${pruned}` : null,
  ].filter(Boolean);
  return {
    items: tally?.delivered ?? 0,
    ...failures.result(),
    note: notes.length > 0 ? notes.join("; ") : undefined,
  };
}
