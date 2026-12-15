import type { Prisma } from "~/generated/prisma/client";
import { emit, withEventsTx, type ActorInput, type EventTx } from "~/lib/events/emit.server";

export async function recordChargeMatch(
  args: {
    expenseId: string;
    chargeId: string;
    where: Prisma.ExpenseWhereInput;
    actor: ActorInput;
  },
  tx?: EventTx,
): Promise<boolean> {
  return withEventsTx(tx, async (db) => {
    const r = await db.expense.updateMany({
      where: { ...args.where, id: args.expenseId },
      data: { statementChargeId: args.chargeId },
    });
    if (r.count !== 1) return false;
    await emit(db, {
      type: "expense.charge.matched",
      entityId: args.expenseId,
      actor: args.actor,
      data: { chargeId: args.chargeId, auto: "kind" in args.actor && args.actor.kind === "system" },
    });
    return true;
  });
}
