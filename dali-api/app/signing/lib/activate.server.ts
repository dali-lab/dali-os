import { prisma } from "~/lib/db.server";
import { SYSTEM, emit, memberActor, withEvents, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { cleanNote } from "./closed";
import { resolveAdminScope } from "./scope.server";
import { applyAdminSignatures } from "./presign.server";
import { clearSignRequests, notifySignRequest } from "./notify.server";

export type ActivateResult = { ok: true; bindingId: string } | { error: string };

const actorOf = (userId: string | null) => (userId ? memberActor(userId) : SYSTEM);

const IN_FORCE = { rescindedAt: null, rescindNote: null };

export async function bindVersion(
  args: {
    documentId: string;
    versionId: string;
    scopeKey: string;
    termId?: string | null;
    cycleId?: string | null;
    bindingId?: string;
    userId: string | null;
    request?: Request;
  },
  tx?: EventTx,
): Promise<{ id: string }> {
  return withEventsTx(tx, async (db) => {
    const select = { id: true } as const;
    const bound = args.bindingId
      ? await db.signingBinding.update({
          where: { id: args.bindingId },
          data: { versionId: args.versionId, documentId: args.documentId, scopeKey: args.scopeKey, ...IN_FORCE },
          select,
        })
      : await db.signingBinding.upsert({
          where: { documentId_scopeKey: { documentId: args.documentId, scopeKey: args.scopeKey } },
          create: {
            documentId: args.documentId,
            versionId: args.versionId,
            scopeKey: args.scopeKey,
            termId: args.termId ?? null,
            cycleId: args.cycleId ?? null,
          },
          update: { versionId: args.versionId, ...IN_FORCE },
          select,
        });
    await emit(db, {
      type: "signing.binding.set",
      entityId: bound.id,
      actor: actorOf(args.userId),
      data: { documentId: args.documentId, versionId: args.versionId, scopeKey: args.scopeKey },
      request: args.request,
    });
    return bound;
  });
}

export async function unbindVersion(
  args: { bindingId: string; documentId: string; scopeKey: string; userId: string | null; request?: Request },
  tx?: EventTx,
) {
  await withEventsTx(tx, async (db) => {
    await db.signingBinding.delete({ where: { id: args.bindingId } });
    await emit(db, {
      type: "signing.binding.removed",
      entityId: args.bindingId,
      actor: actorOf(args.userId),
      data: { documentId: args.documentId, scopeKey: args.scopeKey },
      request: args.request,
    });
  });
}

export async function activateVersion(opts: {
  documentId: string;
  versionId: string;
  // null when the signing-issuance job activates on a schedule.
  userId: string | null;
  termId?: string;
  // Told to people who were asked to sign the version this one replaces.
  note?: string | null;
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

  const previous = await prisma.signingBinding.findUnique({
    where: { documentId_scopeKey: { documentId, scopeKey: scope.scopeKey } },
    select: { versionId: true },
  });
  const replacesVersion = !!previous && previous.versionId !== versionId;

  const bound = await withEvents(async (db) => {
    const binding = await bindVersion(
      {
        documentId,
        versionId,
        scopeKey: scope.scopeKey,
        termId: scope.termId ?? null,
        cycleId: scope.cycleId ?? null,
        userId,
        request,
      },
      db,
    );
    await applyAdminSignatures({ bindingId: binding.id, versionId, body: version.body }, db);
    return binding;
  });
  if (replacesVersion) await clearSignRequests(bound.id);
  await notifySignRequest(bound.id, replacesVersion ? { update: { note: cleanNote(opts.note) } } : {});
  return { ok: true, bindingId: bound.id };
}

export type PublishResult = { ok: true } | { error: string };

export async function publishVersion(
  opts: {
    documentId: string;
    versionId: string;
    userId: string;
    request?: Request;
  },
  tx?: EventTx,
): Promise<PublishResult> {
  const { documentId, versionId, userId, request } = opts;
  const version = await prisma.signingDocumentVersion.findUnique({
    where: { id: versionId },
    select: { documentId: true, publishedAt: true },
  });
  if (!version || version.documentId !== documentId) return { error: "Version not found." };
  if (version.publishedAt) return { ok: true };
  await withEventsTx(tx, async (db) => {
    await db.signingDocumentVersion.update({
      where: { id: versionId },
      data: { publishedAt: new Date() },
    });
    await emit(db, {
      type: "signing.version.published",
      entityId: versionId,
      actor: memberActor(userId),
      data: { documentId },
      request,
    });
  });
  return { ok: true };
}
