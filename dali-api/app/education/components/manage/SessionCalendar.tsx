import type { KeyboardEvent } from "react";
import { cn } from "~/lib/cn";
import { formatTimeRange, groupByDay, monthDays, monthOf, weekDays, type LocalSession } from "./session-calendar";

export type CalendarSession = LocalSession & { label: string; location: string | null };

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MAX_MONTH_CHIPS = 3;

function SessionChip({ s, onOpen, roomy = false }: { s: CalendarSession; onOpen: (id: string) => void; roomy?: boolean }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(s.id);
      }}
      title={`${s.label} · ${formatTimeRange(s.start, s.end)}`}
      className={cn(
        "flex w-full min-w-0 flex-col rounded-md bg-os-accent-ink/15 px-2 text-left transition-colors hover:bg-os-accent-ink/25",
        roomy ? "gap-0.5 py-2" : "py-1",
      )}
    >
      <span className="truncate text-xs font-semibold text-foreground">{s.label}</span>
      <span className="truncate text-[11px] text-muted-foreground">{formatTimeRange(s.start, s.end)}</span>
      {roomy && s.location && <span className="truncate text-[11px] text-muted-foreground">{s.location}</span>}
    </button>
  );
}

function DayCell({
  day,
  sessions,
  today,
  muted,
  tall,
  onOpen,
  onNew,
}: {
  day: string;
  sessions: CalendarSession[];
  today: string;
  muted: boolean;
  tall: boolean;
  onOpen: (id: string) => void;
  onNew?: (day: string) => void;
}) {
  const shown = tall ? sessions : sessions.slice(0, MAX_MONTH_CHIPS);
  const hidden = sessions.length - shown.length;
  const cellClass = cn(
    "group flex min-w-0 flex-col gap-1 border-b border-r border-border p-1.5",
    tall ? "min-h-64" : "min-h-28",
    muted && "bg-os-well/60",
  );
  const add = onNew
    ? {
        role: "button",
        tabIndex: 0,
        "aria-label": `Add a session on ${day}`,
        onClick: () => onNew(day),
        onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onNew(day);
          }
        },
      }
    : {};
  return (
    <div
      {...add}
      className={cn(
        cellClass,
        onNew &&
          "cursor-pointer transition-colors hover:bg-os-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
      )}
    >
      <span
        className={cn(
          "flex h-6 w-6 items-center justify-center rounded-full text-xs",
          day === today ? "bg-os-accent font-semibold text-os-on-accent" : muted ? "text-os-muted" : "text-foreground",
        )}
      >
        {Number(day.slice(8, 10))}
      </span>
      {shown.map((s) => (
        <SessionChip key={s.id} s={s} onOpen={onOpen} roomy={tall} />
      ))}
      {hidden > 0 && <span className="px-1 text-[11px] text-muted-foreground">{hidden} more</span>}
    </div>
  );
}

export function SessionCalendar({
  view,
  focusDay,
  today,
  sessions,
  onOpen,
  onNew,
}: {
  view: "month" | "week";
  focusDay: string;
  today: string;
  sessions: CalendarSession[];
  onOpen: (id: string) => void;
  onNew?: (day: string) => void;
}) {
  const byDay = groupByDay(sessions);
  const anchor = monthOf(focusDay);
  const days = view === "month" ? monthDays(anchor) : weekDays(focusDay);
  const inMonth = (day: string) => view === "week" || monthOf(day).month === anchor.month;

  return (
    <div className="overflow-hidden rounded-os-card border border-border bg-card">
      <div className="grid grid-cols-7 border-b border-border bg-os-well">
        {WEEKDAY_LABELS.map((w, i) => (
          <div key={w} className="py-2 text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {w}
            {view === "week" && <span className="ml-1 font-normal normal-case">{Number(days[i]!.slice(8, 10))}</span>}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 [&>*:nth-child(7n)]:border-r-0">
        {days.map((day) => (
          <DayCell
            key={day}
            day={day}
            sessions={byDay.get(day) ?? []}
            today={today}
            muted={!inMonth(day)}
            tall={view === "week"}
            onOpen={onOpen}
            onNew={onNew}
          />
        ))}
      </div>
    </div>
  );
}
