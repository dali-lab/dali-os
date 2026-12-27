import { describe, expect, it } from "vitest";
import { AREA_TONES, areaToneVars } from "~/lib/nav-areas";
import { APP_CSS, contrast, over, rgb, token, type Mode } from "./lib/contrast";
import { appSourceFiles, readAppFile } from "./lib/source";

const GUIDE = "See STYLE_GUIDE.md section 3.";
const files = appSourceFiles();
const matching = (pattern: RegExp) => files.filter((f) => pattern.test(readAppFile(f)));

describe("search boxes", () => {
  it('start with "Search" above a list, and carry no ellipsis', () => {
    const inBars = files.flatMap((f) => [...readAppFile(f).matchAll(/search=\{\{[^}]*placeholder: "([^"]+)"/g)].map((m) => ({ f, text: m[1]! })));
    expect(inBars.length).toBeGreaterThan(20);
    expect(inBars.filter(({ text }) => !/^Search /.test(text) || text.endsWith("…"))).toEqual([]);
  });
});

describe("tab bars", () => {
  // Files that build their own tab roles, and why.
  const OWN_TABLIST: Record<string, string> = {
    "components/ui/Tabs.tsx": "the component",
    "journeys/components/lab/EditorTabs.tsx": "open files in a code editor",
    "mentorship/components/TermFormStatus.tsx": "a side list of people",
  };

  it("come from Tabs, never built in a page", () => {
    expect(matching(/role="tablist"/).filter((f) => !OWN_TABLIST[f]), GUIDE).toEqual([]);
  });

  it("list no file that stopped building its own", () => {
    expect(Object.keys(OWN_TABLIST).filter((f) => !/role="tablist"/.test(readAppFile(f)))).toEqual([]);
  });

  it("never underline without the tint", () => {
    const offenders = matching(/border-b-2/).filter((f) => /-mb-px[^"'`]*border-b-2|border-b-2[^"'`]*-mb-px/.test(readAppFile(f)));
    expect(offenders, GUIDE).toEqual([]);
  });

  it("share the section tint with the status counts and nothing else", () => {
    expect(matching(/\bos-tab(?:-hover)?\b/).sort(), GUIDE).toEqual(["components/StatusCounts.tsx", "components/ui/Tabs.tsx"]);
  });
});

describe("buttons on a page with tabs", () => {
  it("sit in the tab row, not beside the title", () => {
    const offenders = matching(/<PageTabRow\b/).filter((f) =>
      (readAppFile(f).match(/<header\b[\s\S]*?<\/header>/g) ?? []).some((h) => h.includes("<PageTitle") && /<Button\b|buttonClasses\(/.test(h)),
    );
    expect(offenders, "See STYLE_GUIDE.md section 4.").toEqual([]);
  });
});

describe("contrast on the open tab", () => {
  const cases = Object.keys(AREA_TONES).flatMap((area) => (["light", "dark"] as Mode[]).map((mode) => ({ area, mode })));
  const share = (area: string, mode: Mode) =>
    mode === "dark"
      ? Number(APP_CSS.match(/--color-os-tab: color-mix\(in srgb, var\(--mode-accent, #8fb6f2\) (\d+)%/)![1]) / 100
      : parseInt(areaToneVars(area)["--mode-tab-mix"], 10) / 100;

  it.each(cases)("$area in $mode", ({ area, mode }) => {
    const tone = AREA_TONES[area];
    const grounds = { page: token("os-bg", mode), card: token("os-card", mode) };
    for (const [name, ground] of Object.entries(grounds)) {
      const tab = over(rgb(tone.tint), share(area, mode), ground);
      expect(contrast(token("os-fg", mode), tab), `label on ${name}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token("os-grey", mode), ground), `closed tab on ${name}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(rgb(mode === "light" ? tone.ink : tone.tint), tab), `icon on ${name}`).toBeGreaterThanOrEqual(3);
      const hover = over(token("os-fg", mode), mode === "light" ? 0.04 : 0.08, ground);
      expect(contrast(tab, ground), `open tab against ${name}`).toBeGreaterThan(contrast(hover, ground));
    }
  });
});
