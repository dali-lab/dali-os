// Compact month navigator — a 6×7 date picker for jumping the calendar to any
// day (the mini-month every reference calendar carries). Self-contained: it
// tracks the month it's showing, pages with the chevrons, and calls onPick with
// the chosen day at UTC midnight (matching the rest of the calendar's UTC-anchored
// day math). Today and the currently-viewed day (or week) are highlighted.

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "~/lib/cn";
import type { CalendarView } from "~/calendar/lib/types";

const WEEKDAY_LABELS = ["S", "M", "T", "W", "T", "F", "S"];

function ymdKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
    d.getUTCDate(),
  ).padStart(2, "0")}`;
}

export function MiniMonth({
  focusDate,
  view,
  timezone,
  onPick,
}: {
  /** The day the calendar is currently centered on (opens on its month). */
  focusDate: Date;
  view: CalendarView;
  timezone: string;
  onPick: (dateUtc: Date) => void;
}) {
  const [shown, setShown] = useState({
    year: focusDate.getUTCFullYear(),
    month: focusDate.getUTCMonth(), // 0-based
  });

  const todayKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const focusKey = ymdKey(focusDate);
  // Week view's focusDate is the week's Sunday and month/agenda's is a mid-month
  // placeholder, so only day view has a single day worth marking.
  const focusStart = Date.UTC(focusDate.getUTCFullYear(), focusDate.getUTCMonth(), focusDate.getUTCDate());
  const isFocused = (d: Date, key: string) =>
    view === "day"
      ? key === focusKey
      : view === "week" && d.getTime() >= focusStart && d.getTime() < focusStart + 7 * 86_400_000;

  const firstUtc = new Date(Date.UTC(shown.year, shown.month, 1));
  const gridStart = new Date(firstUtc.getTime() - firstUtc.getUTCDay() * 86_400_000);
  const cells = Array.from({ length: 42 }, (_, i) => new Date(gridStart.getTime() + i * 86_400_000));

  const monthLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(firstUtc);

  const gridRef = useRef<HTMLDivElement | null>(null);
  const pendingDir = useRef(0);
  const step = (delta: number) => {
    pendingDir.current = delta;
    setShown((s) => {
      const d = new Date(Date.UTC(s.year, s.month + delta, 1));
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
    });
  };
  useEffect(() => {
    const dir = pendingDir.current;
    pendingDir.current = 0;
    const el = gridRef.current;
    if (!dir || !el || typeof el.animate !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.animate(
      [
        { transform: `translateX(${dir * 16}px)`, opacity: 0.3 },
        { transform: "translateX(0)", opacity: 1 },
      ],
      { duration: 200, easing: "cubic-bezier(0.2, 0, 0, 1)" },
    );
  }, [shown]);

  return (
    <div className="w-full min-w-0 select-none p-2">
      <div className="mb-1 flex items-center justify-between px-1">
        <span className="min-w-0 truncate text-sm font-semibold text-foreground">{monthLabel}</span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label="Previous month"
            className="grid h-6 w-6 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ChevronLeft className="size-icon" />
          </button>
          <button
            type="button"
            onClick={() => step(1)}
            aria-label="Next month"
            className="grid h-6 w-6 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ChevronRight className="size-icon" />
          </button>
        </div>
      </div>
      <div ref={gridRef} className="grid grid-cols-7">
        {WEEKDAY_LABELS.map((w, i) => (
          <div key={i} className="grid h-6 place-items-center text-[10px] font-medium text-muted-foreground">
            {w}
          </div>
        ))}
        {cells.map((d, i) => {
          const key = ymdKey(d);
          const inMonth = d.getUTCMonth() === shown.month;
          const isToday = key === todayKey;
          const isFocus = isFocused(d, key);
          const weekBand = isFocus && view === "week";
          return (
            <button
              key={i}
              type="button"
              aria-current={isFocus ? "date" : undefined}
              onClick={() => onPick(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())))}
              className={cn(
                "grid h-8 place-items-center text-xs",
                weekBand
                  ? cn(
                      "font-semibold",
                      isToday ? "bg-os-accent text-os-on-accent" : "bg-muted text-foreground",
                      i % 7 === 0 && "rounded-l-md",
                      i % 7 === 6 && "rounded-r-md",
                    )
                  : cn(
                      "rounded-md",
                      isToday
                        ? "bg-os-accent font-semibold text-os-on-accent"
                        : isFocus
                          ? "bg-muted font-semibold text-foreground"
                          : inMonth
                            ? "text-foreground hover:bg-muted/50"
                            : "text-muted-foreground hover:bg-muted/50",
                    ),
              )}
            >
              {d.getUTCDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}
