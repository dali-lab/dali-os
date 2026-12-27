import { describe, expect, it } from "vitest";
import { BUBBLE_COLORS, drawPixelBubble } from "../bubble";

function paint(box: { x: number; y: number; w: number; h: number }, p: number, tailX?: number) {
  const pixels = new Map<string, string>();
  const ctx = {
    fillStyle: "" as string,
    fillRect(x: number, y: number, w: number, h: number) {
      for (let i = x; i < x + w; i += p) for (let j = y; j < y + h; j += p) pixels.set(`${i / p},${j / p}`, this.fillStyle);
    },
  };
  drawPixelBubble(ctx as never, box, p, tailX);
  return (cx: number, cy: number) => pixels.get(`${cx},${cy}`);
}

describe("drawPixelBubble", () => {
  const at = paint({ x: 0, y: 0, w: 20, h: 10 }, 1, 6);

  it("outlines the bubble with stepped corners left open", () => {
    expect(at(0, 0)).toBeUndefined();
    expect(at(1, 0)).toBeUndefined();
    expect(at(2, 0)).toBe(BUBBLE_COLORS.outline);
    expect(at(1, 1)).toBe(BUBBLE_COLORS.outline);
    expect(at(0, 2)).toBe(BUBBLE_COLORS.outline);
    expect(at(19, 5)).toBe(BUBBLE_COLORS.outline);
    expect(at(10, 5)).toBe(BUBBLE_COLORS.fill);
  });

  it("runs a light shadow line just above the bottom edge", () => {
    expect(at(12, 8)).toBe(BUBBLE_COLORS.shadow);
    expect(at(12, 9)).toBe(BUBBLE_COLORS.outline);
  });

  it("opens the bottom edge into a tail that points down and to the left", () => {
    expect(at(6, 9)).toBe(BUBBLE_COLORS.fill);
    expect(at(5, 10)).toBe(BUBBLE_COLORS.fill);
    expect(at(4, 10)).toBe(BUBBLE_COLORS.outline);
    expect(at(2, 13)).toBeUndefined();
    expect(at(3, 13)).toBe(BUBBLE_COLORS.outline);
    expect(at(4, 12)).toBe(BUBBLE_COLORS.shadow);
    expect(at(4, 13)).toBe(BUBBLE_COLORS.outline);
    expect(at(3, 12)).toBe(BUBBLE_COLORS.outline);
    expect(at(8, 11)).toBeUndefined();
  });

  it("centers the tail when no spot is given and scales with the pixel size", () => {
    const big = paint({ x: 0, y: 0, w: 60, h: 30 }, 3);
    expect(big(10, 9)).toBe(BUBBLE_COLORS.fill);
    expect(big(9, 10)).toBe(BUBBLE_COLORS.fill);
    expect(big(2, 0)).toBe(BUBBLE_COLORS.outline);
  });
});
