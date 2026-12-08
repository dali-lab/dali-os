import type { JobContext, JobResult } from "~/jobs/registry";
import { auditExpiredKeys, remindExpiringKeys } from "~/lib/api-key-expiry.server";
import { disableAccountsOfOffboardedMembers } from "~/lib/service-accounts.server";
import { disableWebhooksOfOffboardedMembers } from "~/lib/webhooks/subscriptions.server";

export async function runDeveloperAccessSweep({ now }: JobContext): Promise<JobResult> {
  const reminded = await remindExpiringKeys(now);
  const expired = await auditExpiredKeys(now);
  const accounts = await disableAccountsOfOffboardedMembers();
  const webhooks = await disableWebhooksOfOffboardedMembers();
  const items = reminded + expired + accounts + webhooks;
  return {
    items,
    note: items > 0 ? `${reminded} reminded, ${expired} expired, ${accounts} accounts and ${webhooks} webhooks turned off` : undefined,
  };
}
