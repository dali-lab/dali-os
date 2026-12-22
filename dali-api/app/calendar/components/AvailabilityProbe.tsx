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
// Only a click, tap or explicit keyboard confirmation selects a start.
export function AvailabilityProbe({
  date, at, namesFor, onPick,
}: {
  date: Date;
  onPick?: (hour: number) => void;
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

  const press = useRef<{ x: number; y: number } | null>(null);
  const cellAt = (y: number) => Math.max(0, Math.min(lastCell, Math.floor(y / (HOUR_PX * SNAP_HOURS))));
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
  const count = known ? `${names.available.length}/${known} free` : "Unknown";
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
      aria-description={onPick ? "Use the arrow keys to explore times and Enter to choose a start time." : undefined}
      aria-keyshortcuts={onPick ? "Enter Space" : undefined}
      className={`absolute inset-0 z-30 focus:outline-none ${onPick ? "cursor-pointer select-none" : ""}`}
      onClick={(e) => {
        const start = press.current;
        press.current = null;
        if (!onPick || !start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) return;
        const next = cellAt(e.clientY - e.currentTarget.getBoundingClientRect().top);
        setCell(next);
        setOpen(false);
        onPick(next * SNAP_HOURS);
      }}
      onPointerCancel={() => { press.current = null; }}
      onPointerMove={(e) => {
        if (e.buttons || e.pointerType === "touch") return;
        const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
        setKeyboard(false);
        setCell(cellAt(y));
        setOpen(true);
      }}
      onPointerLeave={() => { if (!keyboard) setOpen(false); }}
      onPointerDown={(e) => {
        press.current = { x: e.clientX, y: e.clientY };
        setOpen(false);
        setKeyboard(false);
      }}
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
        if (onPick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          e.stopPropagation();
          onPick(hour);
        } else if (e.key === "Escape" && open) {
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
              className={`${Z.tooltip} pointer-events-none flex w-56 max-w-[90vw] flex-col gap-1 rounded-os-card border border-border bg-os-card p-2.5 text-xs text-foreground shadow-lg`}>
              <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
                <span>{range}</span><span className="tabular-nums">{count}</span>
              </div>
              {groups.map(([label, list]) => list.length > 0 && (
                <div key={label} className="break-words leading-5">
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
