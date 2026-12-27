import { withEvents, type EventTx } from "~/lib/events/emit.server";

// Each conflict means another booking went through, so this is how many can
// beat one person to the same slot before they are turned away.
const ATTEMPTS = 20;

// Prisma reports one conflict three ways: by code, from a raw query, and bare when it surfaces at commit.
function lostToAnotherBooking(err: unknown): boolean {
  const { code, message = "" } = (err ?? {}) as { code?: string; message?: string };
  if (code === "P2010") return /\b(40001|40P01)\b/.test(message);
  return code === "P2034" || message === "TransactionWriteConflict";
}

/** Runs interview bookings one after another: waits its turn, and starts over when another booking got in first. */
export async function withBookingTransaction<T>(fn: (tx: EventTx) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await withEvents(fn, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 15_000 });
    } catch (err) {
      if (!lostToAnotherBooking(err) || attempt >= ATTEMPTS) throw err;
    }
  }
}
