import { isUnfilled } from "./grid-cell";
import { weekNumberInTerm } from "./week";
import type { Vibe } from "./vibe";

type Pair = { menteeUserId: string; projectId: string; domainId: string };
type Note = { menteeId: string; projectId: string; domainId: string; weekOf: Date; vibe: Vibe | null };

export function countOverdueNotes({
  pairs,
  notes,
  termStart,
  weeksCount,
  currentWeek,
}: {
  pairs: Pair[];
  notes: Note[];
  termStart: Date;
  weeksCount: number;
  currentWeek: number;
}): number {
  const vibeByKey = new Map<string, Vibe | null>();
  for (const n of notes) {
    vibeByKey.set(`${n.menteeId}|${n.projectId}|${n.domainId}|${weekNumberInTerm(n.weekOf, termStart)}`, n.vibe);
  }
  const lastOverdueWeek = Math.min(weeksCount, currentWeek - 1);
  let count = 0;
  for (const p of pairs) {
    for (let week = 1; week <= lastOverdueWeek; week++) {
      const key = `${p.menteeUserId}|${p.projectId}|${p.domainId}|${week}`;
      const cell = vibeByKey.has(key)
        ? { state: "submitted" as const, vibe: vibeByKey.get(key) ?? null, due: true }
        : { state: "missing" as const, vibe: null, due: true };
      if (isUnfilled(cell)) count++;
    }
  }
  return count;
}
