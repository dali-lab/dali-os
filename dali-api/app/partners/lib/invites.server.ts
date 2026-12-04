import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { emit, memberActor, withEvents } from "~/lib/events/emit.server";
import { insertPartnerMembership } from "./partner-org-records.server";
import { upsertPartnerContactByEmail } from "./partner-contact-records.server";
import {
  classifyPartnerEmail,
  generateRawToken,
  hashToken,
  normalizeEmail,
} from "./magic-link.server";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { escapeHtml } from "~/lib/email";
import { renderFramedEmail } from "~/email/lib/layout.server";
import { humanDuration, mutedNote } from "~/email/lib/auth-email";
import { getFrontendUrl } from "~/lib/app-env";

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type InviteResult = { ok: true } | { error: string };

// Shared by partner settings (partners inviting teammates) and the internal
// Core org page. The inviter is authenticated and org-scoped, so unlike the
// magic-link flow, conflicts are reported loudly.
export async function createPartnerInvite(
  params: {
    partnerOrgId: string;
    email: string;
    displayRole?: string | null;
    invitedByUserId: string;
  },
  request?: Request,
): Promise<InviteResult> {
  const email = normalizeEmail(params.email);
  if (!email || !email.includes("@")) return { error: "Enter a valid email address" };

  const identity = await classifyPartnerEmail(email);
  if (identity.kind === "member-conflict") {
    return {
      error:
        "That address belongs to a DALI member or Dartmouth account. Partners use a separate (work) email",
    };
  }
  if (identity.kind === "existing") {
    // Check if a PartnerContact linked to this User already has an active
    // membership in this specific org (multi-org is allowed in v2).
    const contact = await prisma.partnerContact.findUnique({
      where: { userId: identity.userId },
      select: {
        memberships: {
          where: { orgId: params.partnerOrgId, endedAt: null },
          select: { id: true },
        },
      },
    });
    if (contact?.memberships.length) {
      return { error: "That person is already a member of this organization" };
    }
    // Note: belonging to OTHER orgs is now fine — multi-org is supported.
  }

  // Re-inviting supersedes any pending invite for the same org + email.
  await prisma.partnerInvite.updateMany({
    where: {
      partnerOrgId: params.partnerOrgId,
      email,
      acceptedAt: null,
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });

  const raw = generateRawToken();
  const invite = await prisma.partnerInvite.create({
    data: {
      partnerOrgId: params.partnerOrgId,
      email,
      displayRole: params.displayRole || null,
      tokenHash: hashToken(raw),
      invitedByUserId: params.invitedByUserId,
      expiresAt: new Date(Date.now() + INVITE_TTL_MS),
    },
    select: { id: true, partnerOrg: { select: { name: true } } },
  });

  const inviter = await prisma.user.findUnique({
    where: { id: params.invitedByUserId },
    select: { firstName: true, lastName: true },
  });
  const inviterName = inviter
    ? [inviter.firstName, inviter.lastName].filter(Boolean).join(" ") || null
    : null;

  const url = `${getFrontendUrl()}/partner/invite/${raw}`;
  const invitedBy = inviterName ? `${inviterName} invited you` : "You've been invited";
  const expiry = humanDuration(INVITE_TTL_MS / 1000);
  const org = escapeHtml(invite.partnerOrg.name);
  const mail = await renderFramedEmail(
    {
      subject: `You've been invited to join ${invite.partnerOrg.name} on DALI OS`,
      preheader: `Join ${invite.partnerOrg.name} on the DALI Lab partner portal.`,
      cta: { href: url, label: "Accept invitation" },
      bodyHtml: [
        `<p style="margin:0 0 16px;">${escapeHtml(invitedBy)} to join <strong>${org}</strong> on DALI OS, the DALI Lab partner portal.</p>`,
        mutedNote(`This invitation expires in ${expiry}.`),
      ].join("\n"),
      text: [
        `${invitedBy} to join ${invite.partnerOrg.name} on DALI OS, the DALI Lab partner portal.`,
        url,
        `This invitation expires in ${expiry}.`,
      ].join("\n\n"),
    },
    { footer: "transactional", blocksSeed: "partner.invite" },
  );
  const { id: outboundId } = await enqueueOutbound({
    channel: "email",
    purpose: "Partners",
    dedupKey: `partner.invite:${invite.id}`,
    target: email,
    subject: mail.subject,
    bodyHtml: mail.html,
    bodyText: mail.text,
    eventType: "partner.invite",
  });
  await drainNow([outboundId]);
  await logAuditEvent({
    action: "partner.invited",
    userId: params.invitedByUserId,
    targetId: params.partnerOrgId,
    metadata: { inviteId: invite.id },
    request,
  });

  return { ok: true };
}

// Read-only validity check for the GET landing page (see magic-link peek).
export async function peekPartnerInvite(
  raw: string,
): Promise<{ orgName: string; email: string } | null> {
  const invite = await prisma.partnerInvite.findFirst({
    where: {
      tokenHash: hashToken(raw),
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: { email: true, partnerOrg: { select: { name: true } } },
  });
  if (!invite) return null;
  return { orgName: invite.partnerOrg.name, email: invite.email };
}

export type AcceptInviteResult =
  | { userId: string; partnerOrgId: string }
  | { error: string };

// Atomic consume (same updateMany-guard pattern as the magic link), then
// find-or-create a PartnerContact by email and create a PartnerMembership.
export async function acceptPartnerInvite(
  raw: string,
  request?: Request,
): Promise<AcceptInviteResult> {
  const tokenHash = hashToken(raw);
  const res = await prisma.partnerInvite.updateMany({
    where: {
      tokenHash,
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    data: { acceptedAt: new Date() },
  });
  if (res.count !== 1) return { error: "This invitation is invalid or has expired" };

  const invite = await prisma.partnerInvite.findUnique({
    where: { tokenHash },
    select: { id: true, email: true, displayRole: true, partnerOrgId: true },
  });
  if (!invite) return { error: "This invitation is invalid or has expired" };

  // The invitee's identity may have changed since the invite was sent
  // (became a member) — re-check at accept time.
  const identity = await classifyPartnerEmail(invite.email);
  if (identity.kind === "member-conflict") {
    return { error: "This email now belongs to a DALI account. Sign in at /login instead" };
  }

  // Find or create the User row. Invitees accepting before they've ever signed
  // in may not have a User yet — we create a minimal one here.
  let userId: string | null = null;
  if (identity.kind === "existing") {
    userId = identity.userId;
  } else {
    userId = (
      await prisma.user.create({
        data: { personalEmail: invite.email, firstName: "", lastName: "" },
        select: { id: true },
      })
    ).id;
  }

  // Upsert the PartnerContact by email (the guard will link userId at first
  // sign-in if the contact was created here without a live session).
  // userId is always set here: either from an existing User or freshly created.
  const resolvedUserId = userId!;
  const ctx = { actorUserId: resolvedUserId, request };
  try {
    await withEvents(async (tx) => {
      const contact = await upsertPartnerContactByEmail(
        {
          email: invite.email,
          create: { name: invite.email.split("@")[0] ?? invite.email, userId: resolvedUserId },
          update: { userId: resolvedUserId },
        },
        ctx,
        tx,
      );
      await insertPartnerMembership(tx, invite.partnerOrgId, contact.id, ctx, invite.displayRole);
      await emit(tx, {
        type: "partner.invite.accepted",
        entityId: invite.partnerOrgId,
        actor: memberActor(resolvedUserId),
        data: { inviteId: invite.id },
        request,
      });
    });
  } catch (e) {
    // @@unique([contactId, orgId]) — this contact is already a member of this org.
    if ((e as { code?: string })?.code === "P2002") {
      return { error: "This account is already a member of this organization" };
    }
    throw e;
  }

  return { userId: resolvedUserId, partnerOrgId: invite.partnerOrgId };
}

export async function revokePartnerInvite(
  params: { inviteId: string; partnerOrgId: string; actorUserId: string },
  request?: Request,
): Promise<InviteResult> {
  const res = await prisma.partnerInvite.updateMany({
    where: {
      id: params.inviteId,
      // Scope to the caller's org so a forged id can't revoke elsewhere.
      partnerOrgId: params.partnerOrgId,
      acceptedAt: null,
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });
  if (res.count !== 1) return { error: "Invite not found" };
  await logAuditEvent({
    action: "partner.invite.revoked",
    userId: params.actorUserId,
    targetId: params.partnerOrgId,
    metadata: { inviteId: params.inviteId },
    request,
  });
  return { ok: true };
}

export function listPendingInvites(partnerOrgId: string) {
  return prisma.partnerInvite.findMany({
    where: {
      partnerOrgId,
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      email: true,
      displayRole: true,
      expiresAt: true,
      createdAt: true,
    },
  });
}
