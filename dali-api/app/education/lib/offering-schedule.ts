type SessionTime = { datetime: string | Date; endsAt: string | Date | null };

const fmt = (tz: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: tz, ...opts });

export function sessionDay(value: string | Date, tz: string): string {
  return fmt(tz, { weekday: "short", month: "short", day: "numeric" }).format(new Date(value));
}

function timeRange(s: SessionTime, tz: string): string {
  const t = fmt(tz, { hour: "numeric", minute: "2-digit" });
  const start = t.format(new Date(s.datetime));
  if (!s.endsAt) return start;
  const end = t.format(new Date(s.endsAt));
  const startPeriod = start.slice(-2);
  const sameHalf = startPeriod === end.slice(-2);
  return `${sameHalf ? start.slice(0, -3) : start} to ${end}`;
}

export function scheduleSummary(
  sessions: SessionTime[],
  tz: string,
): { range: string; pattern: string | null; patternWithRange: string } {
  if (sessions.length === 0) {
    return { range: "Dates TBD", pattern: null, patternWithRange: "Times to be posted" };
  }
  const day = fmt(tz, { month: "short", day: "numeric" });
  const first = sessions[0]!;
  const last = sessions[sessions.length - 1]!;
  const start = day.format(new Date(first.datetime));
  const end = day.format(new Date(last.datetime));
  const range = start === end ? start : `${start} to ${end}`;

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
