import { prisma } from "~/lib/db.server";
import { retry } from "~/lib/retry";
import { serializeEvent } from "~/lib/events/serialize";
import type { EventRow } from "~/lib/events/types";
import { signHmac } from "~/lib/hmac.server";
import { notify } from "~/lib/notify.server";
import { getAppEnv } from "~/lib/app-env";
import { getEnv } from "~/lib/env.server";
import { CLAIM_LEASE_MS } from "./lease";
import { postJson, type PostResult } from "./http.server";
import { webhookSecretBox } from "./secret.server";
import type { JobFailures } from "~/lib/job-failures.server";

export const DELIVERY_CONCURRENCY = 8;
export const RUN_WALL_BUDGET_MS = 3 * 60_000;
export { CLAIM_LEASE_MS };
export const DISABLE_AFTER_FAILURES = 20;
export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000, 8 * 3_600_000] as const;

export function nextAttemptDelay(attemptsMade: number): number | null {
  return RETRY_DELAYS_MS[attemptsMade - 1] ?? null;
}

export function signatureHeader(secret: string, body: string, nowMs: number): string {
  const t = String(Math.floor(nowMs / 1000));
  return `t=${t},v1=${signHmac(secret, t, body).slice("sha256=".length)}`;
}

export type ClaimedDelivery = {
  id: string;
  attempts: number;
  event: EventRow;
  subscription: { id: string; url: string; secretEnc: string; userId: string | null; serviceAccountId: string | null; name: string };
};

export async function claimDeliveries(limit: number, now: Date): Promise<ClaimedDelivery[]> {
  const lease = new Date(now.getTime() + CLAIM_LEASE_MS);
  const claimed = await prisma.$queryRaw<{ id: string }[]>`
    WITH due AS (
      SELECT d."id" FROM "WebhookDelivery" d
      JOIN "WebhookSubscription" s ON s."id" = d."subscriptionId"
      LEFT JOIN "ServiceAccount" sa ON sa."id" = s."serviceAccountId"
      WHERE d."status" IN ('pending', 'failed') AND d."nextAttemptAt" <= ${now} AND s."disabledAt" IS NULL
        AND (s."serviceAccountId" IS NULL OR sa."disabledAt" IS NULL)
      ORDER BY d."nextAttemptAt"
      LIMIT ${limit}
      FOR UPDATE OF d SKIP LOCKED
    )
    UPDATE "WebhookDelivery" d SET "nextAttemptAt" = ${lease}
    FROM due WHERE d."id" = due."id"
    RETURNING d."id"`;
  if (claimed.length === 0) return [];
  const rows = await prisma.webhookDelivery.findMany({
    where: { id: { in: claimed.map((c) => c.id) } },
    include: {
      event: true,
      subscription: { select: { id: true, url: true, secretEnc: true, userId: true, serviceAccountId: true, name: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    attempts: r.attempts,
    event: r.event as EventRow,
    subscription: r.subscription,
  }));
}

export const SECRET_UNREADABLE_ERROR = "The signing secret could not be read. Check the server's WEBHOOK_SECRET_KEY.";

export function webhookDeliverySkipReason(): string | null {
  if (getAppEnv() !== "prod" && getEnv().WEBHOOKS_DELIVER !== "1") return "not delivering outside prod (set WEBHOOKS_DELIVER=1)";
  if (!webhookSecretBox.configured()) return "WEBHOOK_SECRET_KEY is not configured";
  return null;
}

async function attempt(delivery: ClaimedDelivery, secret: string, now: Date): Promise<PostResult> {
  const body = JSON.stringify(serializeEvent(delivery.event));
  return postJson({
    url: delivery.subscription.url,
    body,
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "DALI-OS-Webhooks/1",
      "DALI-Event": delivery.event.type,
      "DALI-Delivery": delivery.id,
      "DALI-Signature": signatureHeader(secret, body, now.getTime()),
    },
  });
}

async function disableForFailures(sub: ClaimedDelivery["subscription"]): Promise<void> {
  const { count } = await prisma.webhookSubscription.updateMany({
    where: { id: sub.id, disabledAt: null },
    data: { disabledAt: new Date(), disabledReason: "failures" },
  });
  if (count === 0) return;
  const recipient = sub.userId
    ? sub.userId
    : (await prisma.serviceAccount.findUnique({ where: { id: sub.serviceAccountId! }, select: { responsibleUserId: true } }))
        ?.responsibleUserId;
  if (!recipient) return;
  await notify({
    eventType: "webhook.disabled",
    message: { vars: { itemTitle: sub.name }, link: sub.userId ? `/settings/developer/webhooks/${sub.id}` : "/admin/accounts/service-accounts" },
    recipients: [{ userId: recipient }],
  });
}

export type DeliveryOutcome = "delivered" | "failed" | "gave_up" | "secret_unreadable";

// A delivery left unmarked is sent again once its lease expires, so a brief
// database blip on this write must not give up on the first try.
export const DELIVERED_WRITE_RETRY_MS = [250, 1_000, 4_000];

export async function deliverOne(delivery: ClaimedDelivery, now = new Date()): Promise<DeliveryOutcome> {
  const attempts = delivery.attempts + 1;
  let secret: string;
  try {
    secret = webhookSecretBox.decrypt(delivery.subscription.secretEnc);
  } catch {
    const delay = nextAttemptDelay(attempts);
    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        status: delay === null ? "gave_up" : "failed",
        attempts,
        lastError: SECRET_UNREADABLE_ERROR,
        nextAttemptAt: new Date(now.getTime() + (delay ?? 0)),
      },
    });
    return "secret_unreadable";
  }
  const result = await attempt(delivery, secret, now);
  const ok = result.status !== null && result.status >= 200 && result.status < 300;

  if (ok) {
    await retry(
      () =>
        prisma.webhookDelivery.update({
          where: { id: delivery.id },
          data: {
            status: "delivered",
            attempts,
            lastStatusCode: result.status,
            lastError: null,
            durationMs: result.durationMs,
            deliveredAt: new Date(),
          },
        }),
      { backoffsMs: DELIVERED_WRITE_RETRY_MS },
    );
    await prisma.webhookSubscription
      .updateMany({
        where: { id: delivery.subscription.id, consecutiveFailures: { gt: 0 } },
        data: { consecutiveFailures: 0 },
      })
      .catch((err) => console.error(`[webhooks] could not reset failures for ${delivery.subscription.id}:`, err));
    return "delivered";
  }

  const delay = nextAttemptDelay(attempts);
  await prisma.webhookDelivery.update({
    where: { id: delivery.id },
    data: {
      status: delay === null ? "gave_up" : "failed",
      attempts,
      lastStatusCode: result.status,
      lastError: result.error ?? (result.status !== null && result.status >= 300 && result.status < 400 ? "The receiver answered with a redirect." : `The receiver answered ${result.status}.`),
      durationMs: result.durationMs,
      nextAttemptAt: new Date(now.getTime() + (delay ?? 0)),
    },
  });
  const sub = await prisma.webhookSubscription.update({
    where: { id: delivery.subscription.id },
    data: { consecutiveFailures: { increment: 1 } },
    select: { consecutiveFailures: true },
  });
  if (sub.consecutiveFailures >= DISABLE_AFTER_FAILURES) await disableForFailures(delivery.subscription);
  return delay === null ? "gave_up" : "failed";
}

export type DeliveryTally = { claimed: number; delivered: number; receiverFailed: number; gaveUp: number };

export async function runDeliveryPass(args: {
  maxPerRun: number;
  failures: JobFailures;
  now?: () => number;
}): Promise<DeliveryTally> {
  const tally: DeliveryTally = { claimed: 0, delivered: 0, receiverFailed: 0, gaveUp: 0 };
  if (webhookDeliverySkipReason()) return tally;
  const clock = args.now ?? Date.now;
  const deadline = clock() + RUN_WALL_BUDGET_MS;
  while (tally.claimed < args.maxPerRun && clock() < deadline) {
    const batch = await claimDeliveries(Math.min(DELIVERY_CONCURRENCY, args.maxPerRun - tally.claimed), new Date(clock()));
    if (batch.length === 0) break;
    tally.claimed += batch.length;
    await Promise.all(
      batch.map(async (d) => {
        try {
          const outcome = await deliverOne(d, new Date(clock()));
          if (outcome === "delivered") tally.delivered += 1;
          else if (outcome === "failed") tally.receiverFailed += 1;
          else if (outcome === "gave_up") tally.gaveUp += 1;
          else args.failures.record(`delivery ${d.id}`, SECRET_UNREADABLE_ERROR);
        } catch (err) {
          args.failures.record(`delivery ${d.id}`, err);
        }
      }),
    );
  }
  return tally;
}

export async function pruneDeliveries(now: Date, retentionDays: number): Promise<number> {
  const { count } = await prisma.webhookDelivery.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - retentionDays * 86_400_000) } },
  });
  return count;
}
