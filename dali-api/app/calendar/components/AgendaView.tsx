// Agenda (list) view — the month's events as a chronological, day-grouped list
// instead of a time grid. Shares the merged EventBlocks the week/month grids use.
// All-day events (which the week/day grid shows in a separate band) are folded
// into the same map here and render as "All day" rows, sorted to the top of the
// day. A row opens its event through the block's own handler (composer /
// timesheet editor), falling back to drilling into the day.

import { IssueIcon } from "./IssueIcon";

import { cn } from "~/lib/cn";
import { eventSkin } from "~/calendar/lib/event-block";
import type { GridDay } from "~/calendar/lib/layers";
import type { EventBlock } from "~/calendar/lib/types";

function fmtHour(h: number): string {
  const hours = Math.floor(h);
  const mins = Math.round((h - hours) * 60);
  const period = hours < 12 || hours === 24 ? "AM" : "PM";
  let h12 = hours % 12;
  if (h12 === 0) h12 = 12;
  return `${h12}:${String(mins).padStart(2, "0")} ${period}`;
}

function AgendaRow({ block, onDrill }: { block: EventBlock; onDrill: () => void }) {
  const dot = block.bgColor ?? undefined;
  // This list has no coloured surface to hollow out, so the dot carries the
  // same signal: a ring for an invite you haven't answered, solid otherwise.
  const skin = eventSkin(block);
  return (
    <button
      type="button"
      onClick={(e) => {
        // Prefer the event's own action (composer for writable events, the
        // timesheet editor for logged entries); otherwise drill into the day.
        if (block.onEdit) block.onEdit(e.currentTarget.getBoundingClientRect());
        else if (block.onClick) block.onClick();
        else onDrill();
      }}
      title={block.issue || undefined}
      className={cn(
        "flex w-full items-baseline gap-3 rounded-md px-2 py-1.5 text-left transition-opacity hover:bg-muted",
        block.dimmed && "opacity-30",
      )}
    >
      <span className="w-24 shrink-0 text-xs tabular-nums text-muted-foreground">
        {block.allDay ? "All day" : fmtHour(block.startHour)}
      </span>
      <span
        className={cn(
          "mt-1 h-2.5 w-2.5 shrink-0 rounded-full",
          skin.outlined && `border-2 ${skin.className}`,
        )}
        style={skin.outlined ? skin.style : dot ? { backgroundColor: dot } : undefined}
        aria-hidden
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 text-sm text-foreground">
          {block.issue && <IssueIcon className="h-[18px] w-[18px] text-xs" />}
          <span className="truncate">{block.label}</span>
          {block.issue && <span className="sr-only">{block.issue}</span>}
        </span>
        {block.location && (
          <span className="block truncate text-xs text-muted-foreground">{block.location}</span>
        )}
      </span>
      {!block.allDay && (
        <span className="shrink-0 text-xs text-muted-foreground">
          {fmtHour(block.startHour + block.duration)}
        </span>
      )}
    </button>
  );
}

export function AgendaView({
  days,
  eventsByDay,
  timezone,
  onSelectDay,
}: {
  days: GridDay[];
  eventsByDay: Record<number, EventBlock[]>;
  timezone: string;
  onSelectDay: (dateUtc: Date) => void;
}) {
  const todayYmd = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const rows = days
    .map((day, idx) => ({
      day,
      idx,
      blocks: (eventsByDay[idx] ?? []).slice().sort((a, b) => a.startHour - b.startHour),
    }))
    .filter((r) => r.blocks.length > 0);

  if (rows.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 py-16 text-sm text-muted-foreground">
        <EmptyRangeArt />
        <p>Nothing scheduled in this range.</p>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-4 py-2">
        {rows.map(({ day, idx, blocks }) => {
          const dayKey = `${day.dateUtc.getUTCFullYear()}-${String(day.dateUtc.getUTCMonth() + 1).padStart(2, "0")}-${String(
            day.dateUtc.getUTCDate(),
          ).padStart(2, "0")}`;
          const isToday = dayKey === todayYmd;
          const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" }).format(day.dateUtc);
          const monthDay = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(
            day.dateUtc,
          );
          return (
            <div key={idx} className="flex gap-3">
              <button
                type="button"
                onClick={() => onSelectDay(day.dateUtc)}
                className="flex w-14 shrink-0 flex-col items-center pt-1.5"
              >
                <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {weekday}
                </span>
                <span
                  className={cn(
                    "grid h-8 w-8 place-items-center rounded-full text-sm font-semibold",
                    isToday ? "bg-os-accent text-os-on-accent" : "text-foreground",
                  )}
                >
                  {day.dateUtc.getUTCDate()}
                </span>
                <span className="sr-only">{monthDay}</span>
              </button>
              <div className="min-w-0 flex-1 border-l border-border pl-2">
                {blocks.map((b, i) => (
                  <AgendaRow key={i} block={b} onDrill={() => onSelectDay(day.dateUtc)} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function EmptyRangeArt() {
  return (
    <div data-empty-agenda-art className="w-20 overflow-hidden rounded-md border border-os-container bg-os-nav" aria-hidden>
      <div className="h-2.5 bg-os-accent/70" />
      <div className="grid grid-cols-5 gap-0.5 p-1.5">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="h-2.5 rounded-[2px] bg-os-container/70" />
        ))}
      </div>
    </div>
  );
}
