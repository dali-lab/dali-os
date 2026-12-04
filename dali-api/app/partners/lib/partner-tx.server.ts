import type { Prisma } from "~/generated/prisma/client";
import { withEventsTx, type EventTx } from "~/lib/events/emit.server";

function isEventTx(db: Prisma.TransactionClient): db is EventTx {
  return typeof (db as { $connect?: unknown }).$connect !== "function";
}

export function withPartnerTx<T>(db: Prisma.TransactionClient, fn: (tx: EventTx) => Promise<T>): Promise<T> {
  return withEventsTx(isEventTx(db) ? db : undefined, fn);
}
