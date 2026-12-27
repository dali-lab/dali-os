import { formatDay, formatTimeRange, formatTimeOnly, formatDateRange } from "~/lib/display";
type SessionTime = { datetime: string | Date; endsAt: string | Date | null };

const fmt = (tz: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: tz, ...opts });

export function sessionDay(value: string | Date, tz: string): string {
  return formatDay(value, tz);
}

function timeRange(s: SessionTime, tz: string): string {
  return s.endsAt ? formatTimeRange(s.datetime, s.endsAt, tz) : formatTimeOnly(s.datetime, tz);
}

export function scheduleSummary(
  sessions: SessionTime[],
  tz: string,
): { range: string; pattern: string | null; patternWithRange: string } {
  if (sessions.length === 0) {
    return { range: "Dates TBD", pattern: null, patternWithRange: "Times to be posted" };
  }
  const first = sessions[0]!;
  const last = sessions[sessions.length - 1]!;
  const range = formatDateRange(first.datetime, last.datetime, tz);

  const weekday = fmt(tz, { weekday: "long" });
  const days = new Set(sessions.map((s) => weekday.format(new Date(s.datetime))));
  const times = new Set(sessions.map((s) => timeRange(s, tz)));
  const time = times.size === 1 ? timeRange(first, tz) : null;

  if (sessions.length === 1) {
    const when = `${weekday.format(new Date(first.datetime))}, ${timeRange(first, tz)}`;
    return { range, pattern: when, patternWithRange: when };
  }
  const recurring = days.size === 1 ? `${[...days][0]}s` : null;
  const pattern = [recurring, time].filter(Boolean).join(", ") || null;
  return {
    range,
    pattern,
    patternWithRange: [recurring, range].filter(Boolean).join(", "),
  };
}
