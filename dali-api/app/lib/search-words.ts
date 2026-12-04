export const MAX_WORDS = 4;

export type Like = { contains: string; mode: "insensitive" };

const NON_WORD = /[^\p{L}\p{N}]+/u;

export function queryWords(q: string): string[] {
  return q.toLowerCase().split(NON_WORD).filter(Boolean).slice(0, MAX_WORDS);
}

export function wordClauses<T>(q: string, fields: (like: Like) => T[]): { OR: T[] }[] {
  const words = queryWords(q);
  return (words.length ? words : [q.trim().toLowerCase()]).map((word) => ({
    OR: fields({ contains: word, mode: "insensitive" }),
  }));
}
