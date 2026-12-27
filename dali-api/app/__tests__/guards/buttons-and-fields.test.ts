import { describe, expect, it } from "vitest";
import { APP_CSS, contrast, over, rgb, token, type Mode } from "./lib/contrast";
import { appSourceFiles, readAppFile } from "./lib/source";

const GUIDE = "See STYLE_GUIDE.md section 8.";
const files = appSourceFiles();

describe("buttons", () => {
  it("never use a retired button class", () => {
    const retired = /\bos-add-btn\b|\bos-edit-btn\b|\bos-btn-ghost\b|\bos-cta\b|\bactionBtn\(|\bquietBtn\b/;
    expect(files.filter((f) => retired.test(readAppFile(f))), GUIDE).toEqual([]);
    expect(APP_CSS).not.toMatch(retired);
  });

  it.each(["light", "dark"] as Mode[])("read clearly on the page and a card in %s", (mode) => {
    const ink: [number, number, number] = mode === "light" ? [19, 41, 58] : [255, 255, 255];
    for (const ground of ["os-bg", "os-card", "os-raised"]) {
      const fill = over(ink, mode === "light" ? 0.14 : 0.15, token(ground, mode));
      expect(contrast(token("os-fg", mode), fill), ground).toBeGreaterThanOrEqual(4.5);
      if (ground === "os-raised") continue;
      const rest = over(ink, mode === "light" ? 0.08 : 0.09, token(ground, mode));
      expect(contrast(token("os-danger", mode), rest), `danger on ${ground}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(rgb("#ffffff"), token("os-danger-fill", "dark"))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("fields", () => {
  it("draw focus in the focus color, never the section color", () => {
    const start = APP_CSS.indexOf("/* Every field (ui/field-styles.ts)");
    const fields = APP_CSS.slice(start, APP_CSS.indexOf(".os-input--guest", start));
    expect(fields).toContain("0 0 0 3px color-mix(in srgb, var(--color-os-focus) 25%, transparent)");
    expect(fields).not.toContain("os-accent");
  });

  it("are not dressed by the form around them", () => {
    expect(APP_CSS).not.toMatch(/\.os-form (?:input|select|textarea|button)/);
  });
});
