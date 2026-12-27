import { WALL_TILES } from "~/alumni/lib/alumni-onboarding";

export type PixelMode = "enter" | "leave";
export type Point = { x: number; y: number };
export type PixelCell = { x: number; y: number; w: number; h: number; color: string; alpha: number; scaleX: number };

export const PIXEL_TOTAL_MS = 600;
export const PIXEL_NAVIGATE_AT: Record<PixelMode, number> = { enter: 250, leave: 200 };
export const PIXEL_HOLD_AT: Record<PixelMode, number> = { enter: 400, leave: 200 };
export const FADE_MS = 200;

export const SMALL_PIXEL = 56;
export const BIG_PIXEL = 112;

export const WALL_PALETTE = [...new Set(WALL_TILES.map((t) => t.bg).filter((c) => c !== "transparent"))];
export const LAB_PALETTE = ["#d9b98a", "#3a8a8a", "#2a2038"];

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const ramp = (t: number, from: number, to: number) => clamp01((t - from) / (to - from));
const pick = (palette: readonly string[], col: number, row: number) => palette[(col * 7 + row * 13) % palette.length];

type Grid = { cols: number; rows: number; size: number };
const grid = (w: number, h: number, size: number): Grid => ({ cols: Math.ceil(w / size), rows: Math.ceil(h / size), size });

function cellsOf(g: Grid, w: number, h: number, each: (col: number, row: number, cx: number, cy: number) => Omit<PixelCell, "x" | "y" | "w" | "h"> | null): PixelCell[] {
  const out: PixelCell[] = [];
  for (let row = 0; row < g.rows; row++) {
    for (let col = 0; col < g.cols; col++) {
      const x = col * g.size;
      const y = row * g.size;
      const base = each(col, row, x + g.size / 2, y + g.size / 2);
      if (base) out.push({ x, y, w: Math.min(g.size, w - x + g.size), h: Math.min(g.size, h - y + g.size), ...base });
    }
  }
  return out;
}

export function pixelFrame(mode: PixelMode, t: number, width: number, height: number, origin: Point): PixelCell[] {
  const small = grid(width, height, SMALL_PIXEL);
  const big = grid(width, height, BIG_PIXEL);
  const center = { x: width / 2, y: height / 2 };
  const far = (p: Point) => Math.max(Math.hypot(p.x, p.y), Math.hypot(width - p.x, p.y), Math.hypot(p.x, height - p.y), Math.hypot(width - p.x, height - p.y));
  const maxFromOrigin = far(origin);
  const maxFromCenter = Math.hypot(center.x, center.y);
  const fromOrigin = (cx: number, cy: number) => Math.hypot(cx - origin.x, cy - origin.y) / maxFromOrigin;
  const fromCenter = (cx: number, cy: number) => Math.hypot(cx - center.x, cy - center.y) / maxFromCenter;

  if (mode === "enter") {
    if (t < 400) {
      const wall = cellsOf(small, width, height, (col, row, cx, cy) => {
        const p = ramp(t, fromOrigin(cx, cy) * 140, fromOrigin(cx, cy) * 140 + 110);
        return p > 0 ? { color: pick(WALL_PALETTE, col, row), alpha: 1, scaleX: p } : null;
      });
      const merge = ramp(t, 250, 400);
      if (merge === 0) return wall;
      const lab = cellsOf(big, width, height, (col, row) => ({ color: pick(LAB_PALETTE, col, row), alpha: merge, scaleX: 1 }));
      return [...wall, ...lab];
    }
    return cellsOf(big, width, height, (col, row, cx, cy) => {
      const gone = ramp(t, 400 + fromCenter(cx, cy) * 140, 400 + fromCenter(cx, cy) * 140 + 60);
      return gone < 1 ? { color: pick(LAB_PALETTE, col, row), alpha: 1, scaleX: 1 - gone } : null;
    });
  }

  if (t < 200) {
    return cellsOf(big, width, height, (col, row, cx, cy) => {
      const start = (1 - fromOrigin(cx, cy)) * 120;
      const p = ramp(t, start, start + 80);
      return p > 0 ? { color: pick(LAB_PALETTE, col, row), alpha: 1, scaleX: p } : null;
    });
  }
  return cellsOf(small, width, height, (col, row, cx, cy) => {
    const d = fromCenter(cx, cy);
    const vanish = d <= 0.7 ? 200 + (d / 0.7) * 200 : 400 + ((d - 0.7) / 0.3) * 180;
    const gone = ramp(t, vanish, vanish + 40);
    return gone < 1 ? { color: pick(WALL_PALETTE, col, row), alpha: 1, scaleX: 1 - gone } : null;
  });
}
