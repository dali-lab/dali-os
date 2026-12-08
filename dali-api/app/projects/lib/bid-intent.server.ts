import { prisma } from "~/lib/db.server";
import { intentAnswer, type IntentAnswer } from "./bid-intent";

/** Each member's latest intent for a term, across every cycle that asked about it. */
export async function loadTermIntents(termId: string): Promise<Map<string, IntentAnswer>> {
  const rows = await prisma.intentToWork.findMany({
    where: { termId },
    select: { userId: true, status: true },
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
  });
  const out = new Map<string, IntentAnswer>();
  for (const r of rows) out.set(r.userId, intentAnswer(r.status));
  return out;
}

/** Everyone with a bid for the term: the bound form, plus any other bid forms Core listed. */
export async function loadBidderIds(b: { cycleId: string; otherBidFormIds: string[] }): Promise<Set<string>> {
  const subs = await prisma.formSubmission.findMany({
    where: {
      userId: { not: null },
      OR: [
        { staffingCycleId: b.cycleId, slot: "project-bids" },
        ...(b.otherBidFormIds.length > 0 ? [{ formId: { in: b.otherBidFormIds }, staffingCycleId: null }] : []),
      ],
    },
    select: { userId: true },
    distinct: ["userId"],
  });
  return new Set(subs.flatMap((s) => (s.userId ? [s.userId] : [])));
}

/** Who bids are expected from: the term's roster, plus anyone who said yes or unsure. */
export function bidExpectedIds(rosterIds: string[] | null, intents: Map<string, IntentAnswer>): string[] | null {
  const fromIntent = [...intents].filter(([, a]) => a === "yes" || a === "unsure").map(([id]) => id);
  if (!rosterIds && fromIntent.length === 0) return null;
  return [...new Set([...(rosterIds ?? []), ...fromIntent])];
}
