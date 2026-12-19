import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PROJECT_STATUS_PILL, STATUS_TINT_PCT } from "./status-pill";

const css = readFileSync(join(process.cwd(), "app/app.css"), "utf8");
const LIGHT = css.indexOf("html.light .os-shell,\n.light {");
const token = (n: string, t: "dark" | "light") => {
  const m = css.slice(t === "dark" ? 0 : LIGHT).match(new RegExp(`--color-${n}:\\s*(#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(n);
  return [1, 3, 5].map((i) => parseInt(m[1].slice(i, i + 2), 16));
};
const mix = (a: number[], pct: number, b: number[]) => a.map((v, i) => (v * pct) / 100 + b[i] * (1 - pct / 100));
const lum = (c: number[]) => {
  const [r, g, b] = c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: number[], b: number[]) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("project status pill", () => {
  it.each([
    ["Active", "os-green"],
    ["Paused", "os-red"],
  ] as const)("%s tint percent in the class matches the constant and text clears 4.5:1", (status, tok) => {
    expect(PROJECT_STATUS_PILL[status]).toContain(`${tok})_${STATUS_TINT_PCT[status]}%`);
    for (const theme of ["light", "dark"] as const) {
      const bg = mix(token(tok, theme), STATUS_TINT_PCT[status], token("os-bg", theme));
      const r = ratio(token("os-fg", theme), bg);
      expect(r).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("has no outline on any status", () => {
    for (const c of Object.values(PROJECT_STATUS_PILL)) expect(c.split(/\s+/).filter((t) => /^(border|outline|ring)(-|$)/.test(t))).toEqual([]);
  });
  it("is thinner than the old 5px chip padding and keeps Archived grey", () => {
    for (const c of Object.values(PROJECT_STATUS_PILL)) expect(c).toContain("py-0.5");
    expect(PROJECT_STATUS_PILL.Archived).toContain("text-os-grey");
  });
  it("Archived has a visible fill of its own (not the page background) and its text clears 4.5:1", () => {
    const cls = PROJECT_STATUS_PILL.Archived;
    expect(cls).not.toMatch(/bg-os-bg\b/);
    const pct = Number(cls.match(/os-grey\)_(\d+)%/)![1]);
    for (const theme of ["light", "dark"] as const) {
      const bg = mix(token("os-grey", theme), pct, token("os-bg", theme));
      expect(ratio(token("os-bg", theme), bg)).toBeGreaterThan(1.05);
      expect(ratio(token("os-grey", theme), bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("never wraps its label", () => {
    for (const c of Object.values(PROJECT_STATUS_PILL)) expect(c).toContain("whitespace-nowrap");
  });
});
