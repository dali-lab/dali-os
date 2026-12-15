import { queryWords } from "~/lib/search-words";

export const EXCERPT_CHARS = 120;
const LEAD_CHARS = 24;

export function excerpt(text: string, query: string, max = EXCERPT_CHARS): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const words = queryWords(query);
  const lower = flat.toLowerCase();
  const hits = words.map((w) => lower.indexOf(w)).filter((i) => i >= 0);
  if (words.length && !hits.length) return "";
  const first = hits.length ? Math.min(...hits) : 0;
  const start = first > LEAD_CHARS ? first - LEAD_CHARS : 0;
  const body = flat.slice(start, start + max).trim();
  return `${start > 0 ? "…" : ""}${body}${start + max < flat.length ? "…" : ""}`;
}

export type HighlightPart = { text: string; match: boolean };

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function highlightParts(text: string, query: string): HighlightPart[] {
  const words = [...new Set(queryWords(query))].sort((a, b) => b.length - a.length);
  if (!words.length || !text) return [{ text, match: false }];
  const pattern = new RegExp(`(${words.map(escapeRegExp).join("|")})`, "giu");
  return text
    .split(pattern)
    .map((part, i) => ({ text: part, match: i % 2 === 1 }))
    .filter((part) => part.text);
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export function shortAge(iso: string | undefined, now = Date.now()): string {
  const at = iso ? new Date(iso).getTime() : NaN;
  if (Number.isNaN(at)) return "";
  const age = Math.max(0, now - at);
  if (age < HOUR) return "now";
  if (age < DAY) return `${Math.floor(age / HOUR)}h`;
  const days = Math.floor(age / DAY);
  if (days < 7) return `${days}d`;
  if (days < 35) return `${Math.floor(days / 7)}w`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
}
