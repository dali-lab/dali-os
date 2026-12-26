import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_CSS, contrast, token } from "./lib/contrast";

const APP = resolve(__dirname, "../..");
const ART = join(APP, "components/ui/empty-state/art");

function sources(dir = ""): string[] {
  return readdirSync(join(APP, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (name === "__tests__" || name === "generated" || /\.test\.tsx?$/.test(name)) return [];
    if (statSync(join(APP, rel)).isDirectory()) return sources(rel);
    return name.endsWith(".tsx") ? [rel] : [];
  });
}

describe("empty states", () => {
  it.each(["light", "dark"] as const)("draw in a grey that shows on a card and the page in %s", (mode) => {
    expect(APP_CSS).toMatch(/\.os-empty-art \{[^}]*--color-os-container-hi: var\(--color-os-field-edge\)/);
    const line = token("os-field-edge", mode);
    expect(contrast(line, token("os-card", mode))).toBeGreaterThanOrEqual(3);
  });

  it("dash a line only on a slot or a copy that waits to be filled", () => {
    const dashed = readdirSync(ART)
      .filter((f) => f.endsWith(".tsx"))
      .flatMap((f) => {
        const src = readFileSync(join(ART, f), "utf8");
        expect(src).not.toContain("strokeDasharray");
        return (src.match(/border-dashed/g) ?? []).map(() => f);
      });
    expect(dashed).toHaveLength(10);
  });

  it("have one form for a filter with no matches, and it has no drawing", () => {
    const hand = sources()
      .map((f) => ({ f, src: readFileSync(join(APP, f), "utf8") }))
      .filter(({ src }) => /<EmptyState\b[^>]*title="No [^"]* match\b/.test(src))
      .map(({ f }) => f);
    expect(hand).toEqual([]);
  });
});
