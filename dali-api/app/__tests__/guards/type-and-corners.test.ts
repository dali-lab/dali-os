import { describe, expect, it } from "vitest";
import { APP_CSS } from "./lib/contrast";
import { appFilesWithText } from "./lib/source";


/** Screens with a dress of their own: sign-in and welcome, guest booking, certificates, games, landing scenes, authored slides, emails, legal pages. */
const OWN_DRESS =
  /^(components\/(auth|alumni-|home\/|dino|pixel|LaunchWelcome|banners\/BannerContent|drive\/(ItemDrawing|CardPreview)|slides\/(SlideLayout|SlideBody|live|deck|pptx|collab\/(FreeformLayer|LayoutPicker))|ui\/(CodeInput|empty-state))|booking\/(components\/guest|routes\/book\.)|education\/routes\/certificates\.|routes\/(login|signup|welcome|logout|link|oauth|onboarding|terms|privacy|download|alumni\.|blog)|partners\/routes\/partner\.(login|set|invite|onboarding)|activities\/|email\/lib|slack\/|lib\/|mcp\/|jobs\/|generated\/)/;

/** Calendar cells, week grids and score grids, where 12px cuts labels off. */
const DENSE_FILES = ["WeekGrid", "scheduling", "MonthGrid", "MiniMonth", "MonthCalendarPanel", "PlanTimeline", "OfferingTimeline", "MilestoneChip", "MentorGrid", "InterviewCoverage", "ModuleNode", "CanvasNodes"];
const DENSE = new RegExp(`(${DENSE_FILES.join("|")})\\.tsx$`);

const STRINGS = /"[^"\n]*"|'[^'\n]*'|`[^`]*`/g;
const FILES = appFilesWithText(/\.tsx$|(chrome|styles|text)\.ts$/, OWN_DRESS);
const LITERALS = FILES.flatMap(({ f: file, src }) => (src.match(STRINGS) ?? []).filter((s) => s.includes("-")).map((s) => ({ file, s })));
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

  it.each(DENSE_FILES)("still has the dense grid %s", (name) => {
    expect(FILES.filter(({ f }) => f.endsWith(`${name}.tsx`)).length).toBeGreaterThan(0);
  });

  it("has no sizes or weights between the steps", () => {
    expect(uses(/(?<![\w-])(text-(xl|[4-9]xl)|font-(extrabold|black))(?![\w-])/)).toEqual([]);
  });

  it("has no second heading face", () => {
    expect(uses(/(?<![\w-])font-heading(?![\w-])/)).toEqual([]);
  });

  it("keeps the display face inside DisplayTitle", () => {
    const face = /font-os-display|(?<![\w-])os-display(?![\w])/;
    expect(FILES.filter(({ src }) => face.test(src)).map(({ f }) => f)).toEqual(["components/ui/DisplayTitle.tsx"]);
    expect('<h1 className="font-os-display text-3xl">Stories</h1>').toMatch(face);
    expect('<DisplayTitle size="page">Stories</DisplayTitle>').not.toMatch(face);
  });

  it("keeps the wordmark face for the wordmark", () => {
    expect(FILES.filter(({ src }) => /font-os-logo/.test(src) && !/dali/.test(src)).map(({ f }) => f)).toEqual([]);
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
