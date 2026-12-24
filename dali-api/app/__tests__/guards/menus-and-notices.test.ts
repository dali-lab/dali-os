import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_CSS } from "./lib/contrast";

const APP = resolve(__dirname, "../..");
const DIALOG_WIDTHS = ["420", "480", "640", "840", "960"];

/** Authored content, the games, the brand pages, and the strip that has to be loud. */
const OWN_LOOK =
  /^(generated\/|email\/|components\/(slides|auth|alumni-|ImpersonationBanner|ui\/Notice)|booking\/(components\/guest|routes\/book))/;

function sources(dir = ""): string[] {
  return readdirSync(join(APP, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (name === "__tests__" || /\.test\.tsx?$/.test(name) || OWN_LOOK.test(rel)) return [];
    if (statSync(join(APP, rel)).isDirectory()) return sources(rel);
    return name.endsWith(".tsx") ? [rel] : [];
  });
}
/** The filter picker swaps its rows for a second step in place; the portal shell has its own. */
const HAND_MADE_MENUS = ["components/FilterBar.tsx", "components/LayoutPortalOS.tsx"];
const FILES = sources().map((f) => ({ f, src: readFileSync(join(APP, f), "utf8") }));

describe("notices", () => {
  it("are the shared Notice, not a paragraph in a colored box", () => {
    const boxes = FILES.flatMap(({ f, src }) =>
      [...src.matchAll(/<p\b[^>]*className="([^"]*)"/g)]
        .filter(([, cls]) => /(?<![\w:-])bg-(destructive|os-amber|os-green|os-accent-ink)\/(5|10|15)/.test(cls) && /rounded-/.test(cls) && /\bp[xy]?-/.test(cls))
        .map(([, cls]) => `${f}: ${cls}`),
    );
    expect(boxes).toEqual([]);
  });
});

describe("dialogs", () => {
  it("use one of the five widths", () => {
    const odd = FILES.flatMap(({ f, src }) =>
      [...src.matchAll(/<Modal\b[^>]*?containerClassName="([^"]*)"/g)]
        .map(([, cls]) => ({ cls, width: cls.match(/max-w-(?:\[(\d+)px\]|(\w+))/) }))
        .filter(({ cls, width }) => width && !/\b(overflow-hidden)\b.*max-w-xl|max-w-xl.*overflow-hidden/.test(cls) && !DIALOG_WIDTHS.includes(width[1] ?? ""))
        .map(({ cls }) => `${f}: ${cls}`),
    );
    expect(odd).toEqual([]);
  });

  it("keep their header and footer in view", () => {
    expect(APP_CSS).toMatch(/\.os-modal-header,\s*\.os-modal-footer \{\s*position: sticky/);
  });
});

describe("floating layers", () => {
  it("wear one surface", () => {
    expect(APP_CSS).not.toContain("cal-surface");
    expect(FILES.filter(({ src }) => src.includes("cal-surface")).map(({ f }) => f)).toEqual([]);
  });

  it("have no hand-made menu", () => {
    expect(FILES.filter(({ f, src }) => /role="menuitem/.test(src) && !f.startsWith("components/ui/") && !HAND_MADE_MENUS.includes(f)).map(({ f }) => f)).toEqual([]);
  });
});
