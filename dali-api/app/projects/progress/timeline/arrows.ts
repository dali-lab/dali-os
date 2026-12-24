import { arrowState, type ArrowState } from "~/projects/lib/blocked";
import { formatDay } from "../sprints";
import { placeBar, type TimelineColumn } from "./layout";

export type ArrowRow = {
  id: string;
  kind: string;
  title: string;
  startMs: number | null;
  endMs: number | null;
  dependsOn?: readonly string[];
  done?: number;
  total?: number;
};

export type ArrowLine = { h: number; row: ArrowRow | null };

export type Arrow = {
  key: string;
  blockerId: string;
  dependentId: string;
  state: ArrowState;
  d: string;
  mid: { x: number; y: number };
  start: { x: number; y: number };
};

const LEAD = 12;
const MIN_RUN = 20;

function iso(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString();
}

function route(from: { x: number; y: number }, to: { x: number; y: number }, dependent: { top: number; bottom: number }): string {
  const run = to.x - from.x;
  if (run >= MIN_RUN) {
    const turn = from.x + Math.min(LEAD, run / 2);
    return `M ${from.x} ${from.y} H ${turn} V ${to.y} H ${to.x}`;
  }
  const out = from.x + LEAD;
  const into = Math.max(2, to.x - LEAD);
  const edge = to.y >= from.y ? dependent.top : dependent.bottom;
  return `M ${from.x} ${from.y} H ${out} V ${edge} H ${into} V ${to.y} H ${to.x}`;
}

export function dependencyArrows(lines: readonly ArrowLine[], columns: readonly TimelineColumn[], gridPx: number): Arrow[] {
  if (gridPx <= 0 || columns.length === 0) return [];
  const boxes = new Map<string, { row: ArrowRow; top: number; h: number }>();
  let top = 0;
  for (const line of lines) {
    if (line.row) boxes.set(line.row.id, { row: line.row, top, h: line.h });
    top += line.h;
  }
  const out: Arrow[] = [];
  for (const dep of boxes.values()) {
    for (const blockerId of new Set(dep.row.dependsOn ?? [])) {
      const blocker = boxes.get(blockerId);
      if (!blocker || blocker.row.kind !== dep.row.kind) continue;
      const state = arrowState(
        { startsAt: iso(blocker.row.startMs), endsAt: iso(blocker.row.endMs) },
        { startsAt: iso(dep.row.startMs), endsAt: iso(dep.row.endMs) },
      );
      if (!state) continue;
      const bp = placeBar(columns, blocker.row.startMs!, blocker.row.endMs!);
      const dp = placeBar(columns, dep.row.startMs!, dep.row.endMs!);
      if (!bp || !dp) continue;
      const from = { x: (bp.left + bp.width) * gridPx, y: blocker.top + blocker.h / 2 };
      const to = { x: dp.left * gridPx, y: dep.top + dep.h / 2 };
      out.push({
        key: `${blockerId}>${dep.row.id}`,
        blockerId,
        dependentId: dep.row.id,
        state,
        d: route(from, to, { top: dep.top, bottom: dep.top + dep.h }),
        mid: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
        start: from,
      });
    }
  }
  return out;
}

function whenLabel(columns: readonly TimelineColumn[], ms: number): string {
  const col = columns.find((c) => ms >= c.startMs && ms <= c.endMs + 86_399_999);
  return col && col.week !== null ? `week ${col.week}` : formatDay(ms);
}

export function conflictCopy(
  dependent: ArrowRow,
  blocker: ArrowRow,
  columns: readonly TimelineColumn[],
): { title: string; body: string } {
  const left = Math.max(0, (blocker.total ?? 0) - (blocker.done ?? 0));
  const tasks = left > 0 ? ` and has ${left} ${left === 1 ? "task" : "tasks"} left` : "";
  return {
    title: `${dependent.title} starts before ${blocker.title} ends`,
    body: `${dependent.title} starts in ${whenLabel(columns, dependent.startMs!)}. ${blocker.title} ends in ${whenLabel(columns, blocker.endMs!)}${tasks}. Move ${dependent.title} or shorten ${blocker.title}.`,
  };
}
