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
function tokenColors(token: string) {
  return Array.from(css.matchAll(new RegExp(token + ":\\s*#([a-f0-9]{6})", "gi")), ([, hex]) =>
    hex.match(/../g)!.map((part) => parseInt(part, 16)),
  );
}

describe("New task keycap", () => {
  it("uses a solid gray fill with readable ink in every theme", () => {
    const tokens = KEYCAP_CLASS.split(/\s+/);
    expect(tokens.filter((t) => /^border/.test(t))).toEqual([]);
    expect(tokens).toEqual(expect.arrayContaining(["bg-os-container", "text-os-fg"]));
    const ink = tokenColors("--color-os-fg");
    const fill = tokenColors("--color-os-container");
    expect(ink.length).toBeGreaterThanOrEqual(2);
    expect(ink).toHaveLength(fill.length);
    ink.forEach((color, i) => expect(ratio(color, fill[i])).toBeGreaterThanOrEqual(4.5));
  });
  it("is declared in the component with aria-keyshortcuts kept", () => {
    const src = readFileSync(join(process.cwd(), "app/projects/progress/NewTaskButton.tsx"), "utf8");
    expect(src).toContain('aria-keyshortcuts="C"');
    expect(src).toContain("<kbd className={KEYCAP_CLASS} aria-hidden>");
  });
  it("hides the keycap on touch devices, which have no keyboard to press C on", () => {
    expect(KEYCAP_CLASS.split(/\s+/)).toContain("touch:hidden");
  });
});
