import { prisma } from "~/lib/db.server";
import type { EmailSendPurpose } from "~/generated/prisma/client";
import { decrypt, encrypt, isEncrypted } from "~/calendar/lib/calendar-crypto.server";
import { GMAIL_READONLY_SCOPE, GOOGLE_CALENDAR_SCOPE } from "~/lib/google-oauth";

// Purpose-keyed Gmail send-as identities (GmailIntegration rows, connected
// via /admin/authorize-gmail?purpose=…). Every outbound-email call site
// resolves its sender here by purpose — Hiring, Education, Partners, or
// General (notify()/digests).

// Rows saved before tokens were encrypted hold the bare token until the retention job rewrites them.
function openToken(stored: string): string {
  return isEncrypted(stored) ? decrypt(stored) : stored;
}

export async function encryptStoredSenderTokens(): Promise<number> {
  const rows = await prisma.gmailIntegration.findMany({ select: { id: true, oauthTokens: true } });
  let encrypted = 0;
  for (const row of rows) {
    if (isEncrypted(row.oauthTokens)) continue;
    const { count } = await prisma.gmailIntegration.updateMany({
      where: { id: row.id, oauthTokens: row.oauthTokens },
      data: { oauthTokens: encrypt(row.oauthTokens) },
    });
    encrypted += count;
  }
  return encrypted;
}

export type ResolvedSender = {
  /** GmailIntegration row id of the identity actually used (own or fallback). */
  id: string;
  /** OAuth refresh token — passed to sendEmail as `refreshToken`. */
  refreshToken: string;
  /** The account the token authenticates as — passed to sendEmail as `from`. */
  sendAsEmail: string;
};

/**
 * Resolves the connected integration that should send a purpose's mail. A
 * purpose with no row of its own falls back to Hiring — the applications@
 * integration predates purposes and is the only one guaranteed connected —
 * so an area's mail keeps flowing until ops links its dedicated account.
 *
 * Returns the sender's own `sendAsEmail` so callers can stamp `from` correctly:
 * sendEmail targets the `me` mailbox, so `from` MUST match the token's account
 * or Gmail rejects the send.
 */
export async function getSender(
  purpose: EmailSendPurpose,
): Promise<ResolvedSender | null> {
  const select = { id: true, oauthTokens: true, sendAsEmail: true } as const;
  const row = await prisma.gmailIntegration.findFirst({
    where: { purpose, enabled: true },
    orderBy: { linkedAt: "desc" },
    select,
  });
  const resolved =
    row ??
    (purpose === "Hiring"
      ? null
      : await prisma.gmailIntegration.findFirst({
          where: { purpose: "Hiring", enabled: true },
          orderBy: { linkedAt: "desc" },
          select,
        }));
  if (!resolved) return null;
  return {
    id: resolved.id,
    refreshToken: openToken(resolved.oauthTokens),
    sendAsEmail: resolved.sendAsEmail,
  };
}

/**
 * Refresh token only, for callers that always send as applications@ (the
 * default `from`) and don't need the identity. Thin wrapper over getSender().
 */
export async function getSenderRefreshToken(
  purpose: EmailSendPurpose,
): Promise<string | null> {
  return (await getSender(purpose))?.refreshToken ?? null;
}

/**
 * Best-effort record of whether a sender's last send worked, surfaced on the
 * Admin → Email Senders page. Never throws — a health-write failure must not
 * break (or mask) the actual send.
 */
export async function noteSenderHealth(
  id: string,
  error: string | null,
): Promise<void> {
  await prisma.gmailIntegration
    .update({
      where: { id },
      data: error
        ? { syncError: error.slice(0, 500) }
        : { syncError: null, lastUsedAt: new Date() },
    })
    .catch(() => {});
}

/**
 * The Hiring identity (applications@dali.dartmouth.edu). Kept under its
 * historical name — hiring call sites read as "the applications sender".
 */
export async function getApplicationsGmailRefreshToken(): Promise<string | null> {
  return getSenderRefreshToken("Hiring");
}

/** Whether a purpose has its own connected, enabled integration (no fallback). */
export async function isSenderConnected(purpose: EmailSendPurpose): Promise<boolean> {
  const row = await prisma.gmailIntegration.findFirst({
    where: { purpose, enabled: true },
    select: { id: true },
  });
  return row !== null;
}

/**
 * Returns whether the Applications Gmail integration is connected and
 * enabled. Used by the email-templates UI's "Gmail connected" indicator.
 */
export async function isApplicationsGmailConnected(): Promise<boolean> {
  return isSenderConnected("Hiring");
}

/**
 * The identity for READING a shared mailbox: the enabled integration for
 * `purpose` that sends as `address` and was granted gmail.readonly. Defaults
 * to Hiring so existing callers (the applications@ index) are unchanged; the
 * partners@ index job passes "Partners". Null until an admin reconnects it
 * with the read scope (Admin → Email senders → Reconnect).
 */
export async function getMailboxReader(
  address: string,
  purpose: EmailSendPurpose = "Hiring",
): Promise<{ id: string; refreshToken: string } | null> {
  const row = await prisma.gmailIntegration.findFirst({
    where: {
      purpose,
      enabled: true,
      sendAsEmail: { equals: address, mode: "insensitive" },
      scopes: { has: GMAIL_READONLY_SCOPE },
    },
    orderBy: { linkedAt: "desc" },
    select: { id: true, oauthTokens: true },
  });
  return row ? { id: row.id, refreshToken: openToken(row.oauthTokens) } : null;
}

/**
 * The Hiring identity, when it authenticates as `address` and was granted the
 * Calendar scope. Online interviews host their Meet events on it. Null until
 * it is connected (Admin → Email senders) with Calendar access.
 */
export async function getHiringCalendarSender(
  address: string,
): Promise<{ id: string; refreshToken: string } | null> {
  const row = await prisma.gmailIntegration.findFirst({
    where: {
      purpose: "Hiring",
      enabled: true,
      sendAsEmail: { equals: address, mode: "insensitive" },
      scopes: { has: GOOGLE_CALENDAR_SCOPE },
    },
    orderBy: { linkedAt: "desc" },
    select: { id: true, oauthTokens: true },
  });
  return row ? { id: row.id, refreshToken: openToken(row.oauthTokens) } : null;
}

/** A purpose's own sender when it was granted Calendar access. No fallback to
 *  another purpose, so invites never come from an unrelated mailbox. */
export async function getCalendarSender(
  purpose: EmailSendPurpose,
): Promise<{ id: string; refreshToken: string; sendAsEmail: string } | null> {
  const row = await prisma.gmailIntegration.findFirst({
    where: { purpose, enabled: true, scopes: { has: GOOGLE_CALENDAR_SCOPE } },
    orderBy: { linkedAt: "desc" },
    select: { id: true, oauthTokens: true, sendAsEmail: true },
  });
  return row ? { id: row.id, refreshToken: openToken(row.oauthTokens), sendAsEmail: row.sendAsEmail } : null;
}

/** All integrations for the admin Email Senders page, newest first. */
export async function listSenderIntegrations() {
  return prisma.gmailIntegration.findMany({
    orderBy: { linkedAt: "desc" },
    select: {
      id: true,
      purpose: true,
      sendAsEmail: true,
      enabled: true,
      linkedAt: true,
      lastUsedAt: true,
      syncError: true,
      dailyCap: true,
      scopes: true,
    },
  });
}
