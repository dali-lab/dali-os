import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";
import { auditExpiredKeys, remindExpiringKeys } from "~/lib/api-key-expiry.server";
import { disableAccountsOfOffboardedMembers } from "~/lib/service-accounts.server";
import { disableWebhooksOfOffboardedMembers } from "~/lib/webhooks/subscriptions.server";

export async function runDeveloperAccessSweep({ now }: JobContext): Promise<JobResult> {
  const failures = jobFailures("developer-access-sweep");
  const reminded = await remindExpiringKeys(now, failures);
  const expired = await auditExpiredKeys(now, failures);
  const accounts = await disableAccountsOfOffboardedMembers(failures);
  const webhooks = await disableWebhooksOfOffboardedMembers();
  const items = reminded + expired + accounts + webhooks;
  return {
    items,
    ...failures.result(),
    note: items > 0 ? `${reminded} reminded, ${expired} expired, ${accounts} accounts and ${webhooks} webhooks turned off` : undefined,
  };
}
