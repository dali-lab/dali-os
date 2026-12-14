import { prisma } from "~/lib/db.server";
import { writeAuditEvent } from "~/lib/audit";
import { notify } from "~/lib/notify.server";
import type { JobFailures } from "~/lib/job-failures.server";

export const REMINDER_LEAD_MS = 7 * 86_400_000;
export const EXPIRE_LOOKBACK_MS = 14 * 86_400_000;

export async function remindExpiringKeys(now: Date, failures: JobFailures): Promise<number> {
  const keys = await prisma.apiKey.findMany({
    where: { revokedAt: null, expiryRemindedAt: null, expiresAt: { gt: now, lte: new Date(now.getTime() + REMINDER_LEAD_MS) } },
    select: { id: true, name: true, expiresAt: true, userId: true, serviceAccount: { select: { responsibleUserId: true, disabledAt: true } } },
    take: 200,
  });
  let sent = 0;
  for (const key of keys) {
    if (!key.expiresAt || key.serviceAccount?.disabledAt) continue;
    const recipient = key.userId ?? key.serviceAccount?.responsibleUserId;
    if (!recipient) continue;
    try {
      const { count } = await prisma.apiKey.updateMany({ where: { id: key.id, expiryRemindedAt: null }, data: { expiryRemindedAt: now } });
      if (count === 0) continue;
      try {
        await notify({
          eventType: "api-key.expiring",
          message: {
            vars: { itemTitle: key.name, when: key.expiresAt.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" }) },
            link: key.userId ? "/settings/developer" : "/admin/accounts/service-accounts",
            dedupKey: `api-key-expiring:${key.id}:${key.expiresAt.toISOString()}`,
          },
          recipients: [{ userId: recipient }],
        });
      } catch (err) {
        await prisma.apiKey.updateMany({ where: { id: key.id, expiryRemindedAt: now }, data: { expiryRemindedAt: null } });
        throw err;
      }
      sent += 1;
    } catch (err) {
      failures.record(`expiry reminder for key ${key.id}`, err);
    }
  }
  return sent;
}

export async function auditExpiredKeys(now: Date, failures: JobFailures): Promise<number> {
  const expired = await prisma.apiKey.findMany({
    where: { revokedAt: null, expiresAt: { lte: now, gt: new Date(now.getTime() - EXPIRE_LOOKBACK_MS) } },
    select: { id: true, userId: true, serviceAccountId: true },
    take: 500,
  });
  if (expired.length === 0) return 0;
  const already = await prisma.auditLog.findMany({
    where: { action: "api_key.expire", targetId: { in: expired.map((k) => k.id) } },
    select: { targetId: true },
  });
  const logged = new Set(already.map((a) => a.targetId));
  let written = 0;
  for (const key of expired.filter((k) => !logged.has(k.id))) {
    try {
      await writeAuditEvent({
        action: "api_key.expire",
        targetId: key.id,
        metadata: key.userId ? { userId: key.userId } : { serviceAccountId: key.serviceAccountId },
      });
      written += 1;
    } catch (err) {
      failures.record(`expiry audit for key ${key.id}`, err);
    }
  }
  return written;
}
