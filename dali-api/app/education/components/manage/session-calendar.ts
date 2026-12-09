import { formatTime12 } from "~/components/ui/TimeField";

const pad = (n: number) => String(n).padStart(2, "0");

export type CalendarView = "month" | "week" | "list";

export function ymd(y: number, m: number, d: number): string {
  const t = new Date(Date.UTC(y, m - 1, d));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

function parts(day: string): [number, number, number] {
  const [y, m, d] = day.split("-").map(Number);
  return [y!, m!, d!];
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = parts(day);
  return ymd(y, m, d + n);
}

export function weekdayOfDay(day: string): number {
  const [y, m, d] = parts(day);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function startOfWeek(day: string): string {
  return addDays(day, -weekdayOfDay(day));
}

export function monthOf(day: string): { year: number; month: number } {
  const [y, m] = parts(day);
  return { year: y, month: m };
}

export function shiftMonth(anchor: { year: number; month: number }, delta: number) {
  const t = new Date(Date.UTC(anchor.year, anchor.month - 1 + delta, 1));
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1 };
}

export function monthDays(anchor: { year: number; month: number }): string[] {
  const first = ymd(anchor.year, anchor.month, 1);
  const start = startOfWeek(first);
  const lastDay = new Date(Date.UTC(anchor.year, anchor.month, 0)).getUTCDate();
  const weeks = Math.ceil((weekdayOfDay(first) + lastDay) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}

export function weekDays(day: string): string[] {
  const start = startOfWeek(day);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function timeFromMinutes(total: number): string {
  const clamped = Math.min(23 * 60 + 59, Math.max(0, total));
  return `${pad(Math.floor(clamped / 60))}:${pad(clamped % 60)}`;
}

export function formatTimeRange(start: string, end: string | null): string {
  return end ? `${formatTime12(start)} to ${formatTime12(end)}` : formatTime12(start);
}

export function formatDayLabel(day: string): string {
  const [y, m, d] = parts(day);
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

export function formatMonthLabel(anchor: { year: number; month: number }): string {
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(anchor.year, anchor.month - 1, 1)),
  );
}

export function formatWeekLabel(day: string): string {
  const days = weekDays(day);
  const fmt = (v: string, withYear: boolean) => {
    const [y, m, d] = parts(v);
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      ...(withYear ? { year: "numeric" } : {}),
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, m - 1, d)));
  };
  return `${fmt(days[0]!, false)} to ${fmt(days[6]!, true)}`;
}

export type LocalSession = { id: string; day: string; start: string; end: string | null };

export function splitLocal(local: string): { day: string; time: string } {
  return { day: local.slice(0, 10), time: local.slice(11, 16) };
}

export function groupByDay<T extends LocalSession>(sessions: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const s of [...sessions].sort((a, b) => (a.day + a.start).localeCompare(b.day + b.start))) {
    out.set(s.day, [...(out.get(s.day) ?? []), s]);
  }
  return out;
}

export function initialFocusDay(sessions: LocalSession[], today: string): string {
  if (sessions.length === 0) return today;
  const sorted = [...sessions].sort((a, b) => a.day.localeCompare(b.day));
  return sorted.find((s) => s.day >= today)?.day ?? sorted[sorted.length - 1]!.day;
}

export function nextSessionDefaults(
  sessions: (LocalSession & { location: string | null })[],
  day: string | null,
  today: string,
): { date: string; start: string; end: string; location: string } {
  const last = [...sessions].sort((a, b) => (a.day + a.start).localeCompare(b.day + b.start)).at(-1);
  return {
    date: day ?? (last ? addDays(last.day, 7) : today),
    start: last?.start ?? "18:00",
    end: last ? (last.end ?? timeFromMinutes(minutesOf(last.start) + 60)) : "19:00",
    location: last?.location ?? "",
  };
}
