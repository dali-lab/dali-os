import { ChevronLeft, ChevronRight, Globe } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "~/lib/cn";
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

const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

export const eyebrow = "font-os text-[11px] font-extrabold uppercase leading-[14px] tracking-[0.08em] text-os-muted";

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
      <div className={eyebrow}>Available days</div>
      <div className="flex items-center justify-between">
        <div className="font-heading text-[22px] font-bold leading-7 text-guest-ink" aria-live="polite">
          {monthTitle(month)}
        </div>
        <div className="flex gap-1">
          <button
            type="button"
            aria-label="Previous month"
            disabled={!canGoBack}
            onClick={() => onMonth(shiftMonth(month, -1))}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-os-muted hover:bg-brand-off disabled:opacity-40"
          >
            <ChevronLeft className="size-icon" />
          </button>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => onMonth(shiftMonth(month, 1))}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-off text-os-fg hover:bg-os-well"
          >
            <ChevronRight className="size-icon" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 justify-items-center">
        {WEEKDAYS.map((d) => (
          <div key={d} className={cn(eyebrow, "w-11 text-center")}>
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
                      "flex h-11 w-11 items-center justify-center font-os text-[15px] leading-5",
                      isSelected
                        ? "rounded-[6px] rounded-br-[22px] bg-guest-pick font-extrabold text-guest-on-pick"
                        : open
                          ? "rounded-[6px] bg-guest-open font-extrabold text-guest-open-ink hover:bg-guest-open-hover"
                          : "rounded-full text-os-muted",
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
              "flex h-[60px] w-[68px] shrink-0 flex-col items-center justify-center rounded-lg font-os",
              isSelected ? "rounded-br-[22px] bg-guest-pick text-guest-on-pick" : "bg-guest-open text-guest-open-ink",
            )}
          >
            <span className="text-[11px] font-extrabold leading-[14px] tracking-[0.04em]">{weekday}</span>
            <span className="text-lg font-extrabold leading-6">{day}</span>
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
        <button type="button" onClick={() => setEditing(false)} className="font-os text-[13px] font-bold text-guest-link">
          Done
        </button>
      </div>
    );
  }
  if (compact) {
    return (
      <div className="font-os text-[13px] text-os-grey">
        {now ? zoneName(now, timezone) : ""} ·{" "}
        <button type="button" onClick={() => setEditing(true)} className="font-bold text-guest-link">
          Change
        </button>
      </div>
    );
  }
  return (
    <div className="flex h-[38px] items-center gap-2 rounded-lg bg-os-card px-3">
      <Globe className="size-icon shrink-0 text-guest-link" aria-hidden="true" />
      <span className="flex-1 font-os text-[13px] leading-4 text-os-fg">{label}</span>
      <button type="button" onClick={() => setEditing(true)} className="font-os text-[13px] font-bold leading-4 text-guest-link">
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
        className="flex h-[46px] items-center justify-between rounded-lg border border-dashed border-os-container bg-os-card px-4 font-os"
      >
        <span className="text-[15px] font-bold text-os-muted">{guestTime}</span>
        <span className="text-[13px] text-os-muted">Full</span>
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
          "flex h-[46px] min-w-0 flex-1 items-center justify-between rounded-lg border px-4 font-os",
          selected ? "border-guest-pick bg-guest-pick text-guest-on-pick" : "border-os-container text-guest-ink hover:border-os-container-hi",
        )}
      >
        <span className="text-[15px] font-bold leading-5">{guestTime}</span>
        {selected ? (
          <span className="text-[13px] leading-4 text-guest-on-pick/75 md:hidden">{hostLine}</span>
        ) : (
          <span className="text-[13px] leading-4 text-os-grey">{hostLine + seats}</span>
        )}
      </button>
      {selected ? action : null}
    </div>
  );
}

export const yellowButton =
  "inline-flex h-[46px] shrink-0 items-center justify-center rounded-lg rounded-br-[23px] bg-accent-yellow px-6 font-os text-[15px] font-extrabold leading-5 text-navy-deep disabled:opacity-50";
