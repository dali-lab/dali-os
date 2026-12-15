import { notify } from "~/lib/notify.server";
import { partnerNotifyRecipients } from "~/partners/lib/partner-notify.server";
import { quotaAlerts, type QuotaAlert } from "./console-model";
import { loadFleet } from "./dashboard.server";
import { databaseLabel } from "./infra-view";

export function quotaDedupKey(a: Pick<QuotaAlert, "neonProjectId" | "threshold">, now: Date): string {
  return `infra-quota:${a.neonProjectId}:${now.toISOString().slice(0, 7)}:${a.threshold}`;
}

export function quotaMessage(a: QuotaAlert): { itemTitle: string; itemDetail: string } {
  const what = a.detail.kind === "compute" ? "compute" : "transfer";
  const unit = a.detail.kind === "compute" ? "CU-hours" : "GB";
  return {
    itemTitle: `${databaseLabel(a.databaseName)} is at ${a.threshold}% of its ${what} limit`,
    itemDetail: `${a.projectName} has used ${a.detail.used.toLocaleString()} of ${a.detail.limit.toLocaleString()} ${unit} this month. Raising the limit before it is reached keeps the database running.`,
  };
}

/** Tells Core once per billing month when a database passes 75% and again at 90% of a limit. */
export async function notifyQuotaThresholds(now: Date): Promise<number> {
  const { projects } = await loadFleet();
  const alerts = quotaAlerts(projects);
  if (alerts.length === 0) return 0;
  const recipients = (await partnerNotifyRecipients()).map((userId) => ({ userId }));
  if (recipients.length === 0) return 0;
  let sent = 0;
  for (const a of alerts) {
    const vars = quotaMessage(a);
    const res = await notify({
      eventType: "infra.quota_threshold",
      message: { vars, link: `/projects/${a.projectId}/infrastructure`, dedupKey: quotaDedupKey(a, now) },
      recipients,
    });
    if (res.inApp > 0) sent++;
  }
  return sent;
}
