import type { GeneralCalendarEvent } from "~/calendar/lib/general-calendar";
import type { MonthDayDTO, MonthEvent, MonthEventKind } from "~/components/MonthCalendarPanel";
import { getZonedYMD, zonedDayStartUtc } from "~/lib/timezone";

/* ------------------------------------------------------------------ */
/* Month grid                                                          */
/* ------------------------------------------------------------------ */

const pad2 = (n: number) => String(n).padStart(2, "0");
const dateKey = (d: Date) =>
  `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;

/**
 * The month window a month grid shows, in the viewer's timezone. `?month=<n>`
 * shifts it (0 = this month), bounded like `?week=` so a hand-edited URL can't
 * ask an expander for an absurd range.
 *
 * The grid always spans whole Sunday→Saturday rows, so it carries a few days
 * of the neighbouring months (`inMonth: false`).
 */
export function resolveMonthWindow(
  request: Request,
  timeZone: string,
  now = new Date(),
): {
  monthOffset: number;
  gridStart: Date;
  gridEnd: Date;
  monthDays: MonthDayDTO[];
  monthLabel: string;
} {
  const raw = Number(new URL(request.url).searchParams.get("month"));
  const monthOffset = Number.isFinite(raw)
    ? Math.trunc(Math.min(24, Math.max(-24, raw)))
    : 0;

  const today = getZonedYMD(now, timeZone);
  // Month arithmetic runs on UTC calendar dates so rollover is exact; the
  // timezone only re-enters when a cell is turned back into an instant.
  const anchor = new Date(Date.UTC(today.year, today.month - 1 + monthOffset, 1));
  const year = anchor.getUTCFullYear();
  const month = anchor.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const leading = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const cells = Math.ceil((leading + daysInMonth) / 7) * 7;
  const gridFirst = new Date(Date.UTC(year, month, 1 - leading));

  const todayMidnight = new Date(Date.UTC(today.year, today.month - 1, today.day));

  const monthDays: MonthDayDTO[] = Array.from({ length: cells }).map((_, i) => {
    const d = new Date(gridFirst.getTime() + i * 86_400_000);
    return {
      num: d.getUTCDate(),
      key: dateKey(d),
      inMonth: d.getUTCMonth() === month,
      isToday: d.getTime() === todayMidnight.getTime(),
    };
  });

  const gridLast = new Date(gridFirst.getTime() + cells * 86_400_000);
  return {
    monthOffset,
    gridStart: zonedDayStartUtc(
      gridFirst.getUTCFullYear(),
      gridFirst.getUTCMonth() + 1,
      gridFirst.getUTCDate(),
      timeZone,
    ),
    gridEnd: zonedDayStartUtc(
      gridLast.getUTCFullYear(),
      gridLast.getUTCMonth() + 1,
      gridLast.getUTCDate(),
      timeZone,
    ),
    monthDays,
    monthLabel: new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(year, month, 1))),
  };
}

/** Cell index for each day of a month grid, keyed by local calendar date. */
export function monthDayIndex(days: readonly MonthDayDTO[]): Map<string, number> {
  return new Map(days.map((d, i) => [d.key, i]));
}

/**
 * Place an event on the month grid, or null when it falls outside it. Unlike
 * the week grid this keeps all-day entries — a day cell is a list, not an hour
 * column, so they have somewhere to go.
 */
export function toMonthEvent(
  input: {
    id: string;
    kind: MonthEventKind;
    label: string;
    start: Date;
    allDay?: boolean;
    href?: string | null;
  },
  dayIndexByKey: ReadonlyMap<string, number>,
  timeZone: string,
): MonthEvent | null {
  const ymd = getZonedYMD(input.start, timeZone);
  const dayIdx = dayIndexByKey.get(
    `${ymd.year}-${pad2(ymd.month)}-${pad2(ymd.day)}`,
  );
  if (dayIdx === undefined) return null;
  return {
    id: input.id,
    kind: input.kind,
    dayIdx,
    label: input.label,
    startAt: input.start.toISOString(),
    allDay: input.allDay ?? false,
    href: input.href ?? null,
  };
}

/** The DALI General Calendar feed as month-grid events. */
export function generalCalendarMonthEvents(
  events: readonly GeneralCalendarEvent[],
  dayIndexByKey: ReadonlyMap<string, number>,
  timeZone: string,
): MonthEvent[] {
  const out: MonthEvent[] = [];
  for (const ev of events) {
    const mapped = toMonthEvent(
      {
        id: `ics:${ev.start.toISOString()}:${ev.summary}`,
        kind: "general",
        label: ev.summary,
        start: ev.start,
        allDay: ev.allDay,
      },
      dayIndexByKey,
      timeZone,
    );
    if (mapped) out.push(mapped);
  }
  return out;
}
