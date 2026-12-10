import { HOURS, HOUR_PX, SNAP_HOURS } from "~/calendar/lib/event-block";

export const GRID_MIN_HOUR = HOURS[0];
export const GRID_MAX_HOUR = HOURS[HOURS.length - 1] + 1;
export const GRID_MIN_DURATION = SNAP_HOURS;

export function snapHour(raw: number): number {
  return Math.round(raw / SNAP_HOURS) * SNAP_HOURS;
}

export function clampHour(h: number): number {
  return Math.max(GRID_MIN_HOUR, Math.min(GRID_MAX_HOUR, h));
}

export function hourFromOffsetY(offsetY: number): number {
  return clampHour(snapHour(GRID_MIN_HOUR + offsetY / HOUR_PX));
}

export function clampMoveStart(start: number, duration: number): number {
  return Math.min(Math.max(GRID_MIN_HOUR, start), GRID_MAX_HOUR - duration);
}

export function resizeStartEdge(pointerHour: number, fixedEnd: number): { start: number; end: number } {
  const start = Math.max(GRID_MIN_HOUR, Math.min(pointerHour, fixedEnd - GRID_MIN_DURATION));
  return { start, end: fixedEnd };
}

export function resizeEndEdge(pointerHour: number, fixedStart: number): { start: number; end: number } {
  const end = Math.min(GRID_MAX_HOUR, Math.max(pointerHour, fixedStart + GRID_MIN_DURATION));
  return { start: fixedStart, end };
}
