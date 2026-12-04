import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { emit, memberActor, SYSTEM, withEventsTx, type EventTx } from "~/lib/events/emit.server";

export type ContactCtx = { actorUserId: string | null; request?: Request; via?: string };

const actorFor = (ctx: ContactCtx) => (ctx.actorUserId ? memberActor(ctx.actorUserId) : SYSTEM);
const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);

export async function createPartnerContact(
  data: Prisma.PartnerContactUncheckedCreateInput,
  ctx: ContactCtx,
  tx?: EventTx,
): Promise<{ id: string; name: string }> {
  return withEventsTx(tx, async (db) => {
    const row = await db.partnerContact.create({ data, select: { id: true, name: true } });
    await emit(db, {
      type: "partner.contact.created",
      entityId: row.id,
      actor: actorFor(ctx),
      data: ctx.via ? { via: ctx.via } : {},
      request: ctx.request,
    });
    return row;
  });
}

export async function updatePartnerContact(
  id: string,
  data: Prisma.PartnerContactUncheckedUpdateInput,
  ctx: ContactCtx,
  tx?: EventTx,
): Promise<void> {
  await withEventsTx(tx, async (db) => {
    await db.partnerContact.update({ where: { id }, data });
    await emit(db, {
      type: "partner.contact.updated",
      entityId: id,
      actor: actorFor(ctx),
      data: { fields: Object.keys(data) },
      request: ctx.request,
    });
  });
}

export async function upsertPartnerContactByEmail(
  args: {
    email: string;
    create: { name: string; userId?: string | null };
    update?: { name?: string; userId?: string };
  },
  ctx: ContactCtx,
  tx?: EventTx,
): Promise<{ id: string }> {
  const existing = await prisma.partnerContact.findUnique({
    where: { email: args.email },
    select: { id: true, name: true, userId: true },
  });
  if (!existing) {
    return createPartnerContact({ email: args.email, ...args.create }, ctx, tx);
  }
  const changes: { name?: string; userId?: string } = {};
  if (args.update?.name !== undefined && !same(existing.name, args.update.name)) changes.name = args.update.name;
  if (args.update?.userId !== undefined && !same(existing.userId, args.update.userId)) changes.userId = args.update.userId;
  if (Object.keys(changes).length > 0) await updatePartnerContact(existing.id, changes, ctx, tx);
  return { id: existing.id };
}
