import { WORLD, isBlocked } from "./lab-data";

export const CELL = 20;

type Point = { x: number; y: number };
type Blocked = (x: number, y: number) => boolean;

const COLS = Math.ceil(WORLD.width / CELL);
const ROWS = Math.ceil(WORLD.height / CELL);

const cellOf = (p: Point) => ({
  c: Math.min(COLS - 1, Math.max(0, Math.floor(p.x / CELL))),
  r: Math.min(ROWS - 1, Math.max(0, Math.floor(p.y / CELL))),
});
const center = (c: number, r: number): Point => ({ x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 });

export function clearLine(a: Point, b: Point, blocked: Blocked = isBlocked): boolean {
  const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 6);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (blocked(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false;
  }
  return true;
}

// Waypoints from `from` to `to` around furniture, or null when `to` can't be reached.
export function findPath(from: Point, to: Point, blocked: Blocked = isBlocked): Point[] | null {
  if (blocked(to.x, to.y)) return null;
  if (!blocked(from.x, from.y) && clearLine(from, to, blocked)) return [to];
  const start = cellOf(from);
  const goal = cellOf(to);
  const key = (c: number, r: number) => r * COLS + c;
  const open = new Map<number, boolean>();
  const walkable = (c: number, r: number) => {
    const k = key(c, r);
    let v = open.get(k);
    if (v === undefined) {
      const p = center(c, r);
      v = !blocked(p.x, p.y);
      open.set(k, v);
    }
    return v;
  };
  const g = new Map<number, number>([[key(start.c, start.r), 0]]);
  const came = new Map<number, number>();
  const heap: [number, number][] = [[0, key(start.c, start.r)]];
  const push = (f: number, k: number) => {
    heap.push([f, k]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const h = (c: number, r: number) => Math.hypot(c - goal.c, r - goal.r);
  const goalKey = key(goal.c, goal.r);
  let found = false;
  while (heap.length) {
    const [, k] = pop();
    if (k === goalKey) {
      found = true;
      break;
    }
    const c = k % COLS;
    const r = (k - c) / COLS;
    const base = g.get(k)!;
    for (let dc = -1; dc <= 1; dc++) {
      for (let dr = -1; dr <= 1; dr++) {
        if (!dc && !dr) continue;
        const nc = c + dc;
        const nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
        const nk = key(nc, nr);
        if (nk !== goalKey && !walkable(nc, nr)) continue;
        if (dc && dr && (!walkable(c + dc, r) || !walkable(c, r + dr))) continue;
        const cost = base + (dc && dr ? Math.SQRT2 : 1);
        if (cost < (g.get(nk) ?? Infinity)) {
          g.set(nk, cost);
          came.set(nk, k);
          push(cost + h(nc, nr), nk);
        }
      }
    }
  }
  if (!found) return null;
  const cells: Point[] = [];
  for (let k: number | undefined = came.get(goalKey); k !== undefined && k !== key(start.c, start.r); k = came.get(k)) {
    const c = k % COLS;
    cells.unshift(center(c, (k - c) / COLS));
  }
  cells.push(to);
  const out: Point[] = [];
  let at = from;
  let i = 0;
  while (i < cells.length) {
    let j = cells.length - 1;
    while (j > i && !(clearLine(at, cells[j], blocked) && !blocked(at.x, at.y))) j--;
    out.push(cells[j]);
    at = cells[j];
    i = j + 1;
  }
  return out;
}
