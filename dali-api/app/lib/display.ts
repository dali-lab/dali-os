import { dateToTermCode, termName } from "~/lib/terms.shared";
import { APPLICATION_TZ, APPLICATION_TZ_LABEL, formatInTimeZone, getZonedYMD } from "~/lib/timezone";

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

/** "26S" -> "Spring 2026", for sentences, emails and anyone outside the lab. Lists, pickers and tags show the code. */
export const termCodeLabel = termName;

/** "26S" -> "spring", for "Open for spring". */
export function termSeason(code: string): string {
  const name = termName(code);
  return name === code ? code : name.split(" ")[0]!.toLowerCase();
}

/** { season: "S", year: 2026 } -> "26S". */
export function termCodeOf(term: { season: string; year: number }): string {
  return `${String(term.year % 100).padStart(2, "0")}${term.season}`;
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

// The zone is always explicit so the server and the browser render the same
// string. Client callers pass useUserTimeZone(); a day with no time (stored at
// midnight UTC) passes "UTC".
type When = string | Date;
/** `withYear` always names the year, once, for a heading. */
type DateOptions = { now?: Date; withYear?: boolean };

function yearPart(date: Date, timeZone: string, { now = new Date(), withYear }: DateOptions): Intl.DateTimeFormatOptions {
  if (withYear) return { year: "numeric" };
  const a = getZonedYMD(date, timeZone);
  const b = getZonedYMD(now, timeZone);
  if (a.year === b.year) return {};
  const term = (d: typeof a) => dateToTermCode(new Date(Date.UTC(d.year, d.month - 1, d.day)));
  return term(a) === term(b) ? {} : { year: "numeric" };
}

/** "Dec 25", with the year once it's another year and another term: "Jan 24, 2028". */
export function formatDateShort(date: When, timeZone: string = APPLICATION_TZ, options: DateOptions = {}): string {
  const d = new Date(date);
  return formatInTimeZone(d, timeZone, { month: "short", day: "numeric", ...yearPart(d, timeZone, options) });
}

/** Whether text from a URL is a day there is, as "2026-12-27". */
export function isRealDay(day: string): boolean {
  const d = new Date(`${day}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(day);
}

/** "Dec 27" for a day from a URL, or the text as it came when there is no such day. */
export function formatDayParam(text: string): string {
  const day = text.slice(0, 10);
  return isRealDay(day) ? formatDateShort(`${day}T00:00:00Z`, "UTC") : text;
}

/** "Sun, Dec 27", for a day someone plans around. */
export function formatDay(date: When, timeZone: string = APPLICATION_TZ, options: DateOptions = {}): string {
  const d = new Date(date);
  return formatInTimeZone(d, timeZone, { weekday: "short", month: "short", day: "numeric", ...yearPart(d, timeZone, options) });
}

/** "10:58 AM". */
export function formatTimeOnly(date: When, timeZone: string = APPLICATION_TZ): string {
  return formatInTimeZone(date, timeZone, { hour: "numeric", minute: "2-digit" });
}

/** "Fri, Dec 25, 10:58 AM"; "—" when there is no date. */
export function formatDateTime(
  date: When | null | undefined,
  timeZone: string = APPLICATION_TZ,
  options: DateOptions = {},
): string {
  if (!date) return EMPTY_DISPLAY;
  return `${formatDay(date, timeZone, options)}, ${formatTimeOnly(date, timeZone)}`;
}

/** "Fri, Dec 25, 1:31 PM ET". Deadlines, and any time an applicant, student or partner reads, are always Eastern. */
export function formatDeadline(date: When, options: DateOptions = {}): string {
  return `${formatDateTime(date, APPLICATION_TZ, options)} ${APPLICATION_TZ_LABEL}`;
}

/** "1:00 – 2:00 PM", "11:30 AM – 1:00 PM". */
export function formatTimeRange(start: When, end: When, timeZone: string = APPLICATION_TZ): string {
  const from = formatTimeOnly(start, timeZone);
  const to = formatTimeOnly(end, timeZone);
  return `${from.slice(-2) === to.slice(-2) ? from.slice(0, -3) : from} – ${to}`;
}

/** "Dec 21 – 27", "Sep 14 – Nov 20", "Dec 28, 2027 – Jan 8, 2028". */
export function formatDateRange(
  start: When,
  end: When,
  timeZone: string = APPLICATION_TZ,
  options: DateOptions = {},
): string {
  const a = getZonedYMD(new Date(start), timeZone);
  const b = getZonedYMD(new Date(end), timeZone);
  const from = formatDateShort(start, timeZone, options);
  const to = formatDateShort(end, timeZone, options);
  if (a.year !== b.year && !options.withYear) return `${from} – ${to}`;
  if (a.month === b.month && a.day === b.day) return to;
  const fromNoYear = from.split(",")[0]!;
  return `${fromNoYear} – ${a.month === b.month ? to.slice(to.indexOf(" ") + 1) : to}`;
}

/** "Fri, Dec 25, 1:00 – 2:00 PM", or the start alone when there is no end. */
export function formatSessionWhen(
  start: When,
  end: When | null | undefined,
  timeZone: string = APPLICATION_TZ,
  options: DateOptions = {},
): string {
  if (!end) return formatDateTime(start, timeZone, options);
  const day = formatDay(start, timeZone, options);
  if (day !== formatDay(end, timeZone, options)) {
    return `${formatDateTime(start, timeZone, options)} – ${formatDateTime(end, timeZone, options)}`;
  }
  return `${day}, ${formatTimeRange(start, end, timeZone)}`;
}
