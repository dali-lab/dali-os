import { prisma } from "~/lib/db.server";
import { parseSessions } from "~/calendar/lib/offering";
import { computePendingChange } from "~/lib/class-pending-change.server";

type Row = { id: string; eventType: string; memberClassId: string | null; termId: string | null };

export async function resolvedClassNotificationIds(userId: string, rows: Row[]): Promise<Set<string>> {
  const changes = rows.filter((r) => r.eventType === "class.schedule_changed" && r.memberClassId);
  const reminders = rows.filter((r) => r.eventType === "class.add_reminder" && r.termId);
  const resolved = new Set<string>();

  if (changes.length > 0) {
    const classes = await prisma.memberClass.findMany({
      where: { userId, id: { in: changes.map((r) => r.memberClassId as string) } },
      select: { id: true, termId: true, offeringCrn: true, meetings: true, keptOfferingFingerprint: true },
    });
    const withOffering = classes.filter((c) => c.offeringCrn);
    const offerings = withOffering.length
      ? await prisma.courseOffering.findMany({
          where: { OR: withOffering.map((c) => ({ termId: c.termId, crn: c.offeringCrn as string })) },
          select: { termId: true, crn: true, sessions: true },
        })
      : [];
    const sessionsByKey = new Map(offerings.map((o) => [`${o.termId}:${o.crn}`, parseSessions(o.sessions)]));
    const pendingByClass = new Map(
      classes.map((c) => [
        c.id,
        computePendingChange(c, sessionsByKey.get(`${c.termId}:${c.offeringCrn}`) ?? []).pendingChange,
      ]),
    );
    for (const r of changes) if (!pendingByClass.get(r.memberClassId as string)) resolved.add(r.id);
  }

  if (reminders.length > 0) {
    const termIds = [...new Set(reminders.map((r) => r.termId as string))];
    const [classes, optOuts] = await Promise.all([
      prisma.memberClass.findMany({ where: { userId, termId: { in: termIds } }, select: { termId: true } }),
      prisma.memberClassTermOptOut.findMany({ where: { userId, termId: { in: termIds } }, select: { termId: true } }),
    ]);
    const done = new Set([...classes, ...optOuts].map((x) => x.termId));
    for (const r of reminders) if (done.has(r.termId as string)) resolved.add(r.id);
  }

  return resolved;
}
