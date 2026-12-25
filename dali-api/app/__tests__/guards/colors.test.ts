import { describe, expect, it } from "vitest";
import { AREA_TONES, areaFill, areaToneVars } from "~/lib/nav-areas";
import { APP_CSS, contrast, over, rgb, token, type Mode, type Rgb } from "./lib/contrast";
import { appFilesWithText, readAppFile } from "./lib/source";

const FILES = appFilesWithText();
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

describe("raw colors", () => {
  const HUES = "red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone";
  /** Tailwind's own palette, as a class or as a name held for one. */
  const PALETTE = new RegExp(`["'\`\\s:-](?:${HUES})-(?:50|[1-9]00|950)(?![\\w-])`);
  const HEX_CLASS = /-\[#[0-9a-f]{3,8}\b/i;

  it("are not used: every color is a token", () => {
    expect(offenders(PALETTE, /^education\/components\/manage\/manage-ui\.tsx$/)).toEqual([]);
    expect(offenders(HEX_CLASS), "Use a token from app.css.").toEqual([
      "booking/components/guest/ConfirmedStep.tsx",
      "booking/components/guest/GuestShell.tsx",
      "components/settings/AppearanceSettingsBlock.tsx",
      "components/settings/CalendarSettingsBlock.tsx",
      "email/components/MailBody.tsx",
      "journeys/components/studio/canvas/CanvasBoard.tsx",
    ]);
  });

  it.each(['"bg-emerald-500"', '"hover:text-red-600"', 'const TONE = { ok: "green-500" };'])("are caught as %s", (source) => expect(source).toMatch(PALETTE));

  it("are caught as a hex in a class", () => {
    expect('"bg-[#c0362f]"').toMatch(HEX_CLASS);
    expect('"bg-os-green"').not.toMatch(PALETTE);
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
    const src = (f: string) => readAppFile(f);
    expect(src("hiring/lib/apply-sections.ts")).toContain('bg: "bg-os-accent", pillText: "text-os-on-accent"');
    expect(src("members/components/CommunityMap.tsx")).toContain("background:var(--color-os-accent);color:var(--color-os-on-accent)");
    expect(src("projects/progress/panels/SprintsField.tsx")).not.toContain("text-os-on-accent");
  });
});

describe("the current week on Milestones", () => {
  it.each(["light", "dark"] as Mode[])("is a plain card, and keeps its muted text at 4.5:1 on it in %s", (mode) => {
    const src = readAppFile("core/components/milestones/MilestonesPage.tsx");
    expect(src).not.toMatch(/bg-\[color-mix|--area-tint/);
    expect(contrast(token("os-grey", mode), token("os-card", mode))).toBeGreaterThanOrEqual(4.5);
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
    expect(readAppFile("core/components/taskboard/WeekBanner.tsx")).not.toMatch(/text-(muted-foreground|foreground|os-muted)/);
    expect(readAppFile("components/resources/HubHeader.tsx")).not.toMatch(/text-(muted-foreground|foreground|os-muted)/);
  });
});
