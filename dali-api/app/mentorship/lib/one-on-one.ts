export type OneOnOne = { weekday: number; minute: number; timeZone: string };

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function oneOnOneFrom(row: {
  oneOnOneWeekday: number | null;
  oneOnOneMinute: number | null;
  oneOnOneTimeZone: string | null;
}): OneOnOne | null {
  if (row.oneOnOneWeekday == null || row.oneOnOneMinute == null || !row.oneOnOneTimeZone) return null;
  return { weekday: row.oneOnOneWeekday, minute: row.oneOnOneMinute, timeZone: row.oneOnOneTimeZone };
}

export function isValidOneOnOne(v: { weekday: number; minute: number }): boolean {
  return (
    Number.isInteger(v.weekday) && v.weekday >= 0 && v.weekday <= 6 &&
    Number.isInteger(v.minute) && v.minute >= 0 && v.minute < 24 * 60
  );
}

/** "Thu, 4:00 PM", the weekly slot in the zone it was set in. Given the
 *  viewer's zone and it differs, the slot's zone is named: "Thu, 4:00 PM GMT-3". */
export function formatOneOnOne(slot: OneOnOne, viewerZone?: string | null): string {
  const h24 = Math.floor(slot.minute / 60);
  const m = slot.minute % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const time = `${WEEKDAYS[slot.weekday]}, ${h12}:${String(m).padStart(2, "0")} ${h24 < 12 ? "AM" : "PM"}`;
  if (!viewerZone || sameOffset(slot.timeZone, viewerZone)) return time;
  const zone = shortZone(slot.timeZone);
  return zone ? `${time} ${zone}` : time;
}

function shortZone(timeZone: string, at = new Date()): string | null {
  try {
    return (
      new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" })
        .formatToParts(at)
        .find((p) => p.type === "timeZoneName")?.value ?? null
    );
  } catch {
    return null;
  }
}

function sameOffset(a: string, b: string): boolean {
  if (a === b) return true;
  const offset = (z: string) => {
    try {
      return new Intl.DateTimeFormat("en-US", { timeZone: z, timeZoneName: "longOffset" })
        .formatToParts(new Date())
        .find((p) => p.type === "timeZoneName")?.value;
    } catch {
      return z;
    }
  };
  return offset(a) === offset(b);
}
