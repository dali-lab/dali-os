import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { emit, memberActor, SYSTEM, withEventsTx, type EventTx } from "~/lib/events/emit.server";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export async function updateCycle(
  args: {
    cycleId: string;
    data: Prisma.ApplicationCycleUncheckedUpdateInput;
    actorId?: string | null;
    request?: Request;
  },
  tx?: EventTx,
): Promise<string[]> {
  const keys = Object.keys(args.data);
  const before = (await prisma.applicationCycle.findFirst({
    where: { id: args.cycleId },
    select: Object.fromEntries(keys.map((k) => [k, true])),
  })) as Record<string, unknown> | null;
  const fields = before
    ? keys.filter((k) => !same(before[k], (args.data as Record<string, unknown>)[k]))
    : keys;
  if (fields.length === 0) return [];
  await withEventsTx(tx, async (db) => {
    await db.applicationCycle.update({ where: { id: args.cycleId }, data: args.data });
    await emit(db, {
      type: "hiring.cycle.updated",
      entityId: args.cycleId,
      actor: args.actorId ? memberActor(args.actorId) : SYSTEM,
      data: { cycleId: args.cycleId, fields },
      request: args.request,
    });
  });
  return fields;
}
