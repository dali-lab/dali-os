import { hashSeed, mulberry32 } from "~/lib/seeded-random";

export const ART_CELL = 56;
export const PANEL_COLS = 6;
export const PANEL_ROWS = 3;
export const CORNER_SIZE = 2;

export const ART_COLORS = {
  teal: "#00ADAB",
  "teal-light": "#80D5CD",
  coral: "#FF8B81",
  "coral-light": "#FFA991",
  yellow: "#FFD461",
  "yellow-light": "#FFE7A5",
  white: "#FFFFFF",
} as const;

export type ArtColor = keyof typeof ART_COLORS;
export type ArtShape = "square" | "circle" | "quarter";
export type ArtRotation = 0 | 90 | 180 | 270;

export type ArtTile = {
  col: number;
  row: number;
  color: ArtColor;
  hex: string;
  shape: ArtShape;
  rotation: ArtRotation;
};

export type LinkArt = {
  panel: ArtTile[];
  corner: ArtTile[];
  icon: ArtTile[];
};

const COLOR_WEIGHTS: [ArtColor, number][] = [
  ["teal", 3],
  ["teal-light", 3],
  ["coral", 3],
  ["coral-light", 2],
  ["yellow", 3],
  ["yellow-light", 2],
  ["white", 1],
];
const SHAPE_WEIGHTS: [ArtShape, number][] = [
  ["square", 6],
  ["circle", 2],
  ["quarter", 2],
];
const ROW_COUNTS: [number, number, number][] = [
  [4, 3, 1],
  [5, 2, 1],
  [5, 3, 0],
  [4, 4, 0],
];

type Rand = () => number;

function weighted<T>(items: [T, number][], rand: Rand, exclude: ReadonlySet<T> = new Set()): T {
  const pool = items.filter(([item]) => !exclude.has(item));
  const total = pool.reduce((sum, [, w]) => sum + w, 0);
  let at = rand() * total;
  for (const [item, w] of pool) {
    at -= w;
    if (at < 0) return item;
  }
  return pool[pool.length - 1][0];
}

function sample(cols: number[], count: number, rand: Rand): number[] {
  const pool = [...cols];
  const out: number[] = [];
  while (out.length < count && pool.length > 0) {
    out.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
  }
  return out;
}

function makeTile(col: number, row: number, color: ArtColor, rand: Rand): ArtTile {
  const shape = weighted(SHAPE_WEIGHTS, rand);
  const rotation = shape === "quarter" ? ([0, 90, 180, 270] as const)[Math.floor(rand() * 4)] : 0;
  return { col, row, color, hex: ART_COLORS[color], shape, rotation };
}

function drawPanel(rand: Rand): ArtTile[] {
  const [bottom, middle, top] = ROW_COUNTS[Math.floor(rand() * ROW_COUNTS.length)];
  const bottomCols = Array.from({ length: bottom }, (_, i) => i);
  const middleCols = [0, 1, ...sample(bottomCols.slice(2), middle - 2, rand)].sort((a, b) => a - b);
  const topCols = sample(middleCols, top, rand);
  const rows: [number, number[]][] = [
    [PANEL_ROWS - 1, bottomCols],
    [PANEL_ROWS - 2, middleCols],
    [PANEL_ROWS - 3, topCols],
  ];
  const placed = new Map<string, ArtTile>();
  for (const [row, cols] of rows) {
    for (const col of [...cols].sort((a, b) => a - b)) {
      const taken = new Set<ArtColor>();
      const left = placed.get(`${col - 1},${row}`);
      const below = placed.get(`${col},${row + 1}`);
      if (left) taken.add(left.color);
      if (below) taken.add(below.color);
      placed.set(`${col},${row}`, makeTile(col, row, weighted(COLOR_WEIGHTS, rand, taken), rand));
    }
  }
  return [...placed.values()].sort((a, b) => a.row - b.row || a.col - b.col);
}

function drawCorner(rand: Rand): ArtTile[] {
  const origin = makeTile(0, 0, weighted(COLOR_WEIGHTS, rand), rand);
  const taken = new Set<ArtColor>([origin.color]);
  const right = makeTile(1, 0, weighted(COLOR_WEIGHTS, rand, taken), rand);
  const down = makeTile(0, 1, weighted(COLOR_WEIGHTS, rand, taken), rand);
  return [origin, right, down];
}

export function cropBottomLeft(tiles: ArtTile[], size = 2, rows = PANEL_ROWS): ArtTile[] {
  const firstRow = rows - size;
  return tiles
    .filter((t) => t.col < size && t.row >= firstRow)
    .map((t) => ({ ...t, row: t.row - firstRow }));
}

export function linkArt(linkId: string, salt?: string | null): LinkArt {
  const rand = mulberry32(hashSeed(salt ? `${linkId}:${salt}` : linkId));
  const panel = drawPanel(rand);
  return { panel, corner: drawCorner(rand), icon: cropBottomLeft(panel) };
}

export function hasAdjacentMatch(tiles: ArtTile[]): boolean {
  const at = new Map(tiles.map((t) => [`${t.col},${t.row}`, t.color]));
  return tiles.some(
    (t) => at.get(`${t.col + 1},${t.row}`) === t.color || at.get(`${t.col},${t.row + 1}`) === t.color,
  );
}

const TILE_PATHS: Record<ArtShape, (s: number) => string> = {
  square: (s) => `<rect width="${s}" height="${s}"/>`,
  circle: (s) => `<circle cx="${s / 2}" cy="${s / 2}" r="${s / 2}"/>`,
  quarter: (s) => `<path d="M0 0H${s}A${s} ${s} 0 0 1 0 ${s}Z"/>`,
};

export function tilesToSvg(tiles: ArtTile[], cell = ART_CELL): string {
  const width = Math.max(0, ...tiles.map((t) => t.col + 1)) * cell;
  const height = Math.max(0, ...tiles.map((t) => t.row + 1)) * cell;
  const body = tiles
    .map((t) => {
      const x = t.col * cell;
      const y = t.row * cell;
      const turn = t.rotation ? ` rotate(${t.rotation} ${cell / 2} ${cell / 2})` : "";
      return `<g fill="${t.hex}" transform="translate(${x} ${y})${turn}">${TILE_PATHS[t.shape](cell)}</g>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
}
