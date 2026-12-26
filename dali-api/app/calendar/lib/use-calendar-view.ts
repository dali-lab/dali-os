import { useSearchParams } from "react-router";
import { formatDateRange, formatDay } from "~/lib/display";
import { buildGridDays, type GridDay } from "~/calendar/lib/layers";
import { parseAnchor, parseView, viewWindow, weekWindow } from "~/calendar/lib/view-window";
import { dropOneVisitParams } from "~/calendar/lib/one-visit-params";
import type { CalendarView } from "~/calendar/lib/types";

// The month/week/day/agenda URL state every calendar surface shares: which view
// is showing, which days it spans, what to call the range, and the four moves
// that change it. Derived entirely from `?view=` / `?anchor=` on the client
// (see view-window.ts), so a view switch repaints from data already in hand.

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

/** A grid day's UTC-anchored date as `YYYY-MM-DD` — the `?anchor=` format. */
export function ymdUtc(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

type Place = { pathname: string; search: string };

/**
 * A different window of this page is on its way: a navigation that is loading
 * and lands on the same route with new search params (prev/next/Today/a
 * mini-month pick). A revalidation after a write is not one — it keeps the
 * current location.
 */
export function isRangeLoading(
  navigation: { state: string; location?: Place },
  current: Place,
): boolean {
  const next = navigation.location;
  return (
    navigation.state === "loading" &&
    next !== undefined &&
    next.pathname === current.pathname &&
    next.search !== current.search
  );
}

export type CalendarViewState = {
  view: CalendarView;
  rangeStart: Date;
  rangeEnd: Date;
  /** The Sunday-start week holding the anchor, whatever the view; the timesheet totals key off it. */
  weekStartIso: string;
  days: GridDay[];
  /** The day the view is centred on — what prev/next and the label key off. */
  focusDate: Date;
  /** 1-based month the view sits in; days outside it are dimmed in month view. */
  anchorMonth: { year: number; month: number };
  /** The dates in view, short enough for a phone. */
  rangeLabel: string;
  /** The same dates, always with their year. */
  rangeTitle: string;
  changeView: (v: CalendarView, options?: { replace?: boolean }) => void;
  /** Page by one day / week / month, in the direction of `delta`. */
  navigate: (delta: number) => void;
  goToday: () => void;
  onTodayNow: boolean;
  /** Drill into one day (a month cell, a mini-month pick). */
  goToDay: (dateUtc: Date) => void;
};

export function useCalendarView(timezone: string): CalendarViewState {
  const [searchParams, setSearchParams] = useSearchParams();

  const view = parseView(searchParams.get("view"));
  const anchorParam = parseAnchor(searchParams.get("anchor") ?? searchParams.get("weekStart"));
  const { start: rangeStart, end: rangeEnd } = viewWindow(timezone, view, anchorParam);
  const dayCount = Math.max(
    1,
    Math.round((rangeEnd.getTime() - rangeStart.getTime()) / 86_400_000),
  );
  const days = buildGridDays(rangeStart.toISOString(), dayCount, timezone);
  // For month view rangeStart is the Sunday before the 1st, so +14d lands
  // mid-month. Agenda shares the month window, so its focus tracks the month too.
  const focusDate =
    view === "month" || view === "agenda"
      ? new Date(rangeStart.getTime() + 14 * 86_400_000)
      : days[0].dateUtc;
  const anchorMonth = { year: focusDate.getUTCFullYear(), month: focusDate.getUTCMonth() + 1 };

  const setParams = (mut: (p: URLSearchParams) => void, replace = false) =>
    setSearchParams(
      (prev) => {
        const p = dropOneVisitParams(new URLSearchParams(prev));
        mut(p);
        return p;
      },
      { preventScrollReset: true, replace },
    );

  const rangeText = (options?: { withYear: boolean }) =>
    view === "day"
      ? formatDay(focusDate, "UTC", options)
      : view === "week"
        ? formatDateRange(days[0].dateUtc, days[days.length - 1].dateUtc, "UTC", options)
        : new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(focusDate);

  return {
    view,
    rangeStart,
    rangeEnd,
    weekStartIso: weekWindow(timezone, anchorParam).start.toISOString(),
    days,
    focusDate,
    anchorMonth,
    rangeLabel: rangeText(),
    rangeTitle: rangeText({ withYear: true }),
    // Touches `view` and nothing else. An absent anchor already means "today",
    // which every view resolves correctly on its own — and leaving the rest of
    // the query identical is what lets shouldRevalidate skip the loader.
    changeView: (v, { replace = false } = {}) => setParams((p) => p.set("view", v), replace),
    navigate: (delta) => {
      const d = new Date(focusDate);
      if (view === "day") d.setUTCDate(d.getUTCDate() + delta);
      else if (view === "week") d.setUTCDate(d.getUTCDate() + delta * 7);
      else d.setUTCMonth(d.getUTCMonth() + delta);
      setParams((p) => {
        p.set("view", view);
        p.set("anchor", ymdUtc(d));
        p.delete("weekStart");
      });
    },
    onTodayNow: rangeStart.getTime() === viewWindow(timezone, view).start.getTime(),
    goToday: () =>
      setParams((p) => {
        p.set("view", view);
        p.delete("anchor");
        p.delete("weekStart");
      }),
    goToDay: (dateUtc) =>
      setParams((p) => {
        p.set("view", "day");
        p.set("anchor", ymdUtc(dateUtc));
        p.delete("weekStart");
      }),
  };
}
