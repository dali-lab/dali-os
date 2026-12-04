import type { Prisma } from "~/generated/prisma/client";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

type Ctx = { actorId: string; request?: Request };

export async function createFormVersion(
  args: Ctx & { data: Prisma.FormVersionUncheckedCreateInput; afterCreate?: (db: EventTx) => Promise<void> },
  tx?: EventTx,
): Promise<{ id: string }> {
  return withEventsTx(tx, async (db) => {
    const version = await db.formVersion.create({ data: args.data, select: { id: true, versionNumber: true } });
    await emit(db, {
      type: "form.version_created",
      entityId: args.data.formId,
      actor: memberActor(args.actorId),
      data: { versionId: version.id, versionNumber: version.versionNumber },
      request: args.request,
    });
    await args.afterCreate?.(db);
    return { id: version.id };
  });
}

export async function updateFormVersion(
  args: Ctx & { formId: string; versionId: string; data: Prisma.FormVersionUncheckedUpdateInput },
  tx?: EventTx,
): Promise<void> {
  await withEventsTx(tx, async (db) => {
    const version = await db.formVersion.update({
      where: { id: args.versionId },
      data: args.data,
      select: { versionNumber: true },
    });
    await emit(db, {
      type: "form.version_updated",
      entityId: args.formId,
      actor: memberActor(args.actorId),
      data: { versionId: args.versionId, versionNumber: version.versionNumber },
      request: args.request,
    });
  });
}

export async function deleteFormVersion(
  args: Ctx & { formId: string; versionId: string },
  tx?: EventTx,
): Promise<void> {
  await withEventsTx(tx, async (db) => {
    const version = await db.formVersion.delete({ where: { id: args.versionId }, select: { versionNumber: true } });
    await emit(db, {
      type: "form.version_deleted",
      entityId: args.formId,
      actor: memberActor(args.actorId),
      data: { versionId: args.versionId, versionNumber: version.versionNumber },
      request: args.request,
    });
  });
}
