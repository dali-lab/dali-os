import { prisma } from "~/lib/db.server";
import {
  notifyDelivered,
  notifyPartners,
  requirePartnerNotifyRecipients,
} from "~/partners/lib/partner-notify.server";
import { OPEN_STAGES, isStale } from "~/partners/lib/partner-application";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";

const CAP = 200;
const DEFAULT_STALE_DAYS = 14;

export function isoWeekKey(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = (d.getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
  d.setUTCDate(d.getUTCDate() - dayNum + 3); // Thursday of this ISO week
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const firstDayNum = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNum + 3);
  const weekNum = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 24 * 3_600_000));
  return `${d.getUTCFullYear()}-W${String(weekNum).padStart(2, "0")}`;
}

export async function runPartnerStaleSweep({ now }: JobContext): Promise<JobResult> {
  const settings = await prisma.partnerCrmSettings.findUnique({ where: { id: "default" } });
  const staleDays = settings?.staleDays ?? DEFAULT_STALE_DAYS;

  const candidates = await prisma.partnerApplication.findMany({
    where: {
      stage: { in: [...OPEN_STAGES] },
      OR: [{ holdUntil: null }, { holdUntil: { lte: now } }],
    },
    select: { id: true, title: true, stage: true, lastActivityAt: true, holdUntil: true },
    orderBy: { lastActivityAt: "asc" },
    take: CAP,
  });

  const stale = candidates.filter((app) => isStale(app, staleDays, now));
  if (stale.length === 0) return { items: 0 };
  const recipientUserIds = await requirePartnerNotifyRecipients();

  const week = isoWeekKey(now);
  const failures = jobFailures("partner-stale-sweep");
  let notified = 0;
  for (const app of stale) {
    try {
      const res = await notifyPartners({
        eventType: "partner.stale",
        title: `"${app.title}" has gone quiet`,
        body: `No activity in ${staleDays}+ days.`,
        link: `/core/partners?application=${app.id}`,
        dedupKey: `partner-stale:${app.id}:${week}`,
        recipientUserIds,
      });
      if (notifyDelivered(res)) notified += 1;
    } catch (err) {
      failures.record(`application ${app.id}`, err);
    }
  }

  return { items: notified, ...failures.result() };
}
