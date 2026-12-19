import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { KEYCAP_CLASS } from "./NewTaskButton";

const css = readFileSync(join(process.cwd(), "app/app.css"), "utf8");
const lum = (c: number[]) => {
  const [r, g, b] = c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: number[], b: number[]) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const mix = (a: number[], pct: number, b: number[]) => a.map((v, i) => (v * pct) / 100 + b[i] * (1 - pct / 100));

describe("New task keycap", () => {
  it("has no border and carries a translucent background", () => {
    const tokens = KEYCAP_CLASS.split(/\s+/);
    expect(tokens.filter((t) => /^border/.test(t))).toEqual([]);
    expect(tokens.some((t) => t.startsWith("bg-"))).toBe(true);
  });
  it("letter clears 4.5:1 on its wash over the pastel accent fill", () => {
    expect(css).toContain("--color-os-on-accent: color-mix(in srgb, var(--mode-accent-ink, #2f5fb5) 55%, black)");
    const pct = Number(KEYCAP_CLASS.match(/on-accent\)_(\d+)%/)![1]);
    const ink = mix([0x2f, 0x5f, 0xb5], 55, [0, 0, 0]);
    const fill = mix([0x8f, 0xb6, 0xf2], 70, [255, 255, 255]);
    expect(ratio(ink, mix(ink, pct, fill))).toBeGreaterThanOrEqual(4.5);
  });
  it("is declared in the component with aria-keyshortcuts kept", () => {
    const src = readFileSync(join(process.cwd(), "app/projects/progress/NewTaskButton.tsx"), "utf8");
    expect(src).toContain('aria-keyshortcuts="C"');
    expect(src).toContain("<kbd className={KEYCAP_CLASS}>");
  });
  it("hides the keycap on touch devices, which have no keyboard to press C on", () => {
    expect(KEYCAP_CLASS.split(/\s+/)).toContain("touch:hidden");
  });
});
