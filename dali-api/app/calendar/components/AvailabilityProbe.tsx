import { useEffect, useRef, useState } from "react";
import { autoUpdate, flip, FloatingPortal, offset, shift, useFloating } from "@floating-ui/react";
import { cn } from "~/lib/cn";
import { formatTimeOnly } from "~/lib/display";
import { DAY_LABELS, HOUR_PX, SNAP_HOURS } from "~/calendar/lib/event-block";
import { OS_SURFACE_CLASS } from "~/components/ui/floating/styles";
import { Z } from "~/components/ui/z";

export type AvailabilityNames = Record<"available" | "busy" | "outsideHours" | "unknown", string[]>;

const LAST_CELL = 24 / SNAP_HOURS - 1;
const NAMES_SHOWN = 5;
const clampCell = (cell: number) => Math.max(0, Math.min(LAST_CELL, cell));

/** Names who is free at each quarter hour of one day, on hover or with the arrow keys.
 *  Pointer presses pass through to the grid, which owns selecting a time. */
export function AvailabilityProbe({
  dayOfWeek,
  timezone,
  at,
  namesFor,
  onPick,
}: {
  dayOfWeek: number;
  timezone: string;
  /** The instant a wall-clock hour of this day falls on. */
  at: (hour: number) => number;
  namesFor: (startMs: number, endMs: number) => AvailabilityNames;
  /** Enter or Space on a time. */
  onPick?: (hour: number) => void;
}) {
  const [cell, setCell] = useState(9 / SNAP_HOURS);
  const [shownBy, setShownBy] = useState<"pointer" | "keyboard" | null>(null);
  const { refs, floatingStyles } = useFloating({
    placement: "right",
    strategy: "fixed",
    middleware: [offset(8), flip(), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  });
  const mark = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (shownBy === "keyboard") mark.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [cell, shownBy]);

  const hour = cell * SNAP_HOURS;
  const startMs = at(hour);
  const endMs = at(hour + SNAP_HOURS);
  const names = namesFor(startMs, endMs);
  const known = names.available.length + names.busy.length + names.outsideHours.length;
  const groups = (
    [
      ["Free", names.available],
      ["Busy", names.busy],
      ["Outside working hours", names.outsideHours],
      ["Unknown", names.unknown],
    ] as const
  ).filter(([, list]) => list.length > 0);
  const day = DAY_LABELS[dayOfWeek];
  const range = `${day} ${formatTimeOnly(new Date(startMs), timezone)} – ${formatTimeOnly(new Date(endMs), timezone)}`;
  const count = known > 0 ? `${names.available.length}/${known} free` : "Unknown";

  const moves: Record<string, number> = {
    ArrowDown: cell + 1,
    ArrowRight: cell + 1,
    ArrowUp: cell - 1,
    ArrowLeft: cell - 1,
    PageDown: cell + 4,
    PageUp: cell - 4,
    Home: 0,
    End: LAST_CELL,
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={`${day} availability`}
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={LAST_CELL}
      aria-valuenow={cell}
      aria-valuetext={[`${range}, ${count}`, ...groups.map(([label, list]) => `${label}: ${list.join(", ")}`)].join(". ")}
      aria-description={onPick ? "Use the arrow keys to move through the day and Enter to choose a start time." : undefined}
      className="absolute inset-0 z-[4] select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      onPointerMove={(e) => {
        if (e.pointerType === "touch" || e.buttons) return;
        const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
        setCell(clampCell(Math.floor(y / (HOUR_PX * SNAP_HOURS))));
        setShownBy("pointer");
      }}
      onPointerLeave={() => setShownBy((by) => (by === "pointer" ? null : by))}
      onPointerDown={() => setShownBy(null)}
      onFocus={(e) => {
        if (e.currentTarget.matches(":focus-visible")) setShownBy("keyboard");
      }}
      onBlur={() => setShownBy(null)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          if (!shownBy) return;
          e.stopPropagation();
          setShownBy(null);
        } else if (onPick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onPick(hour);
        } else if (Object.hasOwn(moves, e.key)) {
          e.preventDefault();
          setCell(clampCell(moves[e.key]!));
          setShownBy("keyboard");
        }
      }}
    >
      {shownBy && (
        <div
          ref={refs.setReference}
          className="pointer-events-none absolute inset-x-0 ring-2 ring-inset ring-ring"
          style={{ top: hour * HOUR_PX, height: SNAP_HOURS * HOUR_PX }}
        >
          <div ref={mark} className="h-full scroll-mt-14" />
          <FloatingPortal>
            <div
              ref={refs.setFloating}
              style={floatingStyles}
              role="tooltip"
              className={cn(
                Z.tooltip,
                OS_SURFACE_CLASS,
                "pointer-events-none flex w-56 max-w-[90vw] flex-col gap-1 p-2.5 text-xs text-foreground",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
                <span>{range}</span>
                <span className="tabular-nums">{count}</span>
              </div>
              {groups.map(([label, list]) => (
                <p key={label} className="break-words">
                  <span className="mr-1.5 font-medium text-muted-foreground">{label}</span>
                  {list.slice(0, NAMES_SHOWN).join(", ")}
                  {list.length > NAMES_SHOWN && ` +${list.length - NAMES_SHOWN}`}
                </p>
              ))}
            </div>
          </FloatingPortal>
        </div>
      )}
    </div>
  );
}
