import type { Level } from "~/lib/level";

export const LEVEL_RANK: Record<Level, number> = { P1: 1, P2: 2, P3: 3 };

export type LevelChangeBlock = "ceiling" | "mentees";

export function isDemotion(from: Level, to: Level): boolean {
  return LEVEL_RANK[to] < LEVEL_RANK[from];
}

export function levelChangeBlock({
  from,
  to,
  ceiling,
  activeMenteeCount,
}: {
  from: Level;
  to: Level;
  ceiling: Level | null | undefined;
  activeMenteeCount: number;
}): LevelChangeBlock | null {
  if (from === to) return null;
  if (!ceiling || LEVEL_RANK[to] > LEVEL_RANK[ceiling]) return "ceiling";
  if (isDemotion(from, to) && activeMenteeCount > 0) return "mentees";
  return null;
}
