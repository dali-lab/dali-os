import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_CSS } from "./lib/contrast";

const APP = resolve(__dirname, "../..");
/** The games, authored slides, the brand tiles and generated files keep their own. */
const OWN_LOOK = /^(generated\/|email\/lib|journeys\/components\/lab|components\/(slides\/|alumni-|home\/landing|auth\/)|alumni\/lab|.*certificate)/;

function sources(dir = ""): string[] {
  return readdirSync(join(APP, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (name === "__tests__" || /\.test\.tsx?$/.test(name) || OWN_LOOK.test(rel)) return [];
    if (statSync(join(APP, rel)).isDirectory()) return sources(rel);
    return name.endsWith(".tsx") ? [rel] : [];
  });
}
const FILES = sources().map((f) => ({ f, src: readFileSync(join(APP, f), "utf8") }));

function icons(src: string): string[] {
  const names = [...src.matchAll(/import \{([^}]*)\} from ["']lucide-react["']/g)]
    .flatMap(([, list]) => list.split(","))
    .map((n) => n.trim().split(/\s+as\s+/).pop()!)
    .filter((n) => /^[A-Z]/.test(n));
  if (names.length === 0) return [];
  return [...src.matchAll(new RegExp(`<(?:${names.join("|")})\\s(?:[^>"]|"[^"]*")*?/>`, "g"))].map(([tag]) => tag);
}

describe("icons", () => {
  it("are 14, 16, 18 or 24px", () => {
    const odd = FILES.flatMap(({ f, src }) =>
      icons(src)
        .filter((tag) => /className="[^"]*(?<![\w:-])(h|w)-(\d|\[[\d.]+px)/.test(tag))
        .map((tag) => `${f}: ${tag}`),
    );
    expect(odd).toEqual([]);
  });

  it("take their line from one rule; only a check or a cross in a small mark is heavier", () => {
    const own = FILES.flatMap(({ f, src }) =>
      icons(src)
        .filter((tag) => /strokeWidth=/.test(tag) && !/^<(Check|X)\b/.test(tag))
        .map((tag) => `${f}: ${tag}`),
    );
    expect(own).toEqual([]);
    expect(APP_CSS).toMatch(/stroke-width: 1\.25px;\s*vector-effect: non-scaling-stroke;/);
  });
});

describe("motion", () => {
  it("has three speeds and one curve", () => {
    expect(APP_CSS).toContain("--ease-os: cubic-bezier(0.23, 1, 0.32, 1);");
    expect(APP_CSS).toMatch(/--dur-press: 100ms;\s*--dur-open: 180ms;\s*--dur-slide: 220ms;/);
    const odd = FILES.flatMap(({ f, src }) =>
      (src.match(/(?<![\w-])(duration-(\d+|\[[^\]]+\])|ease-(out|in|in-out|\[[^\]]+\]))(?![\w-])/g) ?? [])
        .filter((c) => c !== "duration-0")
        .map((c) => `${f}: ${c}`),
    );
    expect(odd).toEqual([]);
  });

  it("presses to 98%, and only when motion is welcome", () => {
    const odd = FILES.flatMap(({ f, src }) =>
      (src.match(/[\w:-]*(?:active:scale|hover(?:\/\w+)?:-?translate-y|hover(?:\/\w+)?:scale)-[\w.[\]-]+/g) ?? [])
        .filter((c) => !c.startsWith("motion-safe:") || (c.includes("active:scale") && !c.endsWith("[0.98]")))
        .map((c) => `${f}: ${c}`),
    );
    expect(odd).toEqual([]);
  });

  it("stops under reduced motion", () => {
    const reduced = APP_CSS.slice(APP_CSS.indexOf("Nothing slides, lifts or shrinks"));
    expect(reduced).toMatch(/transition-duration: 0\.01ms !important;/);
    for (const name of ["area-menu", "panel-in", "side-panel-in", "detail-panel", "bar-pop", "fade-rise"])
      expect(reduced).toContain(`--animate-${name}: none;`);
  });
});
