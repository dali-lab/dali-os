// Restyle broadcast: push the current pass design to passes ALREADY saved on
// members' phones, across both platforms. Run from the on-demand
// wallet-restyle-broadcast job (Admin → Jobs → "Run now").

import { getApiBaseUrl } from "~/lib/app-env";
import {
  walletGoogleConfigured,
  patchAllGoogleWalletObjects,
} from "~/wallet/lib/wallet-google.server";
import { walletAppleConfigured } from "~/wallet/lib/wallet-apple.server";
import { pushAllWalletPassUpdates, type WalletPushResult } from "~/wallet/lib/wallet-apns.server";

export type WalletBroadcastResult = {
  google: { configured: boolean; total: number; patched: number; skipped: number; failed: number; errors: string[] };
  apple: { configured: boolean; users: number } & WalletPushResult;
};

/**
 * PATCH every existing Google object in place and re-push every registered Apple
 * device so installed passes pick up the current design. Per-platform work is
 * skipped when that platform isn't configured. `commit=false` counts without
 * writing (dry run). Idempotent — patching is a no-op when the design already
 * matches, so this is always safe to re-run.
 */
export async function runWalletRestyleBroadcast(
  commit: boolean,
  origin: string = getApiBaseUrl(),
): Promise<WalletBroadcastResult> {
  const google = walletGoogleConfigured()
    ? { configured: true, ...(await patchAllGoogleWalletObjects(origin, commit)) }
    : { configured: false, total: 0, patched: 0, skipped: 0, failed: 0, errors: [] };

  const apple = walletAppleConfigured()
    ? { configured: true, ...(await pushAllWalletPassUpdates(commit)) }
    : { configured: false, users: 0, sent: 0, gone: 0, failures: [] };

  return { google, apple };
}
