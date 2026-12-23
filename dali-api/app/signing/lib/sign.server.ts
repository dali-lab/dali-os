// Records a member's signature on a binding: writes the SigningSignature row
// with captured field values + a frozen archival body (values + resolved
// variables baked in), captures ip/user-agent, and audit-logs. Generalizes the
// confidentiality sign upsert.

import { prisma } from "~/lib/db.server";
import { afterCommit, emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { getClientIp } from "~/lib/request-meta";
import { fullName } from "~/lib/display";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import { bakeSigningBody, collectSigningFields } from "~/lib/signing-fields";
import { CLOSED_MESSAGE, closedReason } from "./closed";
import { resolveSigningVariablesForSigner } from "./variables.server";
import { sendSignatureReceipt } from "./notify.server";
import { invalidateLayoutCache } from "~/lib/layout-cache.server";

export interface RecordSignatureArgs {
  bindingId: string;
  signerUserId: string;
  fieldValues: Record<string, unknown>;
  request: Request;
  // "member" (a member or mentor) or "mentee" (a mentee countersigning). Only this role's fields are kept.
  roleKey?: string;
  // Whether to email the signer their thank-you receipt now. Defaults true.
  // The co-signed mentorship flow passes false so the route can defer the
  // mentor's receipt until the mentee countersigns and send both parties the
  // fully co-signed copy instead of a half-signed one.
  sendReceipt?: boolean;
  // Extra signing-context variables merged OVER the resolved member set before
  // baking the frozen body. Lets a caller outside the member/term context (a
  // partner contract, signed by a PartnerContact's User) supply tokens
  // resolveSigningVariablesForSigner has no way to know about (fee, orgName,
  // etc.) — caller-supplied keys win over the resolved defaults.
  variables?: Record<string, string>;
}

export type RecordSignatureResult =
  | { ok: true }
  | { ok: false; error: string };

export async function recordSignature(
  args: RecordSignatureArgs,
  tx?: EventTx,
): Promise<RecordSignatureResult> {
  const roleKey = args.roleKey ?? "member";
  const binding = await prisma.signingBinding.findUnique({
    where: { id: args.bindingId },
    select: {
      id: true,
      versionId: true,
      termId: true,
      scopeKey: true,
      rescindedAt: true,
      version: { select: { body: true } },
      document: { select: { name: true, requiresMenteeCountersign: true, archivedAt: true } },
      term: { select: { code: true } },
    },
  });
  if (!binding) return { ok: false, error: "Agreement not found." };
  const closed = closedReason(binding);
  if (closed) return { ok: false, error: CLOSED_MESSAGE[closed] };

  // Normalize the in-force body to block JSON first (legacy ProseMirror
  // version rows convert on read; fieldIds survive conversion 1:1) so every
  // NEW frozen snapshot is block JSON. Existing frozenBody rows are never
  // touched — they render via the legacy PM walker forever.
  const body = ensureBlocks(binding.version.body);
  const fields = collectSigningFields(body).filter(
    (f) => f.role === roleKey && f.type !== "adminSignatureField",
  );
  const ownFieldIds = new Set(fields.map((f) => f.fieldId));
  const fieldValues = Object.fromEntries(
    Object.entries(args.fieldValues).filter(([id]) => ownFieldIds.has(id)),
  );

  // Validate every required field for the acting role is filled.
  for (const f of fields) {
    if (!f.required) continue;
    const v = fieldValues[f.fieldId];
    const filled =
      f.type === "checkboxField" ? v === true || v === "true" : v != null && String(v).trim() !== "";
    if (!filled) return { ok: false, error: "Please complete all required fields before signing." };
  }

  // The typed-name affirmation is the signer's signature/initial field value;
  // fall back to their known name so the record is never blank.
  const sigField = fields.find((f) => f.type === "signatureField" || f.type === "initialField");
  let typedName = sigField ? String(fieldValues[sigField.fieldId] ?? "").trim() : "";
  if (!typedName) {
    const u = await prisma.user.findUnique({
      where: { id: args.signerUserId },
      select: { firstName: true, lastName: true },
    });
    typedName = u ? fullName(u) : "";
  }

  const resolvedVariables = await resolveSigningVariablesForSigner(args.signerUserId, {
    termCode: binding.term?.code ?? undefined,
    role: roleKey === "mentee" ? "mentee" : "member",
    termId: binding.termId ?? undefined,
    bindingId: binding.id,
    versionId: binding.versionId,
  });
  const variables = { ...resolvedVariables, ...(args.variables ?? {}) };
  const frozenBody = bakeSigningBody(body, {
    fieldValues,
    variables,
  });

  await withEventsTx(tx, async (db) => {
    const signature = await db.signingSignature.upsert({
      where: {
        bindingId_signerUserId_roleKey_versionId: {
          bindingId: args.bindingId,
          signerUserId: args.signerUserId,
          roleKey,
          versionId: binding.versionId,
        },
      },
      create: {
        bindingId: args.bindingId,
        versionId: binding.versionId,
        signerUserId: args.signerUserId,
        roleKey,
        typedName,
        ip: getClientIp(args.request) ?? null,
        userAgent: args.request.headers.get("user-agent") || null,
        fieldValues: fieldValues as object,
        frozenBody: frozenBody as object,
      },
      update: {
        signedAt: new Date(),
        typedName,
        ip: getClientIp(args.request) ?? null,
        userAgent: args.request.headers.get("user-agent") || null,
        fieldValues: fieldValues as object,
        frozenBody: frozenBody as object,
      },
      select: { id: true },
    });
    await emit(db, {
      type: "signing.signature.recorded",
      entityId: signature.id,
      actor: memberActor(args.signerUserId),
      data: { bindingId: args.bindingId, versionId: binding.versionId, roleKey },
      auditTargetId: args.bindingId,
      request: args.request,
    });
  });

  const menteeTermId = binding.termId;
  if (roleKey === "member" && binding.document.requiresMenteeCountersign && menteeTermId) {
    afterCommit(() => {
      void clearMenteeGates(args.signerUserId, menteeTermId).catch((err) =>
        console.error("[signing] mentee gate clear failed:", err),
      );
    });
  }

  // Email the signer a thank-you with a PDF copy attached — FIRE-AND-FORGET.
  // The signature is already durably recorded, and rendering the PDF (headless
  // Chromium) + sending the mail can take a couple seconds; the signer must not
  // wait on it. Runs in the background on the persistent server; errors are
  // logged, never surfaced (a receipt failure never fails the sign). Skipped
  // when the caller defers it (co-signed mentorship receipts, sent once both
  // parties have signed).
  if (args.sendReceipt ?? true) {
    afterCommit(() => {
      void sendSignatureReceipt({
        signerUserId: args.signerUserId,
        bindingId: args.bindingId,
        versionId: binding.versionId,
        documentName: binding.document.name,
        frozenBody,
      }).catch((err) => console.error("[signing] receipt send failed:", err));
    });
  }

  return { ok: true };
}

async function clearMenteeGates(mentorUserId: string, termId: string): Promise<void> {
  const pairs = await prisma.mentorshipPair.findMany({
    where: { mentorUserId, termId },
    select: { menteeUserId: true },
  });
  invalidateLayoutCache("gates", pairs.map((p) => p.menteeUserId));
}
