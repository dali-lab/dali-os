import { ChevronLeft, ChevronRight, Globe } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "~/lib/cn";
import { buttonClasses } from "~/components/ui/Button";
import { Select } from "~/components/ui/floating";
import {
  dayParts,
  formatTime,
  monthTitle,
  monthWeeks,
  shiftMonth,
  timezoneOptions,
  zoneName,
  type Month,
} from "~/booking/lib/guest-time";
import type { Slot } from "~/booking/lib/types";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const guestLink = "text-sm font-semibold text-os-accent-ink hover:underline";

export function MonthGrid({
  month,
  days,
  selected,
  today,
  onSelect,
  onMonth,
}: {
  month: Month;
  days: Set<string>;
  selected: string | null;
  today: string;
  onSelect: (ymd: string) => void;
  onMonth: (m: Month) => void;
}) {
  const canGoBack = `${month.year}-${String(month.month).padStart(2, "0")}` > today.slice(0, 7);
  return (
    <div className="flex w-full flex-col gap-4 md:w-[332px] md:shrink-0">
      <div className="flex items-center justify-between">
        <div className="text-base font-bold text-foreground" aria-live="polite">
          {monthTitle(month)}
        </div>
        <div className="flex gap-1">
          <button
            type="button"
            aria-label="Previous month"
            disabled={!canGoBack}
            onClick={() => onMonth(shiftMonth(month, -1))}
            className={buttonClasses("secondary", "md", "w-8 !px-0")}
          >
            <ChevronLeft className="size-icon" />
          </button>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => onMonth(shiftMonth(month, 1))}
            className={buttonClasses("secondary", "md", "w-8 !px-0")}
          >
            <ChevronRight className="size-icon" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 justify-items-center">
        {WEEKDAYS.map((d) => (
          <div key={d} className={"w-11 text-center text-xs font-semibold text-muted-foreground"}>
            {d}
          </div>
        ))}
      </div>
      <div role="grid" aria-label={monthTitle(month)} className="flex flex-col gap-1">
        {monthWeeks(month).map((week, i) => (
          <div role="row" key={i} className="grid grid-cols-7 justify-items-center">
            {week.map((ymd, j) => {
              if (!ymd) return <div key={j} className="h-11 w-11" role="gridcell" />;
              const day = Number(ymd.slice(8, 10));
              const open = days.has(ymd);
              const isSelected = ymd === selected;
              return (
                <div role="gridcell" key={ymd}>
                  <button
                    type="button"
                    disabled={!open}
                    aria-pressed={isSelected}
                    aria-label={`${monthTitle(month).split(" ")[0]} ${day}${open ? ", times available" : ""}`}
                    onClick={() => onSelect(ymd)}
                    className={cn(
                      "flex h-11 w-11 items-center justify-center rounded-lg text-base transition-colors",
                      isSelected
                        ? "guest-day guest-day--picked"
                        : open
                          ? "guest-day"
                          : "text-muted-foreground",
                    )}
                  >
                    {day}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

export function DayStrip({
  days,
  selected,
  onSelect,
  trailing,
}: {
  days: string[];
  selected: string | null;
  onSelect: (ymd: string) => void;
  trailing?: React.ReactNode;
}) {
  return (
    <div className="flex items-stretch gap-2 overflow-x-auto pb-1" role="group" aria-label="Days with open times">
      {days.map((ymd) => {
        const { weekday, day } = dayParts(ymd);
        const isSelected = ymd === selected;
        return (
          <button
            key={ymd}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onSelect(ymd)}
            className={cn(
              "guest-day flex h-[60px] w-[68px] shrink-0 flex-col items-center justify-center rounded-lg transition-colors",
              isSelected && "guest-day--picked",
            )}
          >
            <span className="text-xs font-normal">{weekday}</span>
            <span className="text-lg font-bold leading-6">{day}</span>
          </button>
        );
      })}
      {trailing}
    </div>
  );
}

export function TimezoneBar({
  timezone,
  onChange,
  compact,
}: {
  timezone: string;
  onChange: (tz: string) => void;
  compact?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);
  const label = now ? `${zoneName(now, timezone)} · ${formatTime(now, timezone)} now` : zoneName(new Date(0), timezone);
  if (editing) {
    return (
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Select
            ariaLabel="Time zone"
            value={timezone}
            options={timezoneOptions(timezone)}
            onChange={(tz) => {
              onChange(tz);
              setEditing(false);
            }}
          />
        </div>
        <button type="button" onClick={() => setEditing(false)} className={guestLink}>
          Done
        </button>
      </div>
    );
  }
  if (compact) {
    return (
      <div className="text-sm text-muted-foreground">
        {now ? zoneName(now, timezone) : ""} ·{" "}
        <button type="button" onClick={() => setEditing(true)} className={guestLink}>
          Change
        </button>
      </div>
    );
  }
  return (
    <div className="flex min-h-[38px] items-center gap-2 rounded-lg bg-background px-3 dark:bg-card">
      <Globe className="size-icon shrink-0 text-os-accent-ink" aria-hidden="true" />
      <span className="flex-1 text-sm text-foreground">{label}</span>
      <button type="button" onClick={() => setEditing(true)} className={guestLink}>
        Change
      </button>
    </div>
  );
}

export function SlotRow({
  slot,
  guestTimezone,
  hostTimezone,
  hostName,
  officeHours,
  selected,
  onSelect,
  action,
}: {
  slot: Slot;
  guestTimezone: string;
  hostTimezone: string;
  hostName: string;
  officeHours: boolean;
  selected: boolean;
  onSelect: (slot: Slot) => void;
  action: React.ReactNode;
}) {
  const guestTime = formatTime(slot.start, guestTimezone);
  const hostFirst = hostName.split(" ")[0];
  if (slot.full) {
    return (
      <div
        aria-disabled="true"
        className="flex h-11 items-center justify-between rounded-lg border border-border bg-background px-4 dark:bg-card"
      >
        <span className="text-base font-semibold text-muted-foreground">{guestTime}</span>
        <span className="text-sm text-muted-foreground">Full</span>
      </div>
    );
  }
  const hostLine = `${formatTime(slot.start, hostTimezone)} for ${hostFirst}`;
  const seats = officeHours ? ` · ${slot.seatsLeft} ${slot.seatsLeft === 1 ? "seat" : "seats"} left` : "";
  return (
    <div className="flex gap-2">
      <button
        type="button"
        aria-pressed={selected}
        onClick={() => onSelect(slot)}
        className={cn(
          "flex h-11 min-w-0 flex-1 items-center justify-between rounded-lg px-4 transition-colors",
          selected ? "guest-day guest-slot--picked" : "border border-border text-os-accent-ink hover:border-os-container-hi hover:bg-os-card-hover",
        )}
      >
        <span className="text-base font-semibold">{guestTime}</span>
        {selected ? (
          <span className="text-sm md:hidden">{hostLine}</span>
        ) : (
          <span className="text-sm text-muted-foreground">{hostLine + seats}</span>
        )}
      </button>
      {selected ? action : null}
    </div>
  );
}
