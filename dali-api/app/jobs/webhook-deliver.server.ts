import type { JobContext, JobResult, JobSettingDef } from "~/jobs/registry";
import { DELIVERY_CONCURRENCY, pruneDeliveries, runDeliveryPass, webhookDeliverySkipReason } from "~/lib/webhooks/deliver.server";

export const WEBHOOK_DELIVER_SETTINGS: JobSettingDef[] = [
  { key: "maxPerRun", label: "Deliveries per run", unit: "deliveries", min: DELIVERY_CONCURRENCY, max: 2000, default: 200 },
  { key: "retentionDays", label: "Keep deliveries for", unit: "days", min: 1, max: 365, default: 30 },
];

export async function runWebhookDeliver({ now, settings }: JobContext): Promise<JobResult> {
  const skipped = webhookDeliverySkipReason();
  const delivered = skipped ? 0 : await runDeliveryPass({ maxPerRun: settings.maxPerRun });
  const pruned = await pruneDeliveries(now, settings.retentionDays);
  const notes = [skipped, pruned > 0 ? `pruned ${pruned}` : null].filter(Boolean);
  return { items: delivered, note: notes.length > 0 ? notes.join("; ") : undefined };
}
