import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_CSS } from "./lib/contrast";

const APP = resolve(__dirname, "../..");

/** Screens with a dress of their own: sign-in and welcome, guest booking, certificates, games, landing scenes, authored slides, emails, legal pages. */
const OWN_DRESS =
  /^(components\/(auth|alumni-|home\/|dino|pixel|LaunchWelcome|banners\/BannerContent|drive\/spaces\/RecentPreview|slides\/(SlideLayout|SlideBody|live|deck|pptx|collab\/(FreeformLayer|LayoutPicker))|ui\/(CodeInput|empty-state))|booking\/(components\/guest|routes\/book\.)|education\/routes\/certificates\.|routes\/(login|signup|welcome|logout|link|oauth|onboarding|terms|privacy|download|alumni\.|blog)|partners\/routes\/partner\.(login|set|invite|onboarding)|activities\/|email\/lib|slack\/|lib\/|mcp\/|jobs\/|generated\/)/;

/** Calendar cells, week grids and score grids, where 12px cuts labels off. */
const DENSE =
  /(WeekGrid|scheduling|MonthGrid|MiniMonth|MonthCalendarPanel|SessionCalendar|PlanTimeline|OfferingTimeline|MilestoneChip|MentorGrid|InterviewCoverage|RosterMatrix|ModuleNode|CanvasNodes)\.tsx$/;

function sources(dir = ""): string[] {
  return readdirSync(join(APP, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (name === "__tests__" || /\.test\.tsx?$/.test(name) || OWN_DRESS.test(rel)) return [];
    if (statSync(join(APP, rel)).isDirectory()) return sources(rel);
    return /\.tsx$/.test(name) || /(chrome|styles|text)\.ts$/.test(name) ? [rel] : [];
  });
}

const STRINGS = /"[^"\n]*"|'[^'\n]*'|`[^`]*`/g;
const LITERALS = sources().flatMap((file) =>
  (readFileSync(join(APP, file), "utf8").match(STRINGS) ?? []).filter((s) => s.includes("-")).map((s) => ({ file, s })),
);
const uses = (re: RegExp, keep: (l: { file: string; s: string }) => boolean = () => false) =>
  LITERALS.filter((l) => re.test(l.s) && !keep(l)).map(({ file, s }) => `${file}: ${s.slice(0, 90)}`);

describe("type scale", () => {
  it("is six sizes in fixed px, in one face", () => {
    const shell = APP_CSS.slice(APP_CSS.indexOf("html.os-shell {"));
    for (const line of [
      "--text-xs: 12px", "--text-sm: 13px", "--text-base: 15px", "--text-lg: 18px", "--text-2xl: 24px", "--text-3xl: 32px",
      "--font-heading: var(--font-os);", "--radius-md: 6px", "--radius-lg: 8px", "--radius-xl: 12px",
    ])
      expect(shell).toContain(line);
  });

  it("has no literal sizes, except 10px in a count badge and 10 to 11px in a dense grid", () => {
    const badge = (s: string) => /text-\[10px\]/.test(s) && /rounded-full|tabular-nums/.test(s);
    expect(uses(/(?<![\w-])text-\[[\d.]+(px|rem)\]/, ({ file, s }) => badge(s) || (DENSE.test(file) && /text-\[1[01]px\]/.test(s)))).toEqual([]);
  });

  it("has no sizes or weights between the steps", () => {
    expect(uses(/(?<![\w-])(text-(xl|[4-9]xl)|font-(extrabold|black))(?![\w-])/)).toEqual([]);
  });

  it("has no second heading face", () => {
    expect(uses(/(?<![\w-])font-heading(?![\w-])/)).toEqual([]);
  });

  it("keeps the wordmark face for the wordmark", () => {
    const files = sources().filter((f) => /font-os-logo/.test(readFileSync(join(APP, f), "utf8")));
    expect(files.filter((f) => !/dali/.test(readFileSync(join(APP, f), "utf8")))).toEqual([]);
  });
});

describe("corners", () => {
  it("are 12, 8, 6 or round", () => {
    expect(uses(/(?<![\w-])rounded(-[tblr]{1,2})?(-sm|-[23]xl)?(?=[\s"'`])/)).toEqual([]);
    expect(uses(/(?<![\w-])rounded(-[tblr]{1,2})?-\[([4-9]|\d\d)px\]/, ({ file }) => file === "components/ui/Checkbox.tsx")).toEqual([]);
  });

  it("are 8 on a control 30px or taller", () => {
    expect(uses(/^(?=[^]*(?<![\w-:])h-(8|9|10|11)(?![\w.-]))[^]*(?<![\w-])rounded-md(?![\w-])/)).toEqual([]);
  });
});
