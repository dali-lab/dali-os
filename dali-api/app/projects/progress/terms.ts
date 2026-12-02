import type { ProgressTerm } from "./types";

const WINDOWS = {
  Standard: { before: 5, after: 2 },
  CoreBoard: { before: 2, after: 1 },
  EducationBoard: { before: 2, after: 1 },
  AlumniOutreach: { before: 2, after: 1 },
} as const;

export function selectBoardTerms<T extends Pick<ProgressTerm, "startMs" | "endMs" | "runs">>(
  terms: readonly T[],
  todayMs: number,
  kind: keyof typeof WINDOWS,
): T[] {
  const running = terms.filter((t) => t.runs).sort((a, b) => a.startMs - b.startMs);
  if (running.length === 0) return [];
  const upcoming = running.findIndex((t) => t.endMs >= todayMs);
  const anchor = upcoming === -1 ? running.length - 1 : upcoming;
  const { before, after } = WINDOWS[kind];
  return running.slice(Math.max(0, anchor - before), anchor + after + 1);
}
