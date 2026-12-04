import { prisma } from "~/lib/db.server";

// A Core cohort is elected in Spring and serves S, X, F, W, then the next
// Spring as the handoff to the cohort after it. Writers fan a title out across
// all five terms; access reads only the current term (getCoreAccessTermIds).
// sortKey = year*10 + season digit (W=1, S=2, X=3, F=4).

function cycleStartSortKey(sk: number): number {
  const seasonDigit = sk % 10;
  return seasonDigit === 1 ? sk - 9 : sk - seasonDigit + 2;
}

export function cycleSortKeyRange(termSortKey: number): { gte: number; lt: number } {
  const start = cycleStartSortKey(termSortKey);
  return { gte: start, lt: start + 11 };
}

export async function coreCycleTermIds(termId: string): Promise<string[]> {
  const term = await prisma.term.findUnique({
    where: { id: termId },
    select: { sortKey: true },
  });
  if (!term) return [];
  const range = cycleSortKeyRange(term.sortKey);
  const terms = await prisma.term.findMany({
    where: { sortKey: { gte: range.gte, lt: range.lt } },
    select: { id: true },
  });
  return terms.map((t) => t.id);
}
