import { PARAMS, formatSprintParam } from "../state";

export const TIMELINE_PARAMS = { zoom: "zoom", term: "term" } as const;

export type TimelineZoom = "term" | "all";

export function parseZoom(value: string | null | undefined): TimelineZoom {
  return value === "all" ? "all" : "term";
}

export function applyZoomToParams(params: URLSearchParams, zoom: TimelineZoom): void {
  if (zoom === "all") params.set(TIMELINE_PARAMS.zoom, "all");
  else params.delete(TIMELINE_PARAMS.zoom);
}

export function applyTermToParams(params: URLSearchParams, code: string | null): void {
  if (code) params.set(TIMELINE_PARAMS.term, code);
  else params.delete(TIMELINE_PARAMS.term);
}

export function applyWeekToBoardParams(
  params: URLSearchParams,
  sprintStartsOn: number | null,
  currentSprintStart: number | null,
): void {
  params.delete(PARAMS.view);
  if (sprintStartsOn === null || sprintStartsOn === currentSprintStart) params.delete(PARAMS.sprint);
  else params.set(PARAMS.sprint, formatSprintParam(sprintStartsOn));
}

export function stepTerm(codes: readonly string[], current: string | null, delta: -1 | 1): string | null {
  const i = current ? codes.indexOf(current) : -1;
  const next = codes[i + delta];
  return i >= 0 && next ? next : null;
}
