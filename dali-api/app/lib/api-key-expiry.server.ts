import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { notify } from "~/lib/notify.server";

export const REMINDER_LEAD_MS = 7 * 86_400_000;
export const EXPIRE_LOOKBACK_MS = 14 * 86_400_000;

export async function remindExpiringKeys(now: Date): Promise<number> {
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
    const { count } = await prisma.apiKey.updateMany({ where: { id: key.id, expiryRemindedAt: null }, data: { expiryRemindedAt: now } });
    if (count === 0) continue;
    await notify({
      eventType: "api-key.expiring",
      message: {
        vars: { itemTitle: key.name, when: key.expiresAt.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" }) },
        link: key.userId ? "/settings/developer" : "/admin/accounts/service-accounts",
      },
      recipients: [{ userId: recipient }],
    });
    sent += 1;
  }
  return sent;
}

export async function auditExpiredKeys(now: Date): Promise<number> {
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
  const fresh = expired.filter((k) => !logged.has(k.id));
  for (const key of fresh) {
    await logAuditEvent({
      action: "api_key.expire",
      targetId: key.id,
      metadata: key.userId ? { userId: key.userId } : { serviceAccountId: key.serviceAccountId },
    });
  }
  return fresh.length;
}
