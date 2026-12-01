import { describe, it, expect } from "vitest";
import {
  ART_COLORS,
  PANEL_COLS,
  PANEL_ROWS,
  cropBottomLeft,
  hasAdjacentMatch,
  linkArt,
  tilesToSvg,
} from "~/booking/lib/link-art";

const seeds = Array.from({ length: 400 }, (_, i) => `link-${i}`);

describe("linkArt", () => {
  it("draws the same art for the same id and different art for another", () => {
    expect(linkArt("abc")).toEqual(linkArt("abc"));
    expect(linkArt("abc")).not.toEqual(linkArt("abd"));
  });

  it("changes with a salt", () => {
    expect(linkArt("abc", "x")).not.toEqual(linkArt("abc"));
    expect(linkArt("abc", "x")).toEqual(linkArt("abc", "x"));
  });

  it("only uses the brand accents and never navy", () => {
    const allowed = new Set<string>(Object.values(ART_COLORS));
    for (const seed of seeds) {
      const art = linkArt(seed);
      for (const t of [...art.panel, ...art.corner]) expect(allowed.has(t.hex)).toBe(true);
    }
    expect(Object.keys(ART_COLORS).some((k) => k.includes("navy"))).toBe(false);
  });

  it("never puts the same color side by side or above and below", () => {
    for (const seed of seeds) {
      const art = linkArt(seed);
      expect(hasAdjacentMatch(art.panel)).toBe(false);
      expect(hasAdjacentMatch(art.corner)).toBe(false);
    }
  });

  it("anchors the cluster to the bottom with 4 or 5 on the bottom row, about 8 tiles, and stacks every tile", () => {
    for (const seed of seeds) {
      const { panel } = linkArt(seed);
      const key = new Set(panel.map((t) => `${t.col},${t.row}`));
      const bottom = panel.filter((t) => t.row === PANEL_ROWS - 1);
      expect([4, 5]).toContain(bottom.length);
      expect(panel).toHaveLength(8);
      for (const t of panel) {
        expect(t.col).toBeLessThan(PANEL_COLS);
        if (t.row < PANEL_ROWS - 1) expect(key.has(`${t.col},${t.row + 1}`)).toBe(true);
      }
    }
  });

  it("draws a 3 tile L for the corner", () => {
    const { corner } = linkArt("abc");
    expect(corner.map((t) => [t.col, t.row])).toEqual([
      [0, 0],
      [1, 0],
      [0, 1],
    ]);
  });

  it("makes the icon the bottom-left 2x2 of the panel", () => {
    for (const seed of seeds) {
      const art = linkArt(seed);
      expect(art.icon).toEqual(cropBottomLeft(art.panel));
      expect(art.icon).toHaveLength(4);
      for (const t of art.icon) {
        expect(t.col).toBeLessThan(2);
        expect(t.row).toBeLessThan(2);
      }
    }
  });

  it("weights squares over circles and quarter rounds", () => {
    const counts = { square: 0, circle: 0, quarter: 0 };
    for (const seed of seeds) for (const t of linkArt(seed).panel) counts[t.shape] += 1;
    expect(counts.square).toBeGreaterThan(counts.circle);
    expect(counts.square).toBeGreaterThan(counts.quarter);
  });

  it("renders an svg sized to the grid", () => {
    const svg = tilesToSvg(linkArt("abc").icon, 56);
    expect(svg).toContain('width="112"');
    expect(svg).toContain('height="112"');
  });
});
