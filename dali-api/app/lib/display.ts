import { dateToTermCode } from "~/lib/terms.shared";
import { APPLICATION_TZ, APPLICATION_TZ_LABEL, formatInTimeZone, getZonedYMD } from "~/lib/timezone";

/** "Jane Smith" -> "JS"; "Jane" -> "JA"; "" -> "?". */
export function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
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

const TERM_CODE = /^(\d{2})([WSXF])$/;

/** "26S" -> "Spring 2026", for sentences, emails and anyone outside the lab. Lists, pickers and tags show the code. */
export function termCodeLabel(code: string): string {
  const m = TERM_CODE.exec(code);
  if (!m) return code;
  return `${SEASON_NAMES[m[2]!]} 20${m[1]}`;
}

/** "26S" -> "spring", for "Open for spring". */
export function termSeason(code: string): string {
  const m = TERM_CODE.exec(code);
  return m ? SEASON_NAMES[m[2]!]!.toLowerCase() : code;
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
type DateOptions = { now?: Date };

function yearPart(date: Date, timeZone: string, now: Date): Intl.DateTimeFormatOptions {
  const a = getZonedYMD(date, timeZone);
  const b = getZonedYMD(now, timeZone);
  if (a.year === b.year) return {};
  const term = (d: typeof a) => dateToTermCode(new Date(Date.UTC(d.year, d.month - 1, d.day)));
  return term(a) === term(b) ? {} : { year: "numeric" };
}

/** "Dec 25", with the year once it's another year and another term: "Jan 24, 2028". */
export function formatDateShort(date: When, timeZone: string = APPLICATION_TZ, { now = new Date() }: DateOptions = {}): string {
  const d = new Date(date);
  return formatInTimeZone(d, timeZone, { month: "short", day: "numeric", ...yearPart(d, timeZone, now) });
}

/** "Sun, Dec 27", for a day someone plans around. */
export function formatDay(date: When, timeZone: string = APPLICATION_TZ, { now = new Date() }: DateOptions = {}): string {
  const d = new Date(date);
  return formatInTimeZone(d, timeZone, { weekday: "short", month: "short", day: "numeric", ...yearPart(d, timeZone, now) });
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
  { now = new Date() }: DateOptions = {},
): string {
  const a = getZonedYMD(new Date(start), timeZone);
  const b = getZonedYMD(new Date(end), timeZone);
  const from = formatDateShort(start, timeZone, { now });
  const to = formatDateShort(end, timeZone, { now });
  if (a.year !== b.year) return `${from} – ${to}`;
  if (a.month === b.month && a.day === b.day) return to;
  const fromNoYear = from.split(",")[0]!;
  return `${fromNoYear} – ${a.month === b.month ? to.slice(to.indexOf(" ") + 1) : to}`;
}

/** "Jan 4 to Jan 8", for a full sentence. */
export function formatDateRangeText(
  start: When,
  end: When,
  timeZone: string = APPLICATION_TZ,
  options: DateOptions = {},
): string {
  return `${formatDateShort(start, timeZone, options)} to ${formatDateShort(end, timeZone, options)}`;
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
