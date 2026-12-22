// Fires the "document.sign_request" notification to everyone in a newly in-force
// agreement's audience. Called when an admin puts a version in force (and by the
// signing-issuance job when it materializes a new period's binding). Only
// app-enforced documents are notified proactively; hiring-cycle confidentiality
// is caught by its own gate (its resolver enumerates no one here).

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { type EmailAttachment } from "~/lib/gmail";
import { getFrontendUrl } from "~/lib/app-env";
import { renderDocumentPdf, safeFilename } from "~/lib/pdf/document-pdf.server";
import type { PMNode } from "~/collab/export-html";
import type { DocBlock } from "~/collab/blocknote-server";
import { AUDIENCE_RESOLVERS } from "./audiences";
import { getSignedCopyBody } from "./state.server";
import { menteesOf, mentorsOf } from "./mentorship.server";
import { publishNotificationChange } from "~/lib/notify-stream.server";
import { invalidateLayoutCache } from "~/lib/layout-cache.server";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { renderFramedEmail } from "~/email/lib/layout.server";
import { escapeHtml } from "~/lib/email";
import { displayEmail } from "~/lib/display";

// Transactional, so it skips notification preferences; it still goes through the outbox.
export async function sendSignatureReceipt(args: {
  signerUserId: string;
  bindingId: string;
  // Pins the receipt's dedup to the in-force version so a re-published version
  // sends a fresh receipt (and a deferred co-signed receipt isn't shadowed by
  // an earlier version's). Optional for back-compat.
  versionId?: string;
  documentName: string;
  frozenBody: unknown;
  // Extra dedup discriminator. A mentor with several mentees gets one co-signed
  // copy per mentee, so their receipts pass the countersigning mentee's id here
  // to keep the per-(binding, version, signer) key from collapsing them into one.
  dedupExtra?: string;
}): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: args.signerUserId },
    select: {
      firstName: true,
      daliEmail: true,
      dartmouthEmail: true,
      personalEmail: true,
      netId: true,
    },
  });
  if (!user) return;
  const to = displayEmail(user) || null;
  if (!to) return;

  // Render the frozen archival body to a PDF copy. If it fails, still send the
  // thank-you (with a link) rather than nothing.
  let attachments: EmailAttachment[] | undefined;
  try {
    const pdf = await renderDocumentPdf(
      args.documentName,
      args.frozenBody as PMNode | DocBlock[],
    );
    attachments = [
      { filename: `${safeFilename(args.documentName, "agreement")}.pdf`, mimeType: "application/pdf", content: pdf },
    ];
  } catch (err) {
    console.error("[signing] receipt PDF render failed:", err);
  }

  const name = escapeHtml(args.documentName);
  const link = `${getFrontendUrl()}/sign/${args.bindingId}`;
  const whereIsIt = attachments
    ? "A copy of your signed agreement is attached to this email"
    : "Your signed agreement is available online";
  const mail = await renderFramedEmail(
    {
      subject: `Signed: ${args.documentName}`,
      preheader: `Your signed copy of ${args.documentName}.`,
      cta: { href: link, label: "View signed copy" },
      bodyHtml: [
        `<p style="margin:0 0 16px;">Hi ${escapeHtml(user.firstName)},</p>`,
        `<p style="margin:0;">Thanks for signing <strong>${name}</strong>. ${whereIsIt}, and it's always available in DALI OS.</p>`,
      ].join("\n"),
      text: [
        `Hi ${user.firstName},`,
        `Thanks for signing ${args.documentName}. ${whereIsIt}, and it's always available in DALI OS.`,
        `View signed copy: ${link}`,
      ].join("\n\n"),
    },
    // Transactional: a receipt for something you signed is not suppressible.
    { footer: "transactional", blocksSeed: "signing.receipt" },
  );

  const { id } = await enqueueOutbound({
    channel: "email",
    purpose: "General",
    dedupKey: `signing.receipt:${args.bindingId}:${args.versionId ?? "x"}:${args.signerUserId}${
      args.dedupExtra ? `:${args.dedupExtra}` : ""
    }`,
    target: to,
    recipientUserId: args.signerUserId,
    subject: mail.subject,
    bodyHtml: mail.html,
    bodyText: mail.text,
    attachments,
    eventType: "signing.receipt",
  });
  await drainNow([id]);
}

const REQUEST_EVENTS = ["document.sign_request", "document.countersign_request"];

const roundSuffix = (rescindCount: number) => (rescindCount > 0 ? `:r${rescindCount}` : "");

const reasonLine = (note: string | null | undefined) => (note ? `Reason: ${note}` : "");

async function askedToSign(bindingId: string): Promise<string[]> {
  const rows = await prisma.notification.findMany({
    where: { eventType: { in: REQUEST_EVENTS }, link: `/sign/${bindingId}` },
    distinct: ["recipientUserId"],
    select: { recipientUserId: true },
  });
  return rows.map((r) => r.recipientUserId);
}

async function priorSigners(bindingId: string): Promise<Set<string>> {
  const [asked, signed] = await Promise.all([
    askedToSign(bindingId),
    prisma.signingSignature.findMany({
      where: { bindingId, roleKey: "member" },
      select: { signerUserId: true },
    }),
  ]);
  return new Set([...asked, ...signed.map((s) => s.signerUserId)]);
}

export async function clearSignRequests(bindingId: string): Promise<void> {
  const where = {
    eventType: { in: REQUEST_EVENTS },
    link: `/sign/${bindingId}`,
    readAt: null,
  };
  const open = await prisma.notification.findMany({ where, select: { recipientUserId: true } });
  if (open.length === 0) return;
  await prisma.notification.updateMany({ where, data: { readAt: new Date() } });
  publishNotificationChange([...new Set(open.map((r) => r.recipientUserId))]);
}

export async function notifyRescinded(bindingId: string): Promise<number> {
  const binding = await prisma.signingBinding.findUnique({
    where: { id: bindingId },
    select: {
      versionId: true,
      rescindNote: true,
      rescindCount: true,
      document: { select: { name: true } },
    },
  });
  if (!binding) return 0;

  const [asked, signatures] = await Promise.all([
    askedToSign(bindingId),
    prisma.signingSignature.findMany({
      where: { bindingId, versionId: binding.versionId, roleKey: { in: ["member", "mentee"] } },
      select: { signerUserId: true },
    }),
  ]);
  await clearSignRequests(bindingId);
  invalidateLayoutCache("gates", asked);

  const signed = new Set(signatures.map((s) => s.signerUserId));
  const userIds = [...new Set([...asked, ...signed])];
  if (userIds.length === 0) return 0;
  await notify({
    eventType: "document.withdrawn",
    message: {
      vars: { itemTitle: binding.document.name, itemDetail: reasonLine(binding.rescindNote) },
      link: `/sign/${bindingId}`,
    },
    recipients: userIds.map((userId) => ({
      userId,
      copyKey: signed.has(userId) ? "document.withdrawn.signed" : "document.withdrawn",
      dedupKey: `signing.withdrawn:${bindingId}:${userId}${roundSuffix(binding.rescindCount)}`,
    })),
  });
  return userIds.length;
}

// Send the "please sign" notification to a binding's outstanding signers.
//
// Pass { update } when the version replaces another: anyone who dealt with the
// earlier one is told it changed.
//
// By DEFAULT this skips members already notified for THIS binding + in-force
// version, so re-issuing a term's agreements (e.g. after finalizing more teams)
// doesn't re-nudge members who were already asked and just haven't signed yet —
// only newly-added, still-unsigned members are reached. A NEW version in force
// has a different versionId, so its notified-set is empty and everyone is asked
// to re-sign. Pass { force: true } to re-nudge everyone outstanding regardless
// (the agreements console "remind" action does this on purpose).
export async function notifySignRequest(
  bindingId: string,
  opts: { force?: boolean; update?: { note: string | null } } = {},
): Promise<void> {
  const binding = await prisma.signingBinding.findUnique({
    where: { id: bindingId },
    select: {
      id: true,
      versionId: true,
      termId: true,
      rescindedAt: true,
      rescindCount: true,
      document: {
        select: { name: true, gateScope: true, audience: true, audienceGroupId: true },
      },
    },
  });
  if (!binding || binding.rescindedAt) return;
  if (binding.document.gateScope !== "App") return;

  // The document's audience, minus anyone who already signed the in-force version.
  const [audience, signed] = await Promise.all([
    AUDIENCE_RESOLVERS[binding.document.audience].listMembers({
      termId: binding.termId ?? undefined,
      audienceGroupId: binding.document.audienceGroupId,
    }),
    prisma.signingSignature.findMany({
      where: { bindingId, roleKey: "member", versionId: binding.versionId },
      select: { signerUserId: true },
    }),
  ]);
  const signedSet = new Set(signed.map((s) => s.signerUserId));
  const eligible = audience.filter((p) => !signedSet.has(p.id));
  if (eligible.length === 0) return;

  const asked = opts.update ? await priorSigners(bindingId) : new Set<string>();
  const updateVars = {
    itemTitle: binding.document.name,
    itemDetail: reasonLine(opts.update?.note),
  };

  // Idempotency is the notify() dedupKey. A per-(binding, version, signer)
  // forever key means re-issuing a term's agreements no-ops for members already
  // notified for the in-force version, while a NEW version in force (different
  // versionId) reaches everyone afresh. force → no key, so the console "remind"
  // re-nudges everyone still outstanding. (Replaced the SignRequestNotification
  // ledger, which did exactly this dedup.)
  await notify({
    eventType: "document.sign_request",
    message: {
      vars: { itemTitle: binding.document.name },
      link: `/sign/${bindingId}`,
      isTodo: true,
    },
    recipients: eligible.map((p) => ({
      userId: p.id,
      ...(asked.has(p.id) ? { copyKey: "document.sign_request.updated" as const, vars: updateVars } : {}),
      dedupKey: opts.force
        ? null
        : `signing.request:${bindingId}:${binding.versionId}:${p.id}${roundSuffix(binding.rescindCount)}`,
    })),
  });
}

// Ask a mentor's mentees to countersign the mentorship agreement the mentor
// just signed. Fired fire-and-forget from the sign action AFTER a mentor's
// signature is recorded (never from recordSignature itself — that's shared with
// MCP + the mentee's own sign). Idempotent: a per-(binding, version, mentee)
// forever dedupKey means a SECOND mentor signing later doesn't re-nudge a mentee
// already asked, and mentees who've already countersigned the in-force version
// are filtered out. No-op unless the document opts in.
export async function notifyCountersignRequest(
  bindingId: string,
  mentorUserId: string,
): Promise<void> {
  const binding = await prisma.signingBinding.findUnique({
    where: { id: bindingId },
    select: {
      id: true,
      versionId: true,
      termId: true,
      rescindCount: true,
      document: { select: { name: true, gateScope: true, requiresMenteeCountersign: true } },
    },
  });
  if (!binding || !binding.termId) return;
  if (binding.document.gateScope !== "App" || !binding.document.requiresMenteeCountersign) return;

  const [pairedMentees, countersigned] = await Promise.all([
    menteesOf(mentorUserId, binding.termId),
    prisma.signingSignature.findMany({
      where: { bindingId, roleKey: "mentee", versionId: binding.versionId },
      select: { signerUserId: true },
    }),
  ]);
  const done = new Set(countersigned.map((s) => s.signerUserId));
  const menteeIds = pairedMentees.filter((id) => !done.has(id));
  if (menteeIds.length === 0) return;

  await notify({
    eventType: "document.countersign_request",
    message: {
      vars: { itemTitle: binding.document.name },
      link: `/sign/${bindingId}`,
      isTodo: true,
    },
    recipients: menteeIds.map((userId) => ({
      userId,
      dedupKey: `countersign.request:${bindingId}:${binding.versionId}:${userId}${roundSuffix(binding.rescindCount)}`,
    })),
  });
}

// Send the fully co-signed receipt to a mentee who just countersigned AND to
// each of their mentors who has signed the in-force version — the mentor's
// deferred receipt, now that both signatures exist. Every recipient's PDF is
// composed via getSignedCopyBody so it shows both parties. Fire-and-forget;
// sendSignatureReceipt dedups per (binding, version, recipient), so a mentor
// with several mentees is emailed once (on the first countersignature). No-op
// unless the document opts in.
export async function sendCoSignedReceipts(
  bindingId: string,
  menteeUserId: string,
): Promise<void> {
  const binding = await prisma.signingBinding.findUnique({
    where: { id: bindingId },
    select: {
      versionId: true,
      termId: true,
      document: { select: { name: true, requiresMenteeCountersign: true } },
    },
  });
  if (!binding || !binding.document.requiresMenteeCountersign) return;
  const documentName = binding.document.name;

  const send = async (
    userId: string,
    roleKey: string,
    counterpartUserId?: string,
    dedupExtra?: string,
  ) => {
    const body = await getSignedCopyBody(bindingId, userId, roleKey, counterpartUserId);
    if (body == null) return;
    await sendSignatureReceipt({
      signerUserId: userId,
      bindingId,
      versionId: binding.versionId,
      documentName,
      frozenBody: body,
      dedupExtra,
    });
  };

  // The mentee's own co-signed copy (shows their mentor's signature).
  await send(menteeUserId, "mentee").catch((err) =>
    console.error("[signing] mentee co-signed receipt failed:", err),
  );

  // Their mentor(s) who have already signed the in-force version. Each is sent a
  // copy showing THIS mentee's countersignature, deduped per (mentor, mentee) so
  // a mentor with several mentees receives one co-signed copy for each rather
  // than only the first mentee to countersign (one shared binding, so without
  // this the copy overlay + receipt dedup both collapse to the earliest signer).
  if (!binding.termId) return;
  const mentorIds = await mentorsOf(menteeUserId, binding.termId);
  if (mentorIds.length === 0) return;
  const signedMentors = await prisma.signingSignature.findMany({
    where: {
      bindingId,
      roleKey: "member",
      versionId: binding.versionId,
      signerUserId: { in: mentorIds },
    },
    select: { signerUserId: true },
  });
  for (const m of signedMentors) {
    await send(m.signerUserId, "member", menteeUserId, menteeUserId).catch((err) =>
      console.error("[signing] mentor co-signed receipt failed:", err),
    );
  }
}
