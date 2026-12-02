import { AUTH_TILES, type AuthTileMotif } from "~/components/auth/auth-tiles";
import { hashSeed, mulberry32 } from "~/lib/seeded-random";

type StripTile = { bg: string; fg: string; motif: AuthTileMotif };

const uniquePairs = (tiles: StripTile[]) => [
  ...new Map(tiles.map((t) => [`${t.bg}|${t.fg}|${t.motif}`, t])).values(),
];
const toTile = ({ bg, fg, motif }: StripTile): StripTile => ({ bg, fg, motif });
const SOLID_TILES = uniquePairs(AUTH_TILES.filter((t) => t.bg !== "transparent").map(toTile));
const LOOSE_TILES = uniquePairs(AUTH_TILES.filter((t) => t.bg === "transparent").map(toTile));

export const FOOTER_BLOCK_VARIANTS = 16;
export const FOOTER_BLOCK_SIZE = 39;

const CELL = 18;
const GAP = 3;
const DOT_RADIUS = 4;
const RING_OUTER = 10;
const RING_STROKE = 2.5;
const TILE_RADIUS = 4;

export type FooterBlockCell =
  | { kind: "tile"; bg: string; fg: string; motif: "dot" | "ring" | "solid" }
  | { kind: "loose"; fg: string };

export type FooterBlockPattern = [FooterBlockCell, FooterBlockCell, FooterBlockCell, FooterBlockCell];

const TILE_OPTIONS = SOLID_TILES.filter(
  (t): t is StripTile & { motif: "dot" | "ring" | "solid" } =>
    t.motif === "dot" || t.motif === "ring" || t.motif === "solid",
);

const NEIGHBOURS: readonly (readonly number[])[] = [
  [1, 2],
  [0, 3],
  [0, 3],
  [1, 2],
];

const cellColor = (cell: FooterBlockCell) => (cell.kind === "tile" ? cell.bg : cell.fg);

const pick = <T>(items: readonly T[], rand: () => number): T => items[Math.floor(rand() * items.length)];

function draw(rand: () => number): FooterBlockPattern | null {
  const cells: (FooterBlockCell | null)[] = [null, null, null, null];
  const looseCount = rand() < 0.4 ? 2 : 1;
  const order = [0, 1, 2, 3].sort(() => rand() - 0.5);
  const looseSlots = new Set(order.slice(0, looseCount));
  const usedLoose = new Set<string>();

  for (let i = 0; i < 4; i++) {
    const taken = NEIGHBOURS[i].map((n) => cells[n]).filter((c): c is FooterBlockCell => c !== null);
    const blocked = new Set(taken.map(cellColor));
    if (looseSlots.has(i)) {
      const options = LOOSE_TILES.filter((t) => !blocked.has(t.fg) && !usedLoose.has(t.fg));
      if (options.length === 0) return null;
      const chosen = pick(options, rand);
      usedLoose.add(chosen.fg);
      cells[i] = { kind: "loose", fg: chosen.fg };
    } else {
      const options = TILE_OPTIONS.filter((t) => !blocked.has(t.bg));
      if (options.length === 0) return null;
      const chosen = pick(options, rand);
      cells[i] = { kind: "tile", bg: chosen.bg, fg: chosen.fg, motif: chosen.motif };
    }
  }
  return cells as FooterBlockPattern;
}

export function footerBlockPattern(index: number): FooterBlockPattern {
  const rand = mulberry32(hashSeed(`dali-footer-blocks:${index}`));
  for (;;) {
    const pattern = draw(rand);
    if (pattern) return pattern;
  }
}

export function footerBlockIndex(seed: string): number {
  return hashSeed(seed) % FOOTER_BLOCK_VARIANTS;
}

function cellSvg(cell: FooterBlockCell, i: number): string {
  const x = (i % 2) * (CELL + GAP);
  const y = Math.floor(i / 2) * (CELL + GAP);
  const cx = x + CELL / 2;
  const cy = y + CELL / 2;
  if (cell.kind === "loose") return `<circle cx="${cx}" cy="${cy}" r="${DOT_RADIUS}" fill="${cell.fg}"/>`;
  const tile = `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="${TILE_RADIUS}" fill="${cell.bg}"/>`;
  if (cell.motif === "dot") return `${tile}<circle cx="${cx}" cy="${cy}" r="${DOT_RADIUS}" fill="${cell.fg}"/>`;
  if (cell.motif === "ring") {
    return `${tile}<circle cx="${cx}" cy="${cy}" r="${(RING_OUTER - RING_STROKE) / 2}" fill="none" stroke="${cell.fg}" stroke-width="${RING_STROKE}"/>`;
  }
  return tile;
}

export function footerBlockSvg(pattern: FooterBlockPattern): string {
  const size = FOOTER_BLOCK_SIZE;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${pattern.map(cellSvg).join("")}</svg>`;
}
