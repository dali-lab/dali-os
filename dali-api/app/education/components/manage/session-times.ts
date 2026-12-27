import { toDatetimeLocal } from "~/education/lib/datetime-local";

const pad = (n: number) => String(n).padStart(2, "0");

export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function timeFromMinutes(total: number): string {
  const clamped = Math.min(23 * 60 + 59, Math.max(0, total));
  return `${pad(Math.floor(clamped / 60))}:${pad(clamped % 60)}`;
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}

/** "Fri, Jan 8" for a plain YYYY-MM-DD. */
export function formatDayLabel(day: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${day}T00:00:00Z`),
  );
}

type Timed = { datetime: string | Date; endsAt: string | Date | null; location: string | null };

/** A session's day and times as the dialog's fields hold them. A session that ends another day has no end time here. */
export function localTimes(s: Pick<Timed, "datetime" | "endsAt">): { date: string; start: string; end: string } {
  const start = toDatetimeLocal(s.datetime);
  const end = s.endsAt ? toDatetimeLocal(s.endsAt) : "";
  return {
    date: start.slice(0, 10),
    start: start.slice(11, 16),
    end: end.slice(0, 10) === start.slice(0, 10) ? end.slice(11, 16) : "",
  };
}

/** A new session starts from the last one: a week later, same hours, same place. */
export function nextSessionDefaults(sessions: Timed[], now = new Date()): { date: string; start: string; end: string; location: string } {
  const last = [...sessions].sort((a, b) => +new Date(a.datetime) - +new Date(b.datetime)).at(-1);
  if (!last) return { date: toDatetimeLocal(now).slice(0, 10), start: "18:00", end: "19:00", location: "" };
  const { date, start, end } = localTimes(last);
  return { date: addDays(date, 7), start, end: end || timeFromMinutes(minutesOf(start) + 60), location: last.location ?? "" };
}
