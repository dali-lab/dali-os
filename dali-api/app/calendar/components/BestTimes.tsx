import type { ReactNode } from "react";
import { Button } from "~/components/ui/Button";
import { StatusMark } from "~/components/ui/Pill";
import { Combobox, Tooltip, type SelectOption } from "~/components/ui/floating";
import { AvailabilityNamesList, type AvailabilityNames } from "~/calendar/components/AvailabilityNamesList";
import { DAY_LABELS } from "~/calendar/lib/event-block";
import type { RankedSlot } from "~/calendar/lib/optimal-times";
import { cn } from "~/lib/cn";
import { formatTimeOnly, formatTimeRange } from "~/lib/display";
import { getZonedYMD } from "~/lib/timezone";

const LENGTHS = [15, 30, 45, 60, 90];
// Same range as the MCP optimizer.
export const MIN_LENGTH = 5;
export const MAX_LENGTH = 480;

function customLength(query: string): SelectOption | null {
  const minutes = /^\d+$/.test(query) ? Number(query) : NaN;
  return minutes >= MIN_LENGTH && minutes <= MAX_LENGTH ? { value: String(minutes), label: `${minutes} min` } : null;
}

function weekday(ms: number, timezone: string): string {
  const { year, month, day } = getZonedYMD(new Date(ms), timezone);
  return DAY_LABELS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]!;
}

/** The week's best times for a meeting, in one row: its length, then up to three times and how many people can't make each. */
export function BestTimes({
  slots,
  knownCount,
  unknownCount,
  ready,
  minutes,
  onMinutesChange,
  timezone,
  pickedStartMs,
  onPick,
  onPoint,
  namesFor,
  onNextWeek,
}: {
  slots: RankedSlot[];
  /** People whose calendar we can read. */
  knownCount: number;
  unknownCount: number;
  /** False until the week's availability has loaded. */
  ready: boolean;
  minutes: number;
  onMinutesChange: (minutes: number) => void;
  timezone: string;
  pickedStartMs?: number;
  onPick?: (slot: RankedSlot) => void;
  /** The time being pointed at or focused, or null. */
  onPoint: (startMs: number | null) => void;
  namesFor: (startMs: number, endMs: number) => AvailabilityNames;
  onNextWeek?: () => void;
}) {
  const lengths = LENGTHS.includes(minutes) ? LENGTHS : [...LENGTHS, minutes].sort((a, b) => a - b);

  let body: ReactNode = null;
  if (ready && knownCount === 0) {
    body = (
      <span className="text-sm text-muted-foreground">Add someone with a linked calendar to see the best times.</span>
    );
  } else if (ready && slots.length === 0) {
    body = (
      <>
        <span className="text-sm text-muted-foreground">No open times this week.</span>
        {onNextWeek && (
          <Button variant="secondary" className="ml-auto" onClick={onNextWeek}>
            Next week
          </Button>
        )}
      </>
    );
  } else if (ready) {
    body = slots.map((slot) => {
      const picked = slot.startMs === pickedStartMs;
      const missing = knownCount - slot.freeCount;
      const everyone = missing === 0 && unknownCount === 0;
      const day = weekday(slot.startMs, timezone);
      return (
        <Tooltip
          key={slot.startMs}
          variant="rich"
          className="flex w-56 flex-col gap-1"
          content={
            <AvailabilityNamesList
              range={`${day} ${formatTimeRange(new Date(slot.startMs), new Date(slot.endMs), timezone)}`}
              names={namesFor(slot.startMs, slot.endMs)}
            />
          }
        >
          <Button
            variant="ghost"
            aria-pressed={picked}
            onClick={() => onPick?.(slot)}
            onMouseEnter={() => onPoint(slot.startMs)}
            onMouseLeave={() => onPoint(null)}
            onFocus={() => onPoint(slot.startMs)}
            onBlur={() => onPoint(null)}
            className={cn(
              "gap-2 border px-2.5 shadow-none",
              picked ? "border-os-accent-ink bg-os-accent-ink/10" : "border-border",
            )}
          >
            {day} {formatTimeOnly(new Date(slot.startMs), timezone)}
            <span className="inline-flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
              <StatusMark meaning={everyone ? "done" : "unset"} />
              {everyone ? "All free" : missing === 0 ? `${slot.freeCount} free` : `${missing} can't`}
            </span>
          </Button>
        </Tooltip>
      );
    });
  }

  return (
    <div role="group" aria-label="Best times" className="mb-4 flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        Best times for
        <Combobox
          value={String(minutes)}
          onChange={(v) => onMinutesChange(Number(v))}
          options={lengths.map((m) => ({ value: String(m), label: `${m} min` }))}
          allowCustom={customLength}
          ariaLabel="Meeting length"
          placeholder="e.g. 45"
          emptyLabel={`Type ${MIN_LENGTH}–${MAX_LENGTH} min`}
          className="w-24"
        />
      </label>
      {body}
    </div>
  );
}
