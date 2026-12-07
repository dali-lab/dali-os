import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(import.meta.dirname, "..", "app.css"), "utf8");

function values(token: string) {
  return [...css.matchAll(new RegExp(`--color-${token}:\\s*(#[0-9a-f]{6})`, "gi"))].map((m) => m[1]);
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("os-well reads as recessed against the page", () => {
  const [darkBg, lightBg] = values("os-bg");
  const [darkWell, lightWell] = values("os-well");

  it.each([
    ["dark", darkBg, darkWell],
    ["light", lightBg, lightWell],
  ])("%s mode", (_mode, bg, well) => {
    expect(luminance(well)).toBeLessThan(luminance(bg));
    expect(contrast(bg, well)).toBeGreaterThanOrEqual(1.07);
  });
});
