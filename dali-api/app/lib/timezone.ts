/** The lab's application timezone. Cycle close dates anchor to this zone. */
export const APPLICATION_TZ = "America/New_York";
/** Short label shown next to displayed application close dates/times. */
export const APPLICATION_TZ_LABEL = "ET";

/**
 * Human-readable instant in the lab's timezone, for server-rendered copy
 * (Slack DMs, reminder emails). The server runs UTC on Fly — never format
 * with server-local time there.
 */
export function formatApplicationDateTime(date: Date): string {
  const text = date.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: APPLICATION_TZ,
  });
  return `${text} ${APPLICATION_TZ_LABEL}`;
}

export function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length === 0) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Effective scheduling zone for a user: their display zone (`User.timeZone`,
 * the single source of truth — see resolveUserTimeZone), falling back to the
 * caller-supplied zone, then the lab default. Working hours are stored as
 * wall-clock minutes and render literally, so there is no separate anchor zone.
 */
export function pickUserTimezone(
  displayTimezone: string | null | undefined,
  fallback: string = APPLICATION_TZ,
): string {
  if (isValidTimezone(displayTimezone)) return displayTimezone;
  return fallback;
}

/** Year/month/day of `date` interpreted in `timezone` (month is 1-indexed). */
export function getZonedYMD(
  date: Date,
  timezone: string,
): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  return {
    year: Number(parts.find((p) => p.type === "year")?.value ?? "0"),
    month: Number(parts.find((p) => p.type === "month")?.value ?? "0"),
    day: Number(parts.find((p) => p.type === "day")?.value ?? "0"),
  };
}

export function ymdFromDate(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

const wallFormatters = new Map<string, Intl.DateTimeFormat>();

// Building a formatter costs ten times what using one does, and interview slot
// and calendar loops convert thousands of times per request on a single thread.
function wallFormatter(timezone: string): Intl.DateTimeFormat {
  let formatter = wallFormatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    wallFormatters.set(timezone, formatter);
  }
  return formatter;
}

/** Wall-clock parts of `date` interpreted in `timezone` (month 1-indexed). */
export function getZonedParts(
  date: Date,
  timezone: string,
): { year: number; month: number; day: number; hour: number; minute: number } {
  const parts = wallFormatter(timezone).formatToParts(date);
  const get = (t: string) =>
    Number(parts.find((p) => p.type === t)?.value ?? "0");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour") % 24,
    minute: get("minute"),
  };
}

/**
 * Hour-of-day of `date` interpreted in `timezone`, as a fraction in [0, 24)
 * (e.g. 2:30 PM → 14.5). Used to position the calendar's "current time" line.
 */
export function getZonedHourFraction(date: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return hour + minute / 60;
}

/**
 * UTC instant corresponding to the last second of `year-month-day` in
 * `timezone` (i.e. 23:59:59 local). Computed as next-day midnight minus 1s so
 * DST transition days resolve correctly.
 */
export function zonedDayEndUtc(
  year: number,
  month: number,
  day: number,
  timezone: string,
): Date {
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const nextStart = zonedDayStartUtc(
    next.getUTCFullYear(),
    next.getUTCMonth() + 1,
    next.getUTCDate(),
    timezone,
  );
  return new Date(nextStart.getTime() - 1000);
}

/** UTC instant corresponding to local midnight on `year-month-day` in `timezone`. */
/**
 * UTC instant corresponding to a wall-clock time `year-month-day hour:minute`
 * in `timezone`. The single source of truth for "this local time means this UTC
 * instant" — `zonedDayStartUtc` is the hour=0, minute=0 case. Hour and minute
 * may overflow (minute 540 is 9:00, hour 24 is the next midnight).
 */
export function zonedWallTimeUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string,
): Date {
  const wallMs = Date.UTC(year, month - 1, day, hour, minute);
  const formatter = wallFormatter(timezone);
  const offsetAt = (ms: number) => {
    const parts = formatter.formatToParts(new Date(ms));
    const get = (type: string) =>
      parseInt(parts.find((p) => p.type === type)?.value ?? "0");
    return (
      Date.UTC(
        get("year"),
        get("month") - 1,
        get("day"),
        get("hour") % 24,
        get("minute"),
        get("second"),
      ) - ms
    );
  };

  // The offset either side of the date covers any change on that day. A single
  // probe at the wall time read as UTC lands on the wrong side of a change for
  // the hours between the two.
  const DAY_MS = 86_400_000;
  const before = offsetAt(wallMs - DAY_MS);
  const after = offsetAt(wallMs + DAY_MS);
  if (before === after) return new Date(wallMs - before);

  // The earlier instant wins in the repeated hour. In the skipped hour neither
  // reads back, and the time moves forward past the gap.
  const earlier = wallMs - Math.max(before, after);
  const later = wallMs - Math.min(before, after);
  if (earlier + offsetAt(earlier) === wallMs) return new Date(earlier);
  if (later + offsetAt(later) === wallMs) return new Date(later);
  return new Date(wallMs - before);
}

/** `date` as its wall clock in `timezone`, written into the UTC fields of a Date.
 *  Arithmetic on the result keeps the time of day across a clock change, which
 *  arithmetic on the real instant does not. */
export function toWallClock(date: Date, timezone: string): Date {
  const p = getZonedParts(date, timezone);
  return new Date(
    Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, date.getUTCSeconds()),
  );
}

/** The real instant for a `toWallClock` value. */
export function fromWallClock(wall: Date, timezone: string): Date {
  const instant = zonedWallTimeUtc(
    wall.getUTCFullYear(),
    wall.getUTCMonth() + 1,
    wall.getUTCDate(),
    wall.getUTCHours(),
    wall.getUTCMinutes(),
    timezone,
  );
  return new Date(instant.getTime() + wall.getUTCSeconds() * 1000);
}

/** `date` moved by `ms` of wall-clock time in `timezone`. */
export function shiftWallClock(date: Date, ms: number, timezone: string): Date {
  return fromWallClock(new Date(toWallClock(date, timezone).getTime() + ms), timezone);
}

export function zonedDayStartUtc(
  year: number,
  month: number,
  day: number,
  timezone: string,
): Date {
  return zonedWallTimeUtc(year, month, day, 0, 0, timezone);
}

export function ymdDayStartUtc(ymd: string, timezone: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return null;
  const instant = zonedDayStartUtc(Number(match[1]), Number(match[2]), Number(match[3]), timezone);
  if (Number.isNaN(instant.getTime())) return null;
  const { year, month, day } = getZonedYMD(instant, timezone);
  const roundTrip = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return roundTrip === ymd ? instant : null;
}

/**
 * Inverse of a `datetime-local` / `date` input: read the literal wall-clock
 * string ("YYYY-MM-DDTHH:mm", or "YYYY-MM-DD" → local midnight) as a wall time
 * in `timezone` and return the matching UTC instant. Returns null for empty or
 * malformed input. A string that names its own offset ("...Z") keeps it. The write-side twin of getZonedParts/formatInTimeZone — use
 * it instead of `new Date(str)`, which reads the string in the host zone (UTC on
 * Fly) and silently shifts the stored instant.
 */
export function zonedDateTimeLocalToUtc(
  value: string | null | undefined,
  timezone: string,
): Date | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(value.trim());
  if (!m) return null;
  if (/[T ].*(?:Z|[+-]\d{2}:?\d{2})$/i.test(value.trim())) {
    const instant = new Date(value.trim());
    return Number.isNaN(instant.getTime()) ? null : instant;
  }
  return zonedWallTimeUtc(
    +m[1]!,
    +m[2]!,
    +m[3]!,
    m[4] ? +m[4] : 0,
    m[5] ? +m[5] : 0,
    timezone,
  );
}

/**
 * The timezone a user's times should be DISPLAYED in. `User.timeZone` is the
 * single source of truth; falls back to the lab's application timezone when the
 * user has never set one or the stored value is invalid. Guarding here protects
 * every call site from a bad stored IANA string.
 */
export function resolveUserTimeZone(
  user: { timeZone?: string | null } | null | undefined,
): string {
  return isValidTimezone(user?.timeZone) ? user!.timeZone! : APPLICATION_TZ;
}

/**
 * Format an instant in an explicit IANA zone. The shared primitive for all
 * tz-aware display: because the zone is explicit (never the runtime's local
 * zone), the server (UTC on Fly) and the client produce identical strings, so
 * SSR hydration stays consistent.
 */
export function formatInTimeZone(
  date: string | Date,
  timezone: string,
  opts: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat("en-US", { ...opts, timeZone: timezone }).format(
    new Date(date),
  );
}

/** "Mar 5, 2026 at 2:30 PM", always with its year, for text that is stored or sent. Pages use display.ts. */
export function formatDateTimeInZone(date: string | Date, timezone: string): string {
  const d = new Date(date);
  const datePart = formatInTimeZone(d, timezone, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const timePart = formatInTimeZone(d, timezone, { hour: "numeric", minute: "2-digit" });
  return `${datePart} at ${timePart}`;
}

/** "Mar 5, 2026", always with its year, for text that is stored or sent. Pages use display.ts. */
export function formatDateShortInZone(date: string | Date, timezone: string): string {
  return formatInTimeZone(date, timezone, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function zoneNamePart(
  date: Date,
  timezone: string,
  style: Intl.DateTimeFormatOptions["timeZoneName"],
): string {
  return (
    new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: style })
      .formatToParts(date)
      .find((p) => p.type === "timeZoneName")?.value ?? ""
  );
}

/** "EST" for a zone right now, or "" for one Intl does not know. For search words, not for the page. */
export function zoneAbbreviation(timezone: string): string {
  try {
    return zoneNamePart(new Date(), timezone, "short");
  } catch {
    return "";
  }
}

/**
 * A zone's reader-facing name: "ET", "PT", "Japan Time", "India Time".
 *
 * Deliberately the generic short name, not the DST-precise abbreviation —
 * en-US only carries abbreviations for US zones and falls back to a raw offset
 * everywhere else, so the abbreviation style renders "GMT+9" for Tokyo and
 * "GMT+5:30" for Kolkata. Generic names cover all 418 IANA zones (asserted in
 * the test), and dropping the daylight/standard distinction is a bonus: nobody
 * reading a notification needs to know it is EDT rather than EST.
 *
 * The one gap is the UTC family (`UTC`, `Etc/UTC`, `GMT`), valid stored zones
 * that Intl leaves unnamed. Those come back GMT-shaped and fall through to the
 * abbreviation, which spells them "UTC". A fixed-offset zone like `Etc/GMT+5`
 * has no name in either style and keeps its offset, which is the honest answer
 * for it.
 *
 * "GMT-shaped" has to include a bare "GMT", not just "GMT+0": which of the two
 * ICU returns for the UTC family is version-dependent (ICU 76 on Node 22 says
 * "GMT", ICU 78 says "GMT+0"). Matching only the offset form left the family
 * reading "GMT" on Node 22 — what CI and the Fly image both run.
 */
export function zoneLabel(date: Date, timezone: string): string {
  const generic = zoneNamePart(date, timezone, "shortGeneric");
  if (generic && !/^GMT([+-]|$)/.test(generic)) return generic;
  return zoneNamePart(date, timezone, "short");
}

/**
 * "Thu, Jul 20, 2:30 PM ET" — a concise instant with a reader-facing zone
 * label, for per-recipient server copy (reminder notifications) formatted in
 * each recipient's own zone. Distinct from formatApplicationDateTime, which
 * always pins ET for applicant/cycle-facing text.
 */
export function formatInstantWithZoneLabel(date: string | Date, timezone: string): string {
  const d = new Date(date);
  const text = formatInTimeZone(d, timezone, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const label = zoneLabel(d, timezone);
  return label ? `${text} ${label}` : text;
}

/**
 * "Today" / "Yesterday" / a formatted date, with the day boundary computed in
 * `timezone` (not the host's local day) so bucketing is correct for the viewer.
 */
export function zonedDayLabel(
  date: string | Date,
  now: Date,
  timezone: string,
  fallbackOpts: Intl.DateTimeFormatOptions = { month: "long", day: "numeric" },
): string {
  const d = new Date(date);
  const a = getZonedYMD(d, timezone);
  const b = getZonedYMD(now, timezone);
  const diffDays = Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) /
      86_400_000,
  );
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return formatInTimeZone(d, timezone, fallbackOpts);
}

export function zonesKeepSameTime(a: string, b: string, from: Date = new Date()): boolean {
  if (a === b) return true;
  if (!isValidTimezone(a) || !isValidTimezone(b)) return false;
  for (let month = 0; month <= 12; month++) {
    const probe = new Date(from.getTime() + month * 30 * 86_400_000);
    if (toWallClock(probe, a).getTime() !== toWallClock(probe, b).getTime()) return false;
  }
  return true;
}

export function shouldOfferZoneChange(
  detected: string | null,
  current: string,
  dismissed: string | null,
  from: Date = new Date(),
): detected is string {
  if (detected === null) return false;
  if (zonesKeepSameTime(detected, current, from)) return false;
  return dismissed === null || !zonesKeepSameTime(detected, dismissed, from);
}

/** The zone this browser is in. Only for what renders after a click, since a server would answer with its own. */
export const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** "Eastern time", for a sentence. */
export function zoneName(timezone: string): string {
  const generic = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longGeneric" })
    .formatToParts(new Date())
    .find((p) => p.type === "timeZoneName")?.value;
  if (!generic || generic.startsWith("GMT")) return timezone;
  return generic.replace(/ Time$/, " time");
}

/**
 * The zone as short as it can honestly be: "ET", "PT", "CT" where the region has a
 * short generic name, else the city ("London", "Kolkata"). The card uses this
 * beside the local time; pickers keep `formatZoneLabel` so zones stay telling apart.
 */
export function formatZoneShort(timezone: string | null | undefined): string {
  if (!isValidTimezone(timezone)) return timezone ?? "";
  const abbr =
    new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "shortGeneric" })
      .formatToParts(new Date())
      .find((p) => p.type === "timeZoneName")?.value ?? "";
  if (/^[A-Z]{2,4}$/.test(abbr)) return abbr;
  return timezone.split("/").pop()?.replace(/_/g, " ") ?? timezone;
}

/**
 * Friendly, human label for a stored IANA zone, e.g. "Pacific Time · Los Angeles
 * (UTC-7)". For read-only display (the profile). Falls back to the raw zone if
 * invalid.
 */
export function formatZoneLabel(timezone: string | null | undefined): string {
  if (!isValidTimezone(timezone)) return timezone ?? "";
  const now = new Date();
  const generic =
    new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longGeneric" })
      .formatToParts(now)
      .find((p) => p.type === "timeZoneName")?.value ?? "";
  const offset = (
    new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "shortOffset" })
      .formatToParts(now)
      .find((p) => p.type === "timeZoneName")?.value ?? ""
  ).replace("GMT", "UTC");
  const city = timezone.split("/").pop()?.replace(/_/g, " ") ?? timezone;
  const left = generic && generic !== city ? `${generic} · ${city}` : city;
  return offset ? `${left} (${offset})` : left;
}

function timeWithZoneLabel(d: Date, timezone: string): { time: string; label: string } {
  return {
    time: formatInTimeZone(d, timezone, { hour: "numeric", minute: "2-digit" }),
    label: zoneLabel(d, timezone),
  };
}

/**
 * Dual-time string anchored to `anchorTz` with the viewer's local time appended,
 * e.g. "2:00 PM ET · 11:00 AM your time (PT)". Used for applicant-facing
 * interview times: the ET anchor is always shown (so an in-person Dartmouth
 * interview can't be misread) while a remote applicant still sees their own
 * clock. Collapses to the anchor alone when the viewer zone is unknown or
 * renders the same wall-clock time and zone name as the anchor.
 */
export function formatDualTime(
  date: string | Date,
  viewerTz: string | null | undefined,
  anchorTz: string,
): string {
  const d = new Date(date);
  const anchor = timeWithZoneLabel(d, anchorTz);
  const anchorStr = `${anchor.time} ${anchor.label}`.trim();
  if (!isValidTimezone(viewerTz) || viewerTz === anchorTz) return anchorStr;
  const viewer = timeWithZoneLabel(d, viewerTz);
  if (viewer.time === anchor.time && viewer.label === anchor.label) return anchorStr;
  return `${anchorStr} · ${viewer.time} your time (${viewer.label})`;
}
