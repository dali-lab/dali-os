import type { Level } from "~/lib/level";

export const LEVEL_RANK: Record<Level, number> = { P1: 1, P2: 2, P3: 3 };

export type LevelChangeBlock = "ceiling" | "mentees";

export function isLevelAdvance(from: Level | null, to: Level): boolean {
  return from !== null && LEVEL_RANK[to] > LEVEL_RANK[from];
}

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

export function promotionConfirm(a: {
  name: string;
  domainName: string;
  from: Level | null;
  to: Level;
}): { title: string; description: string; confirmLabel: string } | null {
  if (!isLevelAdvance(a.from, a.to)) return null;
  return {
    title: `Promote ${a.name} to ${a.to} in ${a.domainName}?`,
    description: `This changes their level from ${a.from} to ${a.to} now, not at finalize. Admins get a notice.`,
    confirmLabel: "Promote",
  };
}
