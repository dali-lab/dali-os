import { prisma } from "~/lib/db.server";
import { partnerApplicationsWhere } from "~/partners/lib/partner-access";
import { isCore } from "~/lib/roles";
import type { VisibilityRule } from "../types";

async function partnerAccount(userId: string) {
  const contact = await prisma.partnerContact.findUnique({
    where: { userId },
    select: { id: true, memberships: { where: { endedAt: null }, select: { orgId: true } } },
  });
  return contact ? { contactId: contact.id, orgIds: contact.memberships.map((m) => m.orgId) } : null;
}

export const PARTNERS_VISIBILITY = {
  "partner-staff": (_event, viewer, request) => isCore(viewer.userId, request),
  "partner-application": async (event, viewer, request) => {
    if (await isCore(viewer.userId, request)) return true;
    const account = await partnerAccount(viewer.userId);
    if (!account) return false;
    const row = await prisma.partnerApplication.findFirst({
      where: { id: event.entityId, ...partnerApplicationsWhere(account.contactId, account.orgIds) },
      select: { id: true },
    });
    return row !== null;
  },
  "partner-org": async (event, viewer, request) => {
    if (await isCore(viewer.userId, request)) return true;
    const account = await partnerAccount(viewer.userId);
    return account?.orgIds.includes(event.entityId) ?? false;
  },
  "partner-meeting": async (event, viewer, request) => {
    if (await isCore(viewer.userId, request)) return true;
    const account = await partnerAccount(viewer.userId);
    if (!account) return false;
    const meeting = await prisma.partnerMeeting.findFirst({
      where: { id: event.entityId, application: partnerApplicationsWhere(account.contactId, account.orgIds) },
      select: { id: true },
    });
    return meeting !== null;
  },
  "partner-meeting-request": async (event, viewer, request) => {
    if (await isCore(viewer.userId, request)) return true;
    const row = await prisma.partnerMeetingRequest.findUnique({
      where: { id: event.entityId },
      select: { contact: { select: { userId: true } } },
    });
    return row?.contact.userId === viewer.userId;
  },
  "partner-referral": async (event, viewer, request) => {
    if (await isCore(viewer.userId, request)) return true;
    const row = await prisma.partnerReferral.findUnique({
      where: { id: event.entityId },
      select: { referredByUserId: true },
    });
    return row?.referredByUserId === viewer.userId;
  },
  "partner-contact": async (event, viewer, request) => {
    if (await isCore(viewer.userId, request)) return true;
    const contact = await prisma.partnerContact.findUnique({
      where: { id: event.entityId },
      select: { userId: true },
    });
    return contact?.userId === viewer.userId;
  },
  "partner-membership": async (event, viewer, request) => {
    if (await isCore(viewer.userId, request)) return true;
    const membership = await prisma.partnerMembership.findUnique({
      where: { id: event.entityId },
      select: { contact: { select: { userId: true } } },
    });
    return membership?.contact.userId === viewer.userId;
  },
  "partner-project-link": async (event, viewer, request) => {
    if (await isCore(viewer.userId, request)) return true;
    const account = await partnerAccount(viewer.userId);
    if (!account || account.orgIds.length === 0) return false;
    const link = await prisma.projectPartner.findFirst({
      where: { id: event.entityId, partnerOrgId: { in: account.orgIds } },
      select: { id: true },
    });
    return link !== null;
  },
} as const satisfies Record<string, VisibilityRule>;
