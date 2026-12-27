import { formatInTimeZone, zoneLabel } from "~/lib/timezone";

export function bookingTimeText(date: Date, timezone: string): string {
  const day = formatInTimeZone(date, timezone, { weekday: "long", month: "long", day: "numeric" });
  const time = formatInTimeZone(date, timezone, { hour: "numeric", minute: "2-digit" });
  const label = zoneLabel(date, timezone);
  return `${day} at ${time}${label ? ` ${label}` : ""}`;
}

export function bookingDetail(args: {
  start: Date;
  durationMin: number;
  hostTimezone: string;
  guestEmail: string;
  note?: string | null;
}): string {
  const parts = [`${bookingTimeText(args.start, args.hostTimezone)}, ${args.durationMin} minutes`, args.guestEmail];
  const note = args.note?.trim();
  if (note) parts.push(`"${note}"`);
  return parts.join(" · ");
}
