// Run-now only (disabled on a schedule): rolls a wallet-pass design change out to
// passes already on members' phones. Patching an unchanged pass is a no-op.

import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";
import { runWalletRestyleBroadcast } from "~/wallet/lib/wallet-broadcast.server";
import { walletGoogleConfigured } from "~/wallet/lib/wallet-google.server";
import { walletAppleConfigured } from "~/wallet/lib/wallet-apple.server";

const MAX_SAMPLES = 5;
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

export async function runWalletRestyleBroadcastJob(_ctx: JobContext): Promise<JobResult> {
  if (!walletGoogleConfigured() && !walletAppleConfigured()) {
    throw new Error("Neither Google Wallet nor Apple Wallet is configured");
  }

  const { google, apple } = await runWalletRestyleBroadcast(true);

  const failures = jobFailures("wallet-restyle-broadcast");
  for (const f of apple.failures) failures.record(f.label, f.error);
  const appleResult = failures.result();

  const parts: string[] = [];
  if (google.configured) parts.push(`google ${google.patched}/${google.total} patched`);
  if (apple.configured) parts.push(`apple ${count(apple.sent, "device")} re-pushed for ${count(apple.users, "member")}, ${apple.gone} gone`);
  return {
    items: google.patched + apple.sent,
    failed: google.failed + appleResult.failed,
    errors: [...google.errors, ...appleResult.errors].slice(0, MAX_SAMPLES),
    note: parts.join(", "),
  };
}
