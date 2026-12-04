import type { Prisma } from "~/generated/prisma/client";
import { withEventsTx, type EventTx } from "~/lib/events/emit.server";

export function withPartnerTx<T>(db: Prisma.TransactionClient, fn: (tx: EventTx) => Promise<T>): Promise<T> {
  const isGlobalClient = typeof (db as { $connect?: unknown }).$connect === "function";
  return withEventsTx(isGlobalClient ? undefined : (db as EventTx), fn);
}
