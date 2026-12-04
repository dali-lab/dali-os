import { prisma } from "~/lib/db.server";
import type { Prisma } from "~/generated/prisma/client";
import type { SigningAudience, SigningCadence, SigningGateScope } from "~/generated/prisma/enums";
import { slugify } from "~/booking/lib/slug";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

type Ctx = { actorId: string; request?: Request };

export async function uniqueAgreementSlug(name: string): Promise<string> {
  const base = slugify(name) || "agreement";
  let slug = base;
  for (let n = 2; await prisma.signingDocument.findUnique({ where: { slug }, select: { id: true } }); n++) {
    slug = `${base}-${n}`;
  }
  return slug;
}

export async function createSigningDocument(
  args: Ctx & {
    name: string;
    gateScope: SigningGateScope;
    audience: SigningAudience;
    audienceGroupId?: string | null;
    cadence: SigningCadence;
    kind?: "PartnerContract" | null;
    folderPageId: string | null;
  },
  tx?: EventTx,
) {
  const slug = await uniqueAgreementSlug(args.name);
  return withEventsTx(tx, async (db) => {
    const doc = await db.signingDocument.create({
      data: {
        name: args.name,
        slug,
        gateScope: args.gateScope,
        audience: args.audience,
        ...(args.audienceGroupId !== undefined ? { audienceGroupId: args.audienceGroupId } : {}),
        cadence: args.cadence,
        ...(args.kind !== undefined ? { kind: args.kind } : {}),
        folderPageId: args.folderPageId,
      },
      select: { id: true },
    });
    await emit(db, {
      type: "signing.document.created",
      entityId: doc.id,
      actor: memberActor(args.actorId),
      data: { gateScope: args.gateScope, audience: args.audience, cadence: args.cadence },
      auditMetadata: { name: args.name },
      request: args.request,
    });
    return doc;
  });
}

export async function renameAgreement(
  opts: { documentId: string; name: string; userId: string; request?: Request },
  tx?: EventTx,
): Promise<{ ok: true } | { error: string }> {
  const name = opts.name.trim();
  if (!name) return { error: "Name is required" };
  const before = await prisma.signingDocument.findUnique({ where: { id: opts.documentId }, select: { name: true } });
  await withEventsTx(tx, async (db) => {
    await db.signingDocument.update({ where: { id: opts.documentId }, data: { name } });
    await emit(db, {
      type: "signing.document.renamed",
      entityId: opts.documentId,
      actor: memberActor(opts.userId),
      data: {},
      auditMetadata: { name, before: before?.name ?? null },
      request: opts.request,
    });
  });
  return { ok: true };
}

export type SigningDocumentConfig = Partial<{
  gateScope: SigningGateScope;
  audience: SigningAudience;
  cadence: SigningCadence;
  audienceGroupId: string | null;
  requiresMenteeCountersign: boolean;
  kind: "PartnerContract" | null;
}>;

export async function configureSigningDocument(
  args: Ctx & { documentId: string; data: SigningDocumentConfig },
  tx?: EventTx,
) {
  await withEventsTx(tx, async (db) => {
    await db.signingDocument.update({ where: { id: args.documentId }, data: args.data });
    await emit(db, {
      type: "signing.document.configured",
      entityId: args.documentId,
      actor: memberActor(args.actorId),
      data: { fields: Object.keys(args.data) },
      auditMetadata: args.data as unknown as Record<string, Prisma.InputJsonValue>,
      request: args.request,
    });
  });
}

export async function setSigningDocumentArchived(
  args: Ctx & { documentId: string; archived: boolean },
  tx?: EventTx,
) {
  await withEventsTx(tx, async (db) => {
    await db.signingDocument.update({
      where: { id: args.documentId },
      data: { archivedAt: args.archived ? new Date() : null },
    });
    const actor = memberActor(args.actorId);
    if (args.archived) {
      await emit(db, { type: "signing.document.archived", entityId: args.documentId, actor, data: {}, request: args.request });
    } else {
      await emit(db, { type: "signing.document.unarchived", entityId: args.documentId, actor, data: {}, request: args.request });
    }
  });
}

export async function saveSigningVersion(
  args: Ctx & { documentId: string; body: unknown; roles: string[]; publishNow?: boolean },
  tx?: EventTx,
): Promise<{ versionId: string; updated: boolean }> {
  const last = await prisma.signingDocumentVersion.findFirst({
    where: { documentId: args.documentId },
    orderBy: { versionNumber: "desc" },
    select: { id: true, versionNumber: true, publishedAt: true, _count: { select: { signatures: true } } },
  });
  const actor = memberActor(args.actorId);
  return withEventsTx(tx, async (db) => {
    if (!args.publishNow && last && !last.publishedAt && last._count.signatures === 0) {
      await db.signingDocumentVersion.update({
        where: { id: last.id },
        data: { body: args.body as object, roles: args.roles, createdById: args.actorId },
      });
      await emit(db, {
        type: "signing.version.updated",
        entityId: last.id,
        actor,
        data: { documentId: args.documentId },
        request: args.request,
      });
      return { versionId: last.id, updated: true };
    }
    const versionNumber = (last?.versionNumber ?? 0) + 1;
    const created = await db.signingDocumentVersion.create({
      data: {
        documentId: args.documentId,
        versionNumber,
        body: args.body as object,
        roles: args.roles,
        ...(args.publishNow ? { publishedAt: new Date() } : {}),
        createdById: args.actorId,
      },
      select: { id: true },
    });
    await emit(db, {
      type: "signing.version.created",
      entityId: created.id,
      actor,
      data: { documentId: args.documentId, versionNumber, published: !!args.publishNow },
      request: args.request,
    });
    return { versionId: created.id, updated: false };
  });
}

export type DeleteDraftResult = { ok: true } | { error: "not-found" | "in-use" };

export async function deleteDraftVersion(
  args: Ctx & { documentId: string; versionId: string },
  tx?: EventTx,
): Promise<DeleteDraftResult> {
  const version = await prisma.signingDocumentVersion.findUnique({
    where: { id: args.versionId },
    select: {
      documentId: true,
      publishedAt: true,
      _count: { select: { signatures: true, bindings: true } },
    },
  });
  if (!version || version.documentId !== args.documentId) return { error: "not-found" };
  if (version.publishedAt || version._count.signatures > 0 || version._count.bindings > 0) {
    return { error: "in-use" };
  }
  await withEventsTx(tx, async (db) => {
    await db.signingDocumentVersion.delete({ where: { id: args.versionId } });
    await emit(db, {
      type: "signing.version.deleted",
      entityId: args.versionId,
      actor: memberActor(args.actorId),
      data: { documentId: args.documentId },
      request: args.request,
    });
  });
  return { ok: true };
}
