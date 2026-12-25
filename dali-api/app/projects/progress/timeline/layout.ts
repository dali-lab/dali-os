import { DAY_MS, utcDayMs } from "~/lib/lab-weeks.shared";

export type TimelineColumn = {
  key: string;
  startMs: number;
  endMs: number;
  weight: number;
  label: string;
  compactLabel: string;
  caption: string | null;
  termCode: string | null;
  week: number | null;
  current: boolean;
  muted: boolean;
};

export type BarPlacement = {
  left: number;
  width: number;
  clippedStart: boolean;
  clippedEnd: boolean;
};

export const COMPACT_BELOW_PX = 720;
export const LABEL_COLUMN_PX = 240;
export const LABEL_COLUMN_COMPACT_PX = 140;
export const MIN_BAR_LABEL_PX = 96;
export const MIN_COLUMN_PX = 30;
export const WEEK_COLUMN_PX = 160;

/** Week columns get room for their milestone titles; term columns and compact layouts squeeze to fit. */
export function gridMinWidth(columns: readonly TimelineColumn[], compact = true, weekPx: number | null = null): number {
  if (!isWeekGrid(columns)) return columns.length * MIN_COLUMN_PX;
  return columns.length * (weekPx ?? (compact ? MIN_COLUMN_PX : WEEK_COLUMN_PX));
}

export function isWeekGrid(columns: readonly TimelineColumn[]): boolean {
  return columns.length > 0 && columns.every((c) => c.week !== null);
}

export const WEEK_ZOOM_PX = [MIN_COLUMN_PX, 80, 120, WEEK_COLUMN_PX, 240, 320, 400] as const;

export function isWeekZoom(value: unknown): value is number {
  return (WEEK_ZOOM_PX as readonly unknown[]).includes(value);
}

/** The next week width from the one on screen, or null when zooming that way would change nothing. */
export function stepWeekZoom(shownPx: number, delta: -1 | 1, fits: boolean): number | null {
  if (delta === 1) return WEEK_ZOOM_PX.find((px) => px > shownPx + 1) ?? null;
  return fits ? null : (WEEK_ZOOM_PX.filter((px) => px < shownPx - 1).at(-1) ?? null);
}

/** The scroll offset that puts the current column (or today) in the middle of the view. */
export function centerScrollLeft(
  columns: readonly TimelineColumn[],
  gridPx: number,
  viewPx: number,
  todayFrac: number | null,
): number | null {
  const total = totalWeight(columns);
  if (total === 0 || gridPx <= viewPx) return null;
  const idx = columns.findIndex((c) => c.current);
  let frac = todayFrac;
  if (idx >= 0) {
    const start = columns.slice(0, idx).reduce((sum, c) => sum + c.weight, 0);
    frac = (start + columns[idx]!.weight / 2) / total;
  }
  if (frac === null) return null;
  const left = Math.min(Math.max(frac * gridPx - viewPx / 2, 0), gridPx - viewPx);
  const colPx = gridPx / total;
  return left === gridPx - viewPx ? left : Math.round(left / colPx) * colPx;
}

export function isCompact(containerWidth: number, panelOpen: boolean): boolean {
  return panelOpen || (containerWidth > 0 && containerWidth < COMPACT_BELOW_PX);
}

export function totalWeight(columns: readonly TimelineColumn[]): number {
  return columns.reduce((sum, c) => sum + c.weight, 0);
}

export function columnStarts(columns: readonly TimelineColumn[]): number[] {
  const out: number[] = [];
  let acc = 0;
  for (const c of columns) {
    out.push(acc);
    acc += c.weight;
  }
  return out;
}

function columnDays(c: TimelineColumn): number {
  return (c.endMs - c.startMs) / DAY_MS + 1;
}

export function placeBar(
  columns: readonly TimelineColumn[],
  rawStartMs: number,
  rawEndMs: number,
): BarPlacement | null {
  if (columns.length === 0) return null;
  const startMs = utcDayMs(rawStartMs);
  const endMs = utcDayMs(Math.max(rawStartMs, rawEndMs));
  const starts = columnStarts(columns);
  const total = totalWeight(columns);

  const startIdx = columns.findIndex((c) => startMs <= c.endMs);
  let endIdx = -1;
  for (let i = columns.length - 1; i >= 0; i--) {
    if (endMs >= columns[i]!.startMs) {
      endIdx = i;
      break;
    }
  }
  if (startIdx === -1 || endIdx === -1 || startIdx > endIdx) return null;

  const first = columns[startIdx]!;
  const last = columns[endIdx]!;
  const startsInside = startMs >= first.startMs;
  const endsInside = endMs <= last.endMs;
  const startPos = startsInside
    ? starts[startIdx]! + first.weight * ((startMs - first.startMs) / DAY_MS / columnDays(first))
    : starts[startIdx]!;
  const endPos = endsInside
    ? starts[endIdx]! + last.weight * ((endMs - last.startMs + DAY_MS) / DAY_MS / columnDays(last))
    : starts[endIdx]! + last.weight;
  if (endPos <= startPos) return null;

  return {
    left: startPos / total,
    width: (endPos - startPos) / total,
    clippedStart: startMs < columns[0]!.startMs,
    clippedEnd: endMs > columns[columns.length - 1]!.endMs,
  };
}

export function placeDay(columns: readonly TimelineColumn[], rawMs: number): number | null {
  const day = utcDayMs(rawMs);
  const idx = columns.findIndex((c) => day >= c.startMs && day <= c.endMs);
  if (idx === -1) return null;
  const c = columns[idx]!;
  const starts = columnStarts(columns);
  return (starts[idx]! + c.weight * ((day - c.startMs + DAY_MS / 2) / DAY_MS / columnDays(c))) / totalWeight(columns);
}

export function columnIndexAt(columns: readonly TimelineColumn[], fraction: number): number {
  if (columns.length === 0) return -1;
  const total = totalWeight(columns);
  const pos = Math.min(Math.max(fraction, 0), 1) * total;
  const starts = columnStarts(columns);
  for (let i = columns.length - 1; i >= 0; i--) if (pos >= starts[i]!) return i;
  return 0;
}

export type Span = { startMs: number; endMs: number };

export function dragEdge(
  columns: readonly TimelineColumn[],
  edge: "start" | "end",
  fraction: number,
  span: Span,
): Span | null {
  const idx = columnIndexAt(columns, fraction);
  if (idx < 0) return null;
  const col = columns[idx]!;
  const next = edge === "start" ? { startMs: col.startMs, endMs: span.endMs } : { startMs: span.startMs, endMs: col.endMs };
  return next.endMs < next.startMs ? null : next;
}

export function columnOfMilestone(
  columns: readonly TimelineColumn[],
  termCode: string | null,
  week: number,
): number {
  return columns.findIndex((c) => c.week === week && (termCode === null || c.termCode === termCode));
}

export function currentColumnIndex(columns: readonly TimelineColumn[]): number {
  return columns.findIndex((c) => c.current);
}
