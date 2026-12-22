import { prisma } from "~/lib/db.server";
import { getAgreementsOverview } from "./console.server";

const DAY_MS = 24 * 60 * 60_000;
export const SETUP_LEAD_MS = 14 * DAY_MS;
export const UNSIGNED_AFTER_MS = 14 * DAY_MS;

export type AgreementsNeedsCoreItem = {
  kind: "not-set-up" | "unsigned";
  documentId: string;
  documentName: string;
  term: { id: string; code: string };
  count: number;
  text: string;
};

/** Termly agreements Core has to act on: not set up near a term's start, or
 *  still unsigned two weeks in. Once and PerCycle documents raise nothing. */
export async function loadAgreementsNeedsCore(
  now = new Date(),
): Promise<{ count: number; items: AgreementsNeedsCoreItem[] }> {
  const terms = await prisma.term.findMany({
    where: { startDate: { lte: new Date(now.getTime() + SETUP_LEAD_MS) }, endDate: { gte: now } },
    orderBy: { sortKey: "asc" },
    select: { id: true, code: true, startDate: true },
  });
  const items: AgreementsNeedsCoreItem[] = [];

  for (const term of terms) {
    const overview = await getAgreementsOverview({ termId: term.id });
    for (const a of overview.agreements) {
      if (a.cadence !== "PerTerm") continue;
      const bindings = a.bindings.filter((b) => b.termId === term.id);

      if (a.publishedCount > 0 && (!a.rescinded || a.needsActivation) && (bindings.length === 0 || a.needsActivation)) {
        items.push({
          kind: "not-set-up",
          documentId: a.id,
          documentName: a.name,
          term: { id: term.id, code: term.code },
          count: 1,
          text: `${a.name} isn't set up for ${term.code}`,
        });
        continue;
      }

      if (term.startDate.getTime() + UNSIGNED_AFTER_MS > now.getTime()) continue;
      for (const b of bindings) {
        const unsigned = b.total === null ? 0 : b.total - b.signedCount;
        if (unsigned <= 0) continue;
        items.push({
          kind: "unsigned",
          documentId: a.id,
          documentName: a.name,
          term: { id: term.id, code: term.code },
          count: 1,
          text: `${a.name} has ${unsigned} unsigned for ${term.code}`,
        });
      }
    }
  }
  return { count: items.length, items };
}
