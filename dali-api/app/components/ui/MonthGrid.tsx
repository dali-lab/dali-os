import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "~/lib/cn";

export type CalendarDay = { y: number; m: number; d: number };

const pad = (n: number) => String(n).padStart(2, "0");

export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
export const firstWeekday = (y: number, m: number) => new Date(Date.UTC(y, m, 1)).getUTCDay();
export const dateKey = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

export function shiftDay(y: number, m: number, d: number, delta: number): CalendarDay {
  const t = new Date(Date.UTC(y, m, d + delta));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() };
}

export const GRID_KEY_DELTAS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
  PageUp: -28,
  PageDown: 28,
};

const SUNDAY_FIRST = ["S", "M", "T", "W", "T", "F", "S"];
const MONDAY_FIRST = ["M", "T", "W", "T", "F", "S", "S"];

export function MonthGrid({
  year,
  month,
  weekStart = 0,
  selected,
  today,
  tabStopKey,
  isDisabled,
  isShaded,
  weekLabel,
  onFocusKey,
  onPick,
  onNavigate,
}: {
  year: number;
  month: number;
  weekStart?: 0 | 1;
  selected: CalendarDay | null;
  today: CalendarDay;
  tabStopKey: string;
  isDisabled?: (key: string) => boolean;
  isShaded?: (key: string) => boolean;
  /** A label for the week starting on this date; its presence adds a week column. */
  weekLabel?: (key: string) => ReactNode;
  onFocusKey: (key: string) => void;
  onPick: (y: number, m: number, d: number) => void;
  onNavigate: (delta: number) => void;
}) {
  const leading = (firstWeekday(year, month) - weekStart + 7) % 7;
  const count = daysInMonth(year, month);
  const weekdays = weekStart === 1 ? MONDAY_FIRST : SUNDAY_FIRST;

  function onKeyDown(e: KeyboardEvent) {
    const delta = GRID_KEY_DELTAS[e.key];
    if (delta === undefined) return;
    e.preventDefault();
    onNavigate(delta);
  }

  const cell = (d: number) => {
    const k = dateKey(year, month, d);
    const isSelected = !!selected && selected.y === year && selected.m === month && selected.d === d;
    const isToday = today.y === year && today.m === month && today.d === d;
    const disabled = !!isDisabled?.(k);
    return (
      <button
        key={d}
        type="button"
        data-day={k}
        disabled={disabled}
        tabIndex={k === tabStopKey ? 0 : -1}
        onFocus={() => onFocusKey(k)}
        onClick={() => onPick(year, month, d)}
        aria-current={isToday ? "date" : undefined}
        className={cn(
          "aspect-square rounded-md text-sm transition-colors",
          isSelected
            ? "bg-os-accent text-os-on-accent"
            : isToday
              ? "font-semibold text-os-accent-ink ring-1 ring-inset ring-os-accent-ink/60 hover:bg-muted"
              : isShaded?.(k)
                ? "bg-os-accent-ink/10 text-foreground hover:bg-muted"
                : "text-foreground hover:bg-muted",
          disabled && "cursor-not-allowed opacity-30 hover:bg-transparent",
        )}
      >
        {d}
      </button>
    );
  };

  if (!weekLabel) {
    return (
      <div className="grid grid-cols-7 gap-0.5 text-center" onKeyDown={onKeyDown}>
        {weekdays.map((w, i) => (
          <span key={i} className="py-1 text-[11px] font-medium text-muted-foreground">
            {w}
          </span>
        ))}
        {Array.from({ length: leading }, (_, i) => (
          <span key={`b${i}`} />
        ))}
        {Array.from({ length: count }, (_, i) => cell(i + 1))}
      </div>
    );
  }

  const slots: (number | null)[] = [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: count }, (_, i) => i + 1),
  ];
  while (slots.length % 7 !== 0) slots.push(null);
  const rows = Array.from({ length: slots.length / 7 }, (_, r) => slots.slice(r * 7, r * 7 + 7));

  return (
    <div className="grid grid-cols-[1.75rem_repeat(7,minmax(0,1fr))] gap-0.5 text-center" onKeyDown={onKeyDown}>
      <span />
      {weekdays.map((w, i) => (
        <span key={i} className="py-1 text-[11px] font-medium text-muted-foreground">
          {w}
        </span>
      ))}
      {rows.map((row, r) => {
        const first = row.find((d) => d !== null) ?? null;
        const anchorKey =
          first === null ? "" : dateKey(year, month, first);
        return (
          <RowFragment key={r}>
            <span className="flex items-center justify-center text-[10px] tabular-nums text-muted-foreground">
              {anchorKey ? weekLabel(anchorKey) : null}
            </span>
            {row.map((d, i) => (d === null ? <span key={`e${r}-${i}`} /> : cell(d)))}
          </RowFragment>
        );
      })}
    </div>
  );
}

function RowFragment({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
