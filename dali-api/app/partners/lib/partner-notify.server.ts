// Partner CRM notification fan-out. No PartnerApplication has an owner
// (specs/partner-crm.md §3 drops `assignedMeeterId`), so "notify about this
// partner card" means "notify every active Core member" — there's no single
// recipient to resolve. This wraps notify() so jobs and (later) routes don't
// each re-derive the Core roster.
//
// The Core roster query mirrors `computeIsCore` in ~/lib/roles (env admins ∪
// AdminMembership ∪ CoreAssignment for the active cycle's terms) via that
// file's own exported helpers, rather than adding a new bulk export there —
// this change is scoped to the partners/jobs layer only.

import { prisma } from "~/lib/db.server";
import { notify, type NotifyResult } from "~/lib/notify.server";
import { getCoreAccessTermIds, getAdminUserIdsFromEnv } from "~/lib/roles";
import type { EventType } from "~/lib/notification-events";

/**
 * Who partner events reach: the active cycle's Core members holding a partner
 * lead title. When nobody holds one, every active Core member (env admins,
 * AdminMembership, and the active cycle's CoreAssignment rows for non-alumni),
 * deduped — a missing title must not silently drop partner inquiries.
 */
export async function partnerNotifyRecipients(): Promise<string[]> {
  const cycleTermIds = await getCoreAccessTermIds();
  if (cycleTermIds.length > 0) {
    const partnerLeads = await prisma.coreAssignment.findMany({
      where: {
        termId: { in: cycleTermIds },
        user: { membershipStatus: { not: "Alumni" } },
        leadTitle: { contains: "partner", mode: "insensitive" },
      },
      select: { userId: true },
    });
    if (partnerLeads.length > 0) return [...new Set(partnerLeads.map((a) => a.userId))];
  }
  const envIds = getAdminUserIdsFromEnv();
  const [admins, coreAssignments] = await Promise.all([
    prisma.adminMembership.findMany({ select: { userId: true } }),
    cycleTermIds.length > 0
      ? prisma.coreAssignment.findMany({
          where: { termId: { in: cycleTermIds }, user: { membershipStatus: { not: "Alumni" } } },
          select: { userId: true },
        })
      : Promise.resolve([] as { userId: string }[]),
  ]);
  return [
    ...new Set([
      ...envIds,
      ...admins.map((a) => a.userId),
      ...coreAssignments.map((a) => a.userId),
    ]),
  ];
}

export async function notifyPartners(args: {
  eventType: EventType;
  title: string;
  body?: string | null;
  link?: string | null;
  dedupKey?: string | null;
  createdByUserId?: string | null;
}): Promise<NotifyResult> {
  const userIds = await partnerNotifyRecipients();
  if (userIds.length === 0) return { inApp: 0, emailed: 0, slackDmed: 0 };
  return notify({
    eventType: args.eventType,
    createdByUserId: args.createdByUserId ?? null,
    message: {
      title: args.title,
      body: args.body ?? null,
      link: args.link ?? null,
      dedupKey: args.dedupKey ?? null,
    },
    recipients: userIds.map((userId) => ({ userId })),
  });
}

/** In-app notification to one partner contact's account. Skipped when the contact has no account yet. */
export async function notifyPartnerContact(args: {
  eventType: EventType;
  contact: { userId?: string | null; email?: string | null };
  title: string;
  body?: string | null;
  link: string;
}): Promise<NotifyResult> {
  let userId = args.contact.userId ?? null;
  if (!userId && args.contact.email) {
    const row = await prisma.partnerContact.findUnique({
      where: { email: args.contact.email.toLowerCase() },
      select: { userId: true },
    });
    userId = row?.userId ?? null;
  }
  if (!userId) return { inApp: 0, emailed: 0, slackDmed: 0 };
  return notify({
    eventType: args.eventType,
    message: { title: args.title, body: args.body ?? null, link: args.link },
    recipients: [{ userId }],
  });
}
