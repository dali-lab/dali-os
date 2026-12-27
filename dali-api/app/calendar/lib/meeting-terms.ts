export const LAB_TERMS = [
  "DALI",
  "DALI Lab",
  "DALI OS",
  "Dartmouth",
  "Technigala",
  "Core",
  "All Lab",
  "Des Crits",
  "Dev Tales",
  "Prod Tales",
] as const;

export const MAX_DOC_TERMS = 100;
const MIN_DOCS = 2;

const TRANSCRIPT_LINE_RE = /^\s*\[\d{1,2}:\d{2}(?::\d{2})?\] \S.*?: /m;
const NOT_PROSE_RE = /https?:\/\/\S+|\S+@\S+/g;
const WORD_RE = /[\p{L}\p{N}]+/gu;
const NAME_LIKE_RE = /^(?:\p{Lu}[\p{Lu}\p{N}]+|\p{Lu}\p{Ll}{2,}[\p{L}\p{N}]*|\p{Lu}\p{Ll}+\p{Lu}[\p{L}\p{N}]*)$/u;

export function hasTranscriptLines(text: string): boolean {
  return TRANSCRIPT_LINE_RE.test(text);
}

/** Words the documents usually capitalize and at least two of them share, most widespread first. */
export function termsFromDocs(docs: readonly string[], exclude: Iterable<string> = []): string[] {
  const docCount = new Map<string, number>();
  const capitalized = new Map<string, number>();
  const lowercase = new Map<string, number>();
  const bump = (counts: Map<string, number>, key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);

  for (const doc of docs) {
    if (hasTranscriptLines(doc)) continue;
    const seen = new Set<string>();
    for (const word of doc.replace(NOT_PROSE_RE, " ").match(WORD_RE) ?? []) {
      if (NAME_LIKE_RE.test(word)) {
        bump(capitalized, word);
        seen.add(word);
      } else if (word === word.toLowerCase()) {
        bump(lowercase, word);
      }
    }
    for (const word of seen) bump(docCount, word);
  }

  const excluded = new Set(Array.from(exclude, (t) => t.toLowerCase()));
  return [...docCount]
    .filter(
      ([word, count]) =>
        count >= MIN_DOCS &&
        !excluded.has(word.toLowerCase()) &&
        (lowercase.get(word.toLowerCase()) ?? 0) * 2 <= capitalized.get(word)!,
    )
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .slice(0, MAX_DOC_TERMS)
    .map(([word]) => word);
}

export function normalizeName(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
}

export function firstNameOf(name: string): string {
  return normalizeName(name).split(/\s+/)[0] ?? "";
}

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length]!;
}

/** Whether two first names are close enough for one to be a mishearing of the other. */
export function isNearName(a: string, b: string): boolean {
  const [x, y] = [normalizeName(a), normalizeName(b)];
  const shorter = Math.min(x.length, y.length);
  if (shorter < 4) return x === y;
  return editDistance(x, y) <= (shorter < 6 ? 1 : 2);
}
