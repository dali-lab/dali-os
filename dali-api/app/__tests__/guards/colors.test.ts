import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { AREA_TONES, areaFill, areaToneVars } from "~/lib/nav-areas";
import { APP_CSS, contrast, over, rgb, token, type Mode, type Rgb } from "./lib/contrast";

const APP = resolve(__dirname, "../..");

function sources(dir = ""): string[] {
  return readdirSync(join(APP, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (name === "__tests__" || name === "generated" || /\.test\.tsx?$/.test(name)) return [];
    if (statSync(join(APP, rel)).isDirectory()) return sources(rel);
    return /\.tsx?$/.test(name) ? [rel] : [];
  });
}
const FILES = sources().map((f) => ({ f, src: readFileSync(join(APP, f), "utf8") }));
const offenders = (re: RegExp, skip = /^$/) => FILES.filter(({ f, src }) => !skip.test(f) && re.test(src)).map(({ f }) => f);

describe("the accent", () => {
  it("is a fill, and its ink is for text, lines and thin washes", () => {
    expect(
      offenders(/(?<![\w-])(text|border|ring|outline|decoration|stroke|caret|divide)(-([trblxyse]|offset))?-os-accent(?![\w-])/, /empty-state\//),
    ).toEqual([]);
    expect(offenders(/(?<![\w-])bg-os-accent\/(5|10|15|20|25)(?!\d)/)).toEqual([]);
  });

  it("needs no patch in app.css", () => {
    expect(APP_CSS).not.toMatch(/html:root \.(text|border|bg)-/);
  });
});

describe("one name per color", () => {
  /** Drawn on guest booking pages too, outside the shell, where the semantic names are the brand's. */
  const OUTSIDE_THE_SHELL = /^(booking\/(components\/guest|routes\/book\.)|components\/ui\/(floating\/|CodeInput))/;

  it("is the semantic one where there is one", () => {
    expect(
      offenders(/(?<![\w-])(?!rounded)[a-z]+(-[a-z]+)?-os-(card|fg|grey|container|bg|raised|red|focus)(?![\w-])/, OUTSIDE_THE_SHELL),
    ).toEqual([]);
  });

  it("is mapped onto the os palette inside the shell", () => {
    const shell = APP_CSS.slice(APP_CSS.indexOf("html.os-shell {"));
    for (const [name, os] of Object.entries({
      background: "bg", card: "card", popover: "raised", muted: "container", border: "container",
      foreground: "fg", "muted-foreground": "grey", destructive: "red", ring: "focus",
    }))
      expect(shell).toContain(`--color-${name}: var(--color-os-${os});`);
  });
});

describe("cards", () => {
  it("are never glass; only a toolbar over a moving canvas is", () => {
    expect(offenders(/(?<![\w-])os-glass/).sort()).toEqual([
      "journeys/components/graph/GraphCanvas.tsx",
      "journeys/components/studio/canvas/CanvasToolbar.tsx",
    ]);
  });

  it("don't zoom their picture on hover", () => {
    expect(offenders(/group-hover:scale-\[1\.0/)).toEqual([]);
  });
});

/** Degrees around the OKLCH hue circle. */
function hue(color: Rgb): number {
  const [r, g, b] = color.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459945 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360;
}
const apart = (a: Rgb, b: Rgb) => Math.min(Math.abs(hue(a) - hue(b)), 360 - Math.abs(hue(a) - hue(b)));

describe("the section fill", () => {
  const AREAS = Object.keys(AREA_TONES);
  const darkLabel = (ink: string): Rgb => rgb(ink).map((v) => v * 0.55) as Rgb;

  it.each(AREAS)("%s: its label reads at 4.5:1 in both modes", (area) => {
    const { tint, ink } = AREA_TONES[area];
    const { fill, label } = areaFill(area);
    const lightLabel = label === "#ffffff" ? rgb(label) : darkLabel(ink);
    expect(contrast(lightLabel, rgb(fill)), "light").toBeGreaterThanOrEqual(4.5);
    expect(contrast(darkLabel(ink), rgb(tint)), "dark").toBeGreaterThanOrEqual(4.5);
  });

  it.each(AREAS.filter((a) => a !== "education"))("%s: stands off the page at 4.5:1 in light", (area) => {
    expect(contrast(rgb(areaFill(area).fill), token("os-bg", "light"))).toBeGreaterThanOrEqual(4.5);
  });

  it("is what the shell hands to the accent tokens in light", () => {
    expect(areaToneVars("core")).toMatchObject({ "--mode-fill": AREA_TONES.core.ink, "--mode-on-fill": "#ffffff" });
    expect(areaToneVars("education")).toMatchObject({ "--mode-fill": AREA_TONES.education.tint });
    const light = APP_CSS.slice(APP_CSS.indexOf("html.light .os-shell,\nhtml.light.os-shell {"));
    expect(light).toMatch(/--color-os-accent: var\(--mode-fill, #2f5fb5\);/);
    expect(light).toMatch(/--color-os-on-accent: var\(--mode-on-fill, #ffffff\);/);
  });

  it.each(AREAS)("%s: a checked control clears 3:1 on a card", (area) => {
    expect(contrast(rgb(AREA_TONES[area].ink), token("os-card", "light"))).toBeGreaterThanOrEqual(3);
    expect(contrast(rgb(AREA_TONES[area].tint), token("os-card", "dark"))).toBeGreaterThanOrEqual(3);
  });

  it.each(AREAS)("%s: can't be mistaken for a destructive action", (area) => {
    expect(apart(rgb(AREA_TONES[area].ink), token("os-red", "light"))).toBeGreaterThan(30);
    expect(apart(rgb(AREA_TONES[area].tint), token("os-red", "dark"))).toBeGreaterThan(30);
  });
});

describe("the accent fill's label", () => {
  it("is always the on-accent color, and that color sits on nothing else", () => {
    const src = (f: string) => readFileSync(join(APP, f), "utf8");
    expect(src("hiring/lib/apply-sections.ts")).toContain('bg: "bg-os-accent", pillText: "text-os-on-accent"');
    expect(src("members/components/CommunityMap.tsx")).toContain("background:var(--color-os-accent);color:var(--color-os-on-accent)");
    expect(src("projects/progress/panels/SprintsField.tsx")).not.toContain("text-os-on-accent");
  });
});

describe("the current week on Milestones", () => {
  it.each(["light", "dark"] as Mode[])("keeps its muted text at 4.5:1 on the wash in %s", (mode) => {
    const src = readFileSync(join(APP, "core/components/milestones/MilestonesPage.tsx"), "utf8");
    const wash = Number(/\? "bg-\[color-mix\(in_srgb,var\(--area-tint\)_(\d+)%/.exec(src)![1]) / 100;
    const ground = over(rgb(AREA_TONES.core.tint), wash, token("os-card", mode));
    expect(contrast(token("os-grey", mode), ground)).toBeGreaterThanOrEqual(4.5);
    expect(src).not.toContain('text-os-muted">No goal yet');
  });
});

describe("the greys", () => {
  it.each(["light", "dark"] as Mode[])("are navy in %s", (mode) => {
    for (const name of ["os-bg", "os-nav", "os-well", "os-container", "os-container-hi", "os-grey", "os-muted"])
      expect(Math.abs(hue(token(name, mode)) - 260), name).toBeLessThan(20);
  });
});

describe("a navy band", () => {
  it("never holds page text colors", () => {
    expect(readFileSync(join(APP, "core/components/taskboard/WeekBanner.tsx"), "utf8")).not.toMatch(/text-(muted-foreground|foreground|os-muted)/);
    expect(readFileSync(join(APP, "components/resources/HubHeader.tsx"), "utf8")).not.toMatch(/text-(muted-foreground|foreground|os-muted)/);
  });
});
