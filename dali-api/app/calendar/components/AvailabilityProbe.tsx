import { useEffect, useRef, useState } from "react";
import { autoUpdate, flip, FloatingPortal, offset, shift, useFloating } from "@floating-ui/react";
import { DAY_LABELS, HOUR_PX, SNAP_HOURS } from "~/calendar/lib/event-block";
import { Z } from "~/components/ui/z";

export type AvailabilityNames = {
  available: string[];
  busy: string[];
  outsideHours: string[];
  unknown: string[];
};

const time = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const lastCell = 24 / SNAP_HOURS - 1;

// One focus stop per day. Inspecting a quarter-hour never changes the meeting.
// The week grid still owns the pointer gesture for selecting a range.
export function AvailabilityProbe({
  date, at, namesFor,
}: {
  date: Date;
  at: (hour: number) => number;
  namesFor: (start: number, end: number) => AvailabilityNames;
}) {
  const [cell, setCell] = useState(9 / SNAP_HOURS);
  const [open, setOpen] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const { refs, floatingStyles } = useFloating({
    placement: "right",
    strategy: "fixed",
    middleware: [offset(8), flip(), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  });
  const mark = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (open && keyboard) mark.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [cell, keyboard, open]);

  const hour = cell * SNAP_HOURS;
  const start = at(hour);
  const end = at(hour + SNAP_HOURS);
  const names = namesFor(start, end);
  const known = names.available.length + names.busy.length + names.outsideHours.length;
  const groups = [
    ["Free", names.available],
    ["Busy", names.busy],
    ["Outside working hours", names.outsideHours],
    ["Unknown", names.unknown],
  ] as const;
  const day = DAY_LABELS[date.getUTCDay()];
  const range = `${day} ${time(start)}–${time(end)}`;
  const count = `${names.available.length}/${known} free`;
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={`${day} availability`}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={lastCell}
      aria-valuenow={cell}
      aria-valuetext={[`${range}, ${count}`, ...groups.filter(([, list]) => list.length).map(([label, list]) => `${label} ${list.join(", ")}`)].join(". ")}
      className="absolute inset-0 z-30 focus:outline-none"
      onPointerMove={(e) => {
        if (e.buttons || e.pointerType === "touch") return;
        const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
        setKeyboard(false);
        setCell(Math.max(0, Math.min(lastCell, Math.floor(y / (HOUR_PX * SNAP_HOURS)))));
        setOpen(true);
      }}
      onPointerLeave={() => { if (!keyboard) setOpen(false); }}
      onPointerDown={() => { setOpen(false); setKeyboard(false); }}
      onFocus={(e) => {
        if (e.currentTarget.matches(":focus-visible")) {
          setOpen(true);
          setKeyboard(true);
        }
      }}
      onBlur={() => setOpen(false)}
      onKeyDown={(e) => {
        const keys: Record<string, number> = {
          ArrowDown: cell + 1, ArrowUp: cell - 1, ArrowRight: cell + 1, ArrowLeft: cell - 1,
          PageDown: cell + 4, PageUp: cell - 4, Home: 0, End: lastCell,
        };
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
        } else if (Object.hasOwn(keys, e.key)) {
          e.preventDefault();
          e.stopPropagation();
          setKeyboard(true);
          setOpen(true);
          setCell(Math.max(0, Math.min(lastCell, keys[e.key])));
        }
      }}
    >
      {open && (
        <div
          ref={refs.setReference}
          className="pointer-events-none absolute inset-x-0 ring-2 ring-inset ring-os-focus"
          style={{ top: hour * HOUR_PX, height: SNAP_HOURS * HOUR_PX }}
        >
          <div ref={mark} className="h-full scroll-mt-14" />
          <FloatingPortal>
            <div ref={refs.setFloating} style={floatingStyles} role="tooltip"
              className={`${Z.tooltip} pointer-events-none flex w-64 max-w-[90vw] flex-col gap-2 rounded-os-card border border-border bg-os-card p-3 text-xs text-foreground shadow-lg`}>
              <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
                <span>{range}</span><span className="tabular-nums">{count}</span>
              </div>
              {groups.map(([label, list]) => list.length > 0 && (
                <div key={label} className="break-words">
                  <span className="mr-1.5 font-medium text-muted-foreground">{label}</span>
                  {list.slice(0, 5).join(", ")}{list.length > 5 && ` +${list.length - 5}`}
                </div>
              ))}
            </div>
          </FloatingPortal>
        </div>
      )}
    </div>
  );
}
