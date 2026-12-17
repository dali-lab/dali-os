import { APPLICATION_TZ, formatInTimeZone } from "~/lib/timezone";

const NAME_SUFFIX = /^(jr|sr|ii|iii|iv|v|phd|md)\.?$/i;
const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

function letters(word: string): string[] {
  const graphemes = segmenter ? Array.from(segmenter.segment(word), (s) => s.segment) : Array.from(word);
  return graphemes.filter((g) => /^\p{L}/u.test(g));
}

const firstLetter = (word: string): string | null => letters(word)[0] ?? null;

const hasCase = (letter: string) => letter.toUpperCase() !== letter.toLowerCase();

/** "Jane Smith" -> "JS"; "Jane" -> "JA"; "Bart Fitz III" -> "BF"; "🌻 Sunny Thảo" -> "ST"; "" -> "?".
 *  Scripts without capitals (Arabic, Han) take one letter. */
export function initialsFromName(name: string): string {
  const words = name.trim().split(/\s+/).filter((w) => firstLetter(w));
  const named = words.length > 1 ? words.filter((w, i) => i === 0 || !NAME_SUFFIX.test(w)) : words;
  if (named.length === 0) return "?";
  const first = firstLetter(named[0]!)!;
  if (!hasCase(first)) return first;
  if (named.length === 1) return letters(named[0]!).slice(0, 2).join("").toUpperCase();
  return (first + firstLetter(named[named.length - 1]!)!).toUpperCase();
}

/** Two-letter initials derived from a user object. */
export function userInitials(user: {
  firstName?: string;
  lastName?: string;
  email: string;
}): string {
  if (user.firstName || user.lastName) {
    const fullName = `${user.firstName ?? ""} ${user.lastName ?? ""}`;
    return initialsFromName(fullName);
  }
  const localPart = user.email.split("@")[0] ?? user.email;
  return initialsFromName(localPart);
}

// Sentinel-string policy:
//   UNKNOWN_LABEL ("Unknown") → human prose ("Created by Unknown")
//   EMPTY_DISPLAY ("—")       → table cells / structured data
export const UNKNOWN_LABEL = "Unknown";
export const EMPTY_DISPLAY = "—";

export const SEASON_NAMES: Record<string, string> = {
  W: "Winter",
  S: "Spring",
  X: "Summer",
  F: "Fall",
};

/** "26S" -> "Spring 2026". Partner-facing surfaces spell term codes out; the
 * member app keeps lab vocabulary ("26S") verbatim. Unrecognized codes pass
 * through unchanged. */
export function termCodeLabel(code: string): string {
  const m = /^(\d{2})([WSXF])$/.exec(code);
  if (!m) return code;
  return `${SEASON_NAMES[m[2]!]} 20${m[1]}`;
}

// TODO: import from app-env.ts once available
const DARTMOUTH_EMAIL_DOMAIN_FALLBACK = "dartmouth.edu";

export function fullName(user: { firstName?: string | null; lastName?: string | null }): string {
  return `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim();
}

export function primaryEmail(user: {
  daliEmail?: string | null;
  dartmouthEmail?: string | null;
  personalEmail?: string | null;
}): string | null {
  return user.daliEmail || user.dartmouthEmail || user.personalEmail || null;
}

export function displayEmail(user: {
  daliEmail?: string | null;
  dartmouthEmail?: string | null;
  netId?: string | null;
  personalEmail?: string | null;
}): string {
  const primary = user.daliEmail || user.dartmouthEmail || user.personalEmail;
  if (primary) return primary;
  // Last resort only. The netid form delivers but nobody recognises it, and
  // treating it as someone's identity is what made CAS-era rows unreachable
  // when sign-in became address-based. It is never used for resolution — that
  // goes through UserEmail — so this is display for a row with no address at
  // all, not a claim about which address the person uses.
  if (user.netId) return `${user.netId}@${DARTMOUTH_EMAIL_DOMAIN_FALLBACK}`;
  return "";
}

// Timestamp formatters take an explicit IANA `timeZone` so the server (UTC on
// Fly) and the client render byte-identical strings — no SSR hydration mismatch.
// Client callers pass useUserTimeZone(); server callers pass
// resolveUserTimeZone(user). Omitting it falls back to the lab zone (ET) rather
// than the host-local zone, which would be hydration-fragile.
export function formatDateTime(iso: string | Date, timeZone: string = APPLICATION_TZ): string {
  const d = new Date(iso);
  return formatInTimeZone(d, timeZone, { month: "short", day: "numeric", year: "numeric" })
    + " at " + formatInTimeZone(d, timeZone, { hour: "numeric", minute: "2-digit" });
}

export function formatDateShort(iso: string | Date, timeZone: string = APPLICATION_TZ): string {
  return formatInTimeZone(iso, timeZone, { month: "short", day: "numeric", year: "numeric" });
}

/** "Nov 12, 2:00 PM" in the given zone; "—" for a missing instant. */
export function formatMonthDayTime(
  iso: string | Date | null | undefined,
  timeZone: string = APPLICATION_TZ,
): string {
  if (!iso) return EMPTY_DISPLAY;
  return formatInTimeZone(iso, timeZone, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** "2:00 PM" in the given zone — just the clock time, no date. */
export function formatTimeOnly(iso: string | Date, timeZone: string = APPLICATION_TZ): string {
  return formatInTimeZone(iso, timeZone, { hour: "numeric", minute: "2-digit" });
}

/**
 * A session's when, collapsed to one line: "Aug 29, 2026 at 2:00 PM" with no
 * end, or "Aug 29, 2026 · 2:00 – 3:00 PM" when an end is set on the same day.
 * A rare cross-midnight end falls back to spelling both datetimes in full.
 */
export function formatSessionWhen(
  start: string | Date,
  end: string | Date | null | undefined,
  timeZone: string = APPLICATION_TZ,
): string {
  if (!end) return formatDateTime(start, timeZone);
  if (formatDateShort(start, timeZone) !== formatDateShort(end, timeZone)) {
    return `${formatDateTime(start, timeZone)} – ${formatDateTime(end, timeZone)}`;
  }
  return `${formatDateShort(start, timeZone)} · ${formatTimeOnly(start, timeZone)} – ${formatTimeOnly(end, timeZone)}`;
}
