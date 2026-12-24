import { useEffect, useMemo, useRef, useState } from "react";
import { WeekGrid } from "~/calendar/components/WeekGrid";
import { buildGridDays, placeBlock } from "~/calendar/lib/layers";
import { HOUR_PX, formatHourMinute } from "~/calendar/lib/event-block";
import type { EventBlock } from "~/calendar/lib/types";
import { ToggleChip } from "~/components/ui/ToggleChip";
import { OS_SURFACE_CLASS } from "~/components/ui/floating/styles";
import { DAY_NAMES, mergeWindows } from "~/booking/lib/host-ui";
import type { BookingWindow } from "~/booking/lib/types";

function clock(minute: number): string {
  const h = Math.floor(minute / 60) % 12 || 12;
  const m = minute % 60;
  return m ? `${h}:${String(m).padStart(2, "0")}` : String(h);
}

export function shortRange(w: BookingWindow): string {
  if (w.startMinute === 0 && w.endMinute >= 1440) return "All day";
  const meridiem = (minute: number) => (minute % 1440 >= 720 ? "PM" : "AM");
  const start = meridiem(w.startMinute);
  const end = meridiem(w.endMinute);
  return start === end
    ? `${clock(w.startMinute)} to ${clock(w.endMinute)} ${end}`
    : `${clock(w.startMinute)} ${start} to ${clock(w.endMinute)} ${end}`;
}

export type BusyWeek = { startIso: string; busy: { start: string; end: string }[] };

const FIRST_VISIBLE_HOUR = 8;
const BUSY_STYLE = {
  backgroundColor: "color-mix(in srgb, var(--color-os-well) 85%, transparent)",
  backgroundImage:
    "repeating-linear-gradient(135deg, color-mix(in srgb, var(--color-os-container-hi) 40%, transparent) 0 2px, transparent 2px 7px)",
};

export function WindowsWeekGrid({
  windows,
  onChange,
  busyWeek,
  timezone,
}: {
  windows: BookingWindow[];
  onChange: (next: BookingWindow[]) => void;
  busyWeek: BusyWeek;
  timezone: string;
}) {
  const days = useMemo(() => buildGridDays(busyWeek.startIso, 7, timezone), [busyWeek.startIso, timezone]);
  const busyByDay = useMemo(() => {
    const into: Record<number, EventBlock[]> = {};
    for (const b of busyWeek.busy) placeBlock(days, timezone, b.start, b.end, { label: "Busy", className: "" }, into);
    return into;
  }, [busyWeek.busy, days, timezone]);
  const [selected, setSelected] = useState<number | null>(null);
  const [copying, setCopying] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = FIRST_VISIBLE_HOUR * HOUR_PX;
  }, []);

  const dayIdxOf = (dow: number) => days.findIndex((d) => d.dayOfWeek === dow);
  const current = selected === null ? null : windows[selected] ?? null;
  const covers = (dow: number) =>
    current !== null &&
    windows.some((w) => w.dayOfWeek === dow && w.startMinute <= current.startMinute && w.endMinute >= current.endMinute);

  const deselect = (next = windows) => {
    setSelected(null);
    setCopying(false);
    onChange(mergeWindows(next));
  };

  const update = (patch: Partial<BookingWindow>) => {
    if (selected === null) return;
    onChange(windows.map((w, i) => (i === selected ? { ...w, ...patch } : w)));
  };

  return (
    <div ref={scrollRef} className="max-h-[26rem] overflow-y-auto rounded-lg border border-border" data-testid="windows-week-grid">
      <WeekGrid
        days={days}
        eventsByDay={{}}
        stickyHeader
        clean
        clickDurationHours={1}
        fitWidth
        onDayPointerSelect={(dayIdx, startHour, endHour) =>
          onChange(
            mergeWindows([
              ...windows,
              { dayOfWeek: days[dayIdx].dayOfWeek, startMinute: Math.round(startHour * 60), endMinute: Math.round(endHour * 60) },
            ]),
          )
        }
        backgroundLayer={(dayIdx) =>
          (busyByDay[dayIdx] ?? []).map((b, i) => (
            <div
              key={i}
              data-busy
              className="pointer-events-none absolute left-0.5 right-0.5 z-[2] overflow-hidden rounded-md border border-os-container-hi px-1.5 py-0.5 text-[11px] text-muted-foreground"
              style={{ top: b.startHour * HOUR_PX, height: b.duration * HOUR_PX, ...BUSY_STYLE }}
            >
              Busy
            </div>
          ))
        }
        overlayLayer={(dayIdx) =>
          windows.map((w, i) =>
            i === selected || dayIdxOf(w.dayOfWeek) !== dayIdx ? null : (
              <button
                key={i}
                type="button"
                aria-label={`${DAY_NAMES[w.dayOfWeek]}, ${formatHourMinute(w.startMinute / 60)} to ${formatHourMinute(w.endMinute / 60)}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setSelected(i)}
                className="absolute left-0.5 right-0.5 z-[1] flex items-start overflow-hidden rounded-md border-l-[3px] border-os-accent-ink bg-os-accent-ink/20 px-1.5 py-1 text-left text-[11px] font-semibold leading-tight text-foreground"
                style={{ top: (w.startMinute / 60) * HOUR_PX, height: ((w.endMinute - w.startMinute) / 60) * HOUR_PX }}
              >
                {shortRange(w)}
              </button>
            ),
          )
        }
        selection={
          current ? { dayIdx: dayIdxOf(current.dayOfWeek), startHour: current.startMinute / 60, endHour: current.endMinute / 60 } : null
        }
        onSelectionResize={(startHour, endHour) =>
          update({ startMinute: Math.round(startHour * 60), endMinute: Math.round(endHour * 60) })
        }
        onSelectionDismiss={() => deselect()}
        selectionPopover={() =>
          current && (
            <div className={`${OS_SURFACE_CLASS} flex w-56 flex-col gap-3 p-3`} role="dialog" aria-label="Open window">
              <div>
                <p className="text-sm font-semibold text-foreground">{DAY_NAMES[current.dayOfWeek]}</p>
                <p className="text-sm text-muted-foreground">
                  {formatHourMinute(current.startMinute / 60)} to {formatHourMinute(current.endMinute / 60)}
                </p>
              </div>
              {copying ? (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Copy to">
                  {DAY_NAMES.map((name, dow) =>
                    dow === current.dayOfWeek ? null : (
                      <ToggleChip
                        key={dow}
                        on={covers(dow)}
                        onToggle={() => onChange([...windows, { ...current, dayOfWeek: dow }])}
                        disabled={covers(dow)}
                      >
                        {name.slice(0, 3)}
                      </ToggleChip>
                    ),
                  )}
                </div>
              ) : (
                <button type="button" onClick={() => setCopying(true)} className="self-start text-sm font-semibold text-os-accent-ink hover:underline">
                  Copy to other days
                </button>
              )}
              <button
                type="button"
                onClick={() => deselect(windows.filter((_, i) => i !== selected))}
                className="self-start text-sm font-semibold text-destructive hover:underline"
              >
                Remove
              </button>
            </div>
          )
        }
      />
    </div>
  );
}
