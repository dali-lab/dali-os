
import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { resolveAdminScope } from "./scope.server";
import { applyAdminSignatures } from "./presign.server";
import { notifySignRequest } from "./notify.server";

export type ActivateResult = { ok: true; bindingId: string } | { error: string };

export async function activateVersion(opts: {
  documentId: string;
  versionId: string;
  // null when the signing-issuance job activates on a schedule.
  userId: string | null;
  termId?: string;
  request?: Request;
}): Promise<ActivateResult> {
  const { documentId, versionId, userId, termId, request } = opts;

  const version = await prisma.signingDocumentVersion.findUnique({
    where: { id: versionId },
    select: { publishedAt: true, body: true, documentId: true },
  });
  if (!version || version.documentId !== documentId) return { error: "Version not found." };
  if (!version.publishedAt) return { error: "Publish the version before putting it in force." };

  const doc = await prisma.signingDocument.findUniqueOrThrow({
    where: { id: documentId },
    select: { cadence: true },
  });
  const scope = await resolveAdminScope(doc, { termId });
  if ("error" in scope) return { error: scope.error };

  // One binding per (document, scopeKey): re-activating swaps the version.
  const bound = await prisma.signingBinding.upsert({
    where: { documentId_scopeKey: { documentId, scopeKey: scope.scopeKey } },
    create: {
      documentId,
      versionId,
      scopeKey: scope.scopeKey,
      termId: scope.termId ?? null,
      cycleId: scope.cycleId ?? null,
    },
    update: { versionId },
    select: { id: true },
  });
  // Record the pre-signed staff counter-signatures configured in the body.
  await applyAdminSignatures({ bindingId: bound.id, versionId, body: version.body });
  await logAuditEvent({
    action: "signing.bind",
    userId,
    targetId: documentId,
    metadata: { versionId, scopeKey: scope.scopeKey },
    request,
  });
  await notifySignRequest(bound.id);
  return { ok: true, bindingId: bound.id };
}

export type PublishResult = { ok: true } | { error: string };

export async function publishVersion(opts: {
  documentId: string;
  versionId: string;
  userId: string;
  request?: Request;
}): Promise<PublishResult> {
  const { documentId, versionId, userId, request } = opts;
  const version = await prisma.signingDocumentVersion.findUnique({
    where: { id: versionId },
    select: { documentId: true, publishedAt: true },
  });
  if (!version || version.documentId !== documentId) return { error: "Version not found." };
  if (version.publishedAt) return { ok: true };
  await prisma.signingDocumentVersion.update({
    where: { id: versionId },
    data: { publishedAt: new Date() },
  });
  await logAuditEvent({
    action: "signing.publish",
    userId,
    targetId: documentId,
    metadata: { versionId },
    request,
  });
  return { ok: true };
}
