import { describe, expect, it } from "vitest";
import {
  FOOTER_BLOCK_VARIANTS,
  footerBlockIndex,
  footerBlockPattern,
  footerBlockSvg,
  type FooterBlockCell,
} from "~/email/lib/footer-blocks";

const variants = Array.from({ length: FOOTER_BLOCK_VARIANTS }, (_, i) => footerBlockPattern(i));
const color = (c: FooterBlockCell) => (c.kind === "tile" ? c.bg : c.fg);
const ADJACENT = [
  [0, 1],
  [2, 3],
  [0, 2],
  [1, 3],
];

describe("footerBlockPattern", () => {
  it("fills all four quadrants for every variant", () => {
    for (const p of variants) {
      expect(p).toHaveLength(4);
      for (const cell of p) expect(["tile", "loose"]).toContain(cell.kind);
    }
  });

  it("has at least one loose dot and at most two", () => {
    for (const p of variants) {
      const loose = p.filter((c) => c.kind === "loose").length;
      expect(loose).toBeGreaterThanOrEqual(1);
      expect(loose).toBeLessThanOrEqual(2);
    }
  });

  it("never puts the same colour on cells that share an edge", () => {
    for (const p of variants) {
      for (const [a, b] of ADJACENT) expect(color(p[a])).not.toBe(color(p[b]));
    }
  });

  it("never repeats a loose dot colour", () => {
    for (const p of variants) {
      const colours = p.filter((c) => c.kind === "loose").map(color);
      expect(new Set(colours).size).toBe(colours.length);
    }
  });

  it("uses only dot, ring and solid motifs on tiles", () => {
    for (const p of variants) {
      for (const c of p) if (c.kind === "tile") expect(["dot", "ring", "solid"]).toContain(c.motif);
    }
  });

  it("is deterministic per index", () => {
    expect(footerBlockPattern(5)).toEqual(footerBlockPattern(5));
  });

  it("gives the sixteen variants distinct patterns", () => {
    expect(new Set(variants.map((p) => JSON.stringify(p))).size).toBe(FOOTER_BLOCK_VARIANTS);
  });
});

describe("footerBlockIndex", () => {
  it("stays inside the variant range and is stable", () => {
    for (const seed of ["dali", "task.assigned", "digest.daily", "", "alumni.invite"]) {
      const i = footerBlockIndex(seed);
      expect(Number.isInteger(i)).toBe(true);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(FOOTER_BLOCK_VARIANTS);
      expect(footerBlockIndex(seed)).toBe(i);
    }
  });

  it("spreads different seeds across more than one variant", () => {
    const seen = new Set(Array.from({ length: 60 }, (_, i) => footerBlockIndex(`event.${i}`)));
    expect(seen.size).toBeGreaterThan(8);
  });
});

describe("footerBlockSvg", () => {
  it("draws a 39 by 39 box with 18px cells and a 3px gap", () => {
    const svg = footerBlockSvg(variants[0]);
    expect(svg).toContain('width="39" height="39"');
    for (const x of [0, 21]) expect(svg + "").toMatch(new RegExp(`cx="${x + 9}"`));
  });

  it("draws loose dots as bare 8px circles and rings with a 2.5px stroke", () => {
    const loose = footerBlockSvg([
      { kind: "loose", fg: "#E45768" },
      { kind: "tile", bg: "#0C4876", fg: "#FFFFFF", motif: "ring" },
      { kind: "tile", bg: "#24B1B1", fg: "#24B1B1", motif: "solid" },
      { kind: "tile", bg: "#FFF3B5", fg: "#E45768", motif: "dot" },
    ]);
    expect(loose).toContain('<circle cx="9" cy="9" r="4" fill="#E45768"/>');
    expect(loose).toContain('stroke-width="2.5"');
    expect(loose.match(/<rect/g)).toHaveLength(3);
  });
});
