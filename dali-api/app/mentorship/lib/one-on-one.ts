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

/** "Thu, 4:00 PM" — the weekly slot in the zone it was set in. */
export function formatOneOnOne(slot: OneOnOne): string {
  const h24 = Math.floor(slot.minute / 60);
  const m = slot.minute % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${WEEKDAYS[slot.weekday]}, ${h12}:${String(m).padStart(2, "0")} ${h24 < 12 ? "AM" : "PM"}`;
}
