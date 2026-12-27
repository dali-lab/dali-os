// APNs push notifications for Apple Wallet pass updates.
//
// When a member's pass barcode changes (e.g. after rotateWalletSecret), we push
// an APNs notification to every device that has the pass registered. The device
// then polls our PassKit web service to fetch the fresh pass. This is the
// "silent update" flow Apple's PassKit web service spec prescribes.
//
// Auth: APNs accepts TLS mutual auth (cert + key) as an alternative to JWT
// tokens — we reuse the SAME Pass Type ID cert already used to sign .pkpass
// files, so no new credential is needed.

import http2 from "node:http2";
import { prisma } from "~/lib/db.server";
import { walletAppleConfigured } from "~/wallet/lib/wallet-apple.server";

// APNs host: prod by default. Point at the sandbox host during development
// by setting APPLE_PASS_APNS_HOST=https://api.sandbox.push.apple.com.
function walletApnsHost(): string {
  return process.env.APPLE_PASS_APNS_HOST ?? "https://api.push.apple.com";
}

export type WalletPushFailure = { label: string; error: unknown };
export type WalletPushResult = { sent: number; gone: number; failures: WalletPushFailure[] };

const nothingPushed = (): WalletPushResult => ({ sent: 0, gone: 0, failures: [] });

/**
 * Bump the pass-update tag and ping every device that has this member's pass so
 * it re-fetches the pass. Push failures come back in the result, never thrown.
 */
export async function pushWalletPassUpdate(userId: string): Promise<WalletPushResult> {
  if (!walletAppleConfigured()) return nothingPushed();

  await prisma.user.update({
    where: { id: userId },
    data: { walletPassUpdatedAt: new Date() },
  });

  const registrations = await prisma.walletPassRegistration.findMany({
    where: { serialNumber: userId },
  });
  if (registrations.length === 0) return nothingPushed();

  // Hosting platforms often store PEMs with literal \n sequences.
  const cert = process.env.APPLE_PASS_CERT_PEM!.replace(/\\n/g, "\n");
  const key = process.env.APPLE_PASS_KEY_PEM!.replace(/\\n/g, "\n");
  const passphrase = process.env.APPLE_PASS_KEY_PASSPHRASE || undefined;
  const passTypeId = process.env.APPLE_PASS_TYPE_ID!;

  let session: http2.ClientHttp2Session;
  try {
    session = await new Promise<http2.ClientHttp2Session>((resolve, reject) => {
      const s = http2.connect(walletApnsHost(), {
        cert,
        key,
        ...(passphrase ? { passphrase } : {}),
      });
      s.once("connect", () => resolve(s));
      s.once("error", reject);
    });
  } catch (err) {
    console.warn("[wallet-apns] failed to open APNs session:", err);
    return {
      sent: 0,
      gone: 0,
      failures: registrations.map((reg) => ({ label: `APNs session for registration ${reg.id}`, error: err })),
    };
  }

  const result = nothingPushed();
  const toDelete: string[] = [];

  for (const reg of registrations) {
    try {
      const status = await sendApnsPush(session, reg.pushToken, passTypeId);
      if (status === 200) result.sent++;
      else if (status === 410) {
        toDelete.push(reg.id);
        result.gone++;
      } else {
        result.failures.push({ label: `registration ${reg.id}`, error: new Error(`APNs answered ${status}`) });
      }
    } catch (err) {
      console.warn(`[wallet-apns] push failed for registration ${reg.id}:`, err);
      result.failures.push({ label: `registration ${reg.id}`, error: err });
    }
  }

  session.close();

  if (toDelete.length > 0) {
    await prisma.walletPassRegistration.deleteMany({
      where: { id: { in: toDelete } },
    });
  }
  return result;
}

/**
 * Re-push every installed Apple pass so each device re-fetches the current
 * design. `commit=false` counts the distinct registered members without pushing.
 */
export async function pushAllWalletPassUpdates(
  commit: boolean,
): Promise<{ users: number } & WalletPushResult> {
  const regs = await prisma.walletPassRegistration.findMany({
    select: { serialNumber: true },
    distinct: ["serialNumber"],
  });
  const userIds = regs.map((r) => r.serialNumber);
  const total = nothingPushed();
  if (commit) {
    for (const userId of userIds) {
      try {
        const r = await pushWalletPassUpdate(userId);
        total.sent += r.sent;
        total.gone += r.gone;
        total.failures.push(...r.failures);
      } catch (err) {
        total.failures.push({ label: `member ${userId}`, error: err });
      }
    }
  }
  return { users: userIds.length, ...total };
}

/**
 * Send a single APNs push for a Wallet pass update.
 *
 * The push body is intentionally empty `{}` — for Wallet passes APNs is
 * purely a "go re-fetch" ping; the actual pass data comes from our PassKit
 * web service. The apns-topic MUST be the pass type identifier (not the app
 * bundle id) for wallet notifications.
 */
function sendApnsPush(
  session: http2.ClientHttp2Session,
  pushToken: string,
  passTypeId: string,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = session.request({
      ":method": "POST",
      ":path": `/3/device/${pushToken}`,
      "apns-topic": passTypeId,
      "content-type": "application/json",
    });

    req.write("{}");
    req.end();

    req.on("response", (headers) => {
      resolve(Number(headers[":status"] ?? 0));
    });

    req.on("error", reject);
  });
}
