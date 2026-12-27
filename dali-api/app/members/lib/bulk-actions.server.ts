import { prisma } from "~/lib/db.server";
import { withEventsTx } from "~/lib/events/emit.server";
import { LAB_MEMBER_WHERE, LEGACY_DOMAIN_ID } from "~/lib/prisma-shapes";
import { primaryEmail } from "~/lib/display";
import { currentTerm } from "~/lib/roles";
import { coreCycleTermIds } from "~/lib/core-cycle.server";
import { grantCoreTitle } from "~/admin/lib/member-roles.server";
import { addDomainLead } from "~/admin/lib/domain-leads.server";
import { notifyAdminsOfPromotion } from "~/lib/promotion-notify.server";
import { writeMembershipStatus } from "~/lib/membership-status.server";
import { drainNow, enqueueOutbound } from "~/lib/outbound.server";
import { freshKey } from "~/lib/outbound-keys.server";
import {
  BULK_BODY_MAX,
  BULK_MAX_MEMBERS,
  BULK_MESSAGE_DAILY_CAP,
  BULK_MESSAGE_MAX_RECIPIENTS,
  BULK_SUBJECT_MAX,
  CORE_TITLE_MAX,
} from "~/members/lib/bulk-limits";
import { createGroup, updateGroup } from "~/members/lib/group-definitions.server";
import { canEditGroup } from "~/members/lib/group-access";

export const BULK_MESSAGE_EVENT_TYPE = "members.bulk_message";

type Ctx = { actorId: string; request?: Request };

export class BulkActionError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export function parseMemberIds(raw: FormDataEntryValue | null): string[] {
  if (typeof raw !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((v): v is string => typeof v === "string" && v.length > 0))];
  } catch {
    return [];
  }
}

export async function resolveLabMemberIds(ids: string[]): Promise<string[]> {
  if (ids.length === 0) throw new BulkActionError("Select at least one person.");
  if (ids.length > BULK_MAX_MEMBERS) {
    throw new BulkActionError(`Select up to ${BULK_MAX_MEMBERS} people at a time.`);
  }
  const rows = await prisma.user.findMany({
    where: { id: { in: ids }, ...LAB_MEMBER_WHERE },
    select: { id: true },
  });
  if (rows.length === 0) throw new BulkActionError("None of the selected people are lab members.");
  return rows.map((r) => r.id);
}

export async function addMembersToGroup(
  args: Ctx & { memberIds: string[]; groupId?: string; newGroupName?: string; manageAllGroups: boolean },
): Promise<{ groupId: string; groupName: string; added: number }> {
  const memberIds = await resolveLabMemberIds(args.memberIds);
  if (args.groupId) {
    const group = await prisma.groupDefinition.findUnique({ where: { id: args.groupId } });
    if (!group) throw new BulkActionError("Group not found.", 404);
    if (group.type !== "Static" || group.systemKey) {
      throw new BulkActionError("Only groups made by hand can be edited here.");
    }
    if (!canEditGroup(group, { userId: args.actorId, manageAll: args.manageAllGroups })) {
      throw new BulkActionError("Only the person who made this group, people in it, Core and Admin can change it.", 403);
    }
    if (group.archivedAt) throw new BulkActionError("That group is archived.");
    const existing = new Set(group.staticMemberIds);
    const fresh = memberIds.filter((id) => !existing.has(id));
    if (fresh.length > 0) {
      await updateGroup({
        groupId: group.id,
        staticMemberIds: [...group.staticMemberIds, ...fresh],
        actorId: args.actorId,
        request: args.request,
      });
    }
    return { groupId: group.id, groupName: group.name, added: fresh.length };
  }
  const name = (args.newGroupName ?? "").trim();
  if (!name) throw new BulkActionError("Name the new group.");
  const group = await createGroup({
    name,
    staticMemberIds: memberIds,
    actorId: args.actorId,
    request: args.request,
  });
  return { groupId: group.id, groupName: group.name, added: memberIds.length };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function messageMembers(
  args: Ctx & { memberIds: string[]; subject: string; body: string },
): Promise<{ queued: number; skippedNoEmail: number }> {
  const subject = args.subject.trim();
  const body = args.body.trim();
  if (!subject) throw new BulkActionError("Add a subject.");
  if (!body) throw new BulkActionError("Write a message.");
  if (subject.length > BULK_SUBJECT_MAX) throw new BulkActionError("The subject is too long.");
  if (body.length > BULK_BODY_MAX) throw new BulkActionError("The message is too long.");
  if (args.memberIds.length > BULK_MESSAGE_MAX_RECIPIENTS) {
    throw new BulkActionError(`You can message up to ${BULK_MESSAGE_MAX_RECIPIENTS} people at a time.`);
  }
  const memberIds = await resolveLabMemberIds(args.memberIds);

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const sentToday = await prisma.outboundMessage.count({
    where: { createdByUserId: args.actorId, eventType: BULK_MESSAGE_EVENT_TYPE, createdAt: { gte: since } },
  });
  if (sentToday + memberIds.length > BULK_MESSAGE_DAILY_CAP) {
    throw new BulkActionError(
      `You can send up to ${BULK_MESSAGE_DAILY_CAP} messages a day from here. Try again tomorrow.`,
      429,
    );
  }

  const [sender, recipients] = await Promise.all([
    prisma.user.findUnique({
      where: { id: args.actorId },
      select: { firstName: true, lastName: true, daliEmail: true, dartmouthEmail: true, personalEmail: true },
    }),
    prisma.user.findMany({
      where: { id: { in: memberIds } },
      select: { id: true, daliEmail: true, dartmouthEmail: true, personalEmail: true },
    }),
  ]);
  const senderName = `${sender?.firstName ?? ""} ${sender?.lastName ?? ""}`.trim() || "A DALI member";
  const replyTo = sender ? primaryEmail(sender) : null;

  const footer = `Sent by ${senderName} from the DALI OS people directory.${replyTo ? " Reply to this email to reach them." : ""}`;
  const bodyHtml = `<div style="white-space:pre-wrap">${escapeHtml(body)}</div><p style="color:#666;font-size:12px">${escapeHtml(footer)}</p>`;
  const bodyText = `${body}\n\n${footer}`;

  const ids: Array<string | null> = [];
  let skippedNoEmail = 0;
  for (const r of recipients) {
    const target = primaryEmail(r);
    if (!target) {
      skippedNoEmail++;
      continue;
    }
    const { id } = await enqueueOutbound({
      channel: "email",
      purpose: "General",
      dedupKey: freshKey(BULK_MESSAGE_EVENT_TYPE, args.actorId),
      target,
      recipientUserId: r.id,
      subject,
      bodyHtml,
      bodyText,
      replyTo,
      eventType: BULK_MESSAGE_EVENT_TYPE,
      createdByUserId: args.actorId,
    });
    ids.push(id);
  }
  await drainNow(ids);
  return { queued: ids.length, skippedNoEmail };
}

export async function grantCoreTitleToMembers(
  args: Ctx & { memberIds: string[]; leadTitle: string },
): Promise<{ granted: number; alreadyHad: number }> {
  const leadTitle = args.leadTitle.trim().slice(0, CORE_TITLE_MAX);
  if (!leadTitle) throw new BulkActionError("Enter a Core title.");
  const memberIds = await resolveLabMemberIds(args.memberIds);
  const term = await currentTerm();
  if (!term) throw new BulkActionError("There is no current term.", 500);
  const termIds = await coreCycleTermIds(term.id);
  let granted = 0;
  let alreadyHad = 0;
  for (const userId of memberIds) {
    const { coveredTermIds } = await grantCoreTitle({
      userId,
      leadTitle,
      termIds,
      actorId: args.actorId,
      request: args.request,
    });
    if (coveredTermIds.includes(term.id)) {
      alreadyHad++;
      continue;
    }
    granted++;
    void notifyAdminsOfPromotion({
      userId,
      actorId: args.actorId,
      summary: `joined Core as ${leadTitle}`,
    }).catch((err) => console.error("promotion notify (core) failed", err));
  }
  return { granted, alreadyHad };
}

export async function addDomainLeadToMembers(
  args: Ctx & { memberIds: string[]; domainId: string },
): Promise<{ added: number }> {
  if (!args.domainId || args.domainId === LEGACY_DOMAIN_ID) throw new BulkActionError("Pick a domain.");
  const domain = await prisma.domain.findUnique({ where: { id: args.domainId }, select: { id: true } });
  if (!domain) throw new BulkActionError("Domain not found.", 404);
  const memberIds = await resolveLabMemberIds(args.memberIds);
  const term = await currentTerm();
  if (!term) throw new BulkActionError("There is no current term.", 500);
  for (const userId of memberIds) {
    await addDomainLead({
      userId,
      domainId: domain.id,
      termId: term.id,
      actorId: args.actorId,
      request: args.request,
    });
  }
  return { added: memberIds.length };
}

export type BulkMembershipStatus = "Active" | "Alumni";

export async function setMembersStatus(
  args: Ctx & { memberIds: string[]; status: BulkMembershipStatus },
): Promise<{ changed: number }> {
  if (args.status !== "Active" && args.status !== "Alumni") throw new BulkActionError("Pick a status.");
  const memberIds = await resolveLabMemberIds(args.memberIds);
  const users = await prisma.user.findMany({
    where: { id: { in: memberIds } },
    select: { id: true, membershipStatus: true, membershipStatusOverride: true },
  });
  const at = new Date();
  let changed = 0;
  for (const u of users) {
    if (u.membershipStatus === args.status && u.membershipStatusOverride === args.status) continue;
    await withEventsTx(undefined, async (db) => {
      await db.user.update({ where: { id: u.id }, data: { membershipStatusOverride: args.status } });
      await writeMembershipStatus({ userId: u.id, from: u.membershipStatus, to: args.status, at }, db);
    });
    if (u.membershipStatus !== args.status) changed++;
  }
  return { changed };
}
