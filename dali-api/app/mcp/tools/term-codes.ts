import { prisma } from "~/lib/db.server";
import { McpInvalidError } from "../errors";

export type ResolvedTerm = { id: string; code: string; sortKey: number };

export async function resolveTermCodes(codes: string[]): Promise<ResolvedTerm[]> {
  const wanted = [...new Set(codes.map((c) => c.trim().toUpperCase()))];
  const terms = await prisma.term.findMany({
    where: { code: { in: wanted } },
    select: { id: true, code: true, sortKey: true },
  });
  const known = new Set(terms.map((t) => t.code));
  const unknown = wanted.filter((c) => !known.has(c));
  if (unknown.length) {
    throw new McpInvalidError(`Unknown term codes: ${unknown.join(", ")}. list_terms returns the valid codes.`);
  }
  return terms.sort((a, b) => a.sortKey - b.sortKey);
}
