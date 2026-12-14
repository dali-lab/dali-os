import { prisma } from "~/lib/db.server";
import {
  notifyDelivered,
  notifyPartners,
  requirePartnerNotifyRecipients,
} from "~/partners/lib/partner-notify.server";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";

const CAP = 200;
const RENEWAL_WINDOW_MS = 30 * 24 * 3_600_000;

export async function runPartnerRenewalSweep({ now }: JobContext): Promise<JobResult> {
  const horizon = new Date(now.getTime() + RENEWAL_WINDOW_MS);

  const links = await prisma.projectPartner.findMany({
    where: { endedAt: null },
    select: {
      id: true,
      partnerOrgId: true,
      project: {
        select: {
          id: true,
          name: true,
          projectTerms: {
            select: { term: { select: { id: true, sortKey: true, endDate: true } } },
          },
        },
      },
    },
    take: CAP,
  });

  const failures = jobFailures("partner-renewal-sweep");
  const due: { linkId: string; termId: string; projectName: string; orgName: string; endDate: Date }[] = [];
  for (const link of links) {
    const terms = link.project.projectTerms.map((pt) => pt.term);
    if (terms.length === 0) continue;
    const currentTerm = terms.reduce((latest, t) => (t.sortKey > latest.sortKey ? t : latest));
    if (currentTerm.endDate < now || currentTerm.endDate > horizon) continue;
    try {
      const following = await prisma.term.findFirst({
        where: { sortKey: { gt: currentTerm.sortKey } },
        orderBy: { sortKey: "asc" },
        select: { id: true },
      });
      if (following) {
        const decided = await prisma.projectTermStatus.findFirst({
          where: { projectId: link.project.id, termId: following.id },
          select: { id: true },
        });
        if (decided) continue;
      }
      const planningOrg = await prisma.partnerOrg.findUnique({
        where: { id: link.partnerOrgId },
        select: { name: true },
      });
      if (!planningOrg) continue;
      due.push({
        linkId: link.id,
        termId: currentTerm.id,
        projectName: link.project.name,
        orgName: planningOrg.name,
        endDate: currentTerm.endDate,
      });
    } catch (err) {
      failures.record(`partner link ${link.id}`, err);
    }
  }
  if (due.length === 0) return { items: 0, ...failures.result() };
  const recipientUserIds = await requirePartnerNotifyRecipients();

  let reminded = 0;
  for (const d of due) {
    const ends = d.endDate.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    try {
      const res = await notifyPartners({
        eventType: "partner.renewal_due",
        title: `Renewal decision due: ${d.projectName}`,
        body: `${d.orgName}'s project ends ${ends}. Decide in Renewals.`,
        link: "/core/partners/renewals",
        dedupKey: `partner-renewal:${d.linkId}:${d.termId}`,
        recipientUserIds,
      });
      if (notifyDelivered(res)) reminded += 1;
    } catch (err) {
      failures.record(`partner link ${d.linkId}`, err);
    }
  }

  return { items: reminded, ...failures.result() };
}
