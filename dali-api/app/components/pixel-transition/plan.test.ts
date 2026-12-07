import { describe, expect, it } from "vitest";
import { BIG_PIXEL, LAB_PALETTE, PIXEL_TOTAL_MS, SMALL_PIXEL, WALL_PALETTE, pixelFrame } from "./plan";

const W = 560;
const H = 336;
const origin = { x: 40, y: 40 };

describe("pixelFrame entering", () => {
  it("starts with nothing and flips in wall-colored tiles from the clicked element first", () => {
    expect(pixelFrame("enter", 0, W, H, origin)).toEqual([]);
    const early = pixelFrame("enter", 60, W, H, origin);
    expect(early.length).toBeGreaterThan(0);
    expect(early.every((c) => WALL_PALETTE.includes(c.color) && c.w >= SMALL_PIXEL)).toBe(true);
    const nearest = Math.min(...early.map((c) => Math.hypot(c.x - origin.x, c.y - origin.y)));
    expect(nearest).toBeLessThan(SMALL_PIXEL * 2);
    expect(early.length).toBeLessThan((W / SMALL_PIXEL) * (H / SMALL_PIXEL));
  });

  it("covers the whole screen by 250 ms, then merges into lab-palette pixels", () => {
    const covered = pixelFrame("enter", 250, W, H, origin);
    const small = covered.filter((c) => WALL_PALETTE.includes(c.color));
    expect(small).toHaveLength(Math.ceil(W / SMALL_PIXEL) * Math.ceil(H / SMALL_PIXEL));
    expect(small.every((c) => c.scaleX === 1)).toBe(true);
    const merged = pixelFrame("enter", 399, W, H, origin).filter((c) => LAB_PALETTE.includes(c.color));
    expect(merged).toHaveLength(Math.ceil(W / BIG_PIXEL) * Math.ceil(H / BIG_PIXEL));
    expect(merged.every((c) => c.alpha > 0.9)).toBe(true);
  });

  it("clears from the center outward and is gone by 600 ms", () => {
    const mid = pixelFrame("enter", 480, W, H, origin);
    const total = Math.ceil(W / BIG_PIXEL) * Math.ceil(H / BIG_PIXEL);
    expect(mid.length).toBeGreaterThan(0);
    const centerCell = mid.find((c) => c.x <= W / 2 && c.x + c.w >= W / 2 && c.y <= H / 2 && c.y + c.h >= H / 2);
    const edgeCell = mid.find((c) => c.x === 0 && c.y === 0);
    expect(edgeCell?.scaleX ?? 0).toBeGreaterThan(centerCell?.scaleX ?? 0);
    expect(mid.length).toBeLessThanOrEqual(total);
    expect(pixelFrame("enter", PIXEL_TOTAL_MS + 1, W, H, origin).filter((c) => c.scaleX > 0)).toEqual([]);
  });
});

describe("pixelFrame leaving", () => {
  it("closes in from the edges toward the tapped button with big lab-colored pixels", () => {
    const early = pixelFrame("leave", 20, W, H, origin);
    expect(early.every((c) => LAB_PALETTE.includes(c.color))).toBe(true);
    const farthest = Math.max(...early.map((c) => Math.hypot(c.x - origin.x, c.y - origin.y)));
    expect(farthest).toBeGreaterThan(Math.hypot(W, H) / 2);
    const covered = pixelFrame("leave", 199, W, H, origin);
    expect(covered).toHaveLength(Math.ceil(W / BIG_PIXEL) * Math.ceil(H / BIG_PIXEL));
  });

  it("shrinks into wall-colored tiles that leave from the main content outward, edges last", () => {
    const mid = pixelFrame("leave", 300, W, H, origin);
    expect(mid.every((c) => WALL_PALETTE.includes(c.color) && c.w >= SMALL_PIXEL)).toBe(true);
    const cx = W / 2;
    const cy = H / 2;
    const dist = (c: { x: number; y: number; w: number; h: number }) => Math.hypot(c.x + c.w / 2 - cx, c.y + c.h / 2 - cy);
    const remaining = mid.filter((c) => c.scaleX > 0.5);
    const missingNear = Math.ceil(W / SMALL_PIXEL) * Math.ceil(H / SMALL_PIXEL) - mid.length;
    expect(missingNear).toBeGreaterThan(0);
    expect(Math.min(...remaining.map(dist))).toBeGreaterThan(0);
    const last = pixelFrame("leave", 500, W, H, origin);
    expect(Math.min(...last.map(dist))).toBeGreaterThan(Math.min(...remaining.map(dist)));
    expect(pixelFrame("leave", PIXEL_TOTAL_MS + 1, W, H, origin)).toEqual([]);
  });
});
