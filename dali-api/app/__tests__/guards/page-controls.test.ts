import ts from "typescript";
import { describe, expect, it } from "vitest";
import { AREA_TONES, areaToneVars } from "~/lib/nav-areas";
import { APP_CSS, contrast, over, rgb, token, type Mode } from "./lib/contrast";
import { appSourceFiles, parseAppFile, readAppFile } from "./lib/source";

const GUIDE = "See STYLE_GUIDE.md section 3.";
const files = appSourceFiles();
const matching = (pattern: RegExp) => files.filter((f) => pattern.test(readAppFile(f)));

type JsxTag = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

function tags(file: string): JsxTag[] {
  const out: JsxTag[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) out.push(node);
    ts.forEachChild(node, visit);
  };
  visit(parseAppFile(file));
  return out;
}

function attr(tag: JsxTag, name: string): string | undefined {
  for (const prop of tag.attributes.properties)
    if (ts.isJsxAttribute(prop) && prop.name.getText() === name) return prop.initializer?.getText() ?? "";
}

describe("counts beside the filters", () => {
  // Files that put something other than a count there, and what.
  const NOT_A_COUNT: Record<string, string> = { "admin/routes/admin.infrastructure.tsx": "when the figures were last checked" };

  it("come from filterCountText, never written by hand", () => {
    const byHand = files.filter((f) => !NOT_A_COUNT[f]).flatMap((f) =>
      tags(f)
        .filter((t) => /^(FilterBar|ColumnFilters)$/.test(t.tagName.getText()))
        .map((t) => attr(t, "count"))
        .filter((count): count is string => !!count && /[`"]/.test(count) && !count.includes("filterCountText"))
        .map((count) => ({ f, count })),
    );
    expect(byHand).toEqual([]);
  }, 60_000);
});

describe("search boxes", () => {
  it('start with "Search" above a list, and carry no ellipsis', () => {
    const literal = (s: string | undefined) => s && /^\{?["\x27`]/.test(s) && s.replace(/^\{?["\x27`]|["\x27`]\}?$/g, "");
    const inBars = files.flatMap((f) => [...readAppFile(f).matchAll(/search=\{\{[^}]*placeholder: "([^"]+)"/g)].map((m) => ({ f, text: m[1] })));
    const inFields = files.flatMap((f) =>
      tags(f).filter((t) => t.tagName.getText() === "SearchInput").flatMap((t) => {
        const text = literal(attr(t, "placeholder"));
        return text ? [{ f, text }] : [];
      }),
    );
    expect(inBars.length).toBeGreaterThan(20);
    expect(inBars.filter(({ text }) => !/^Search /.test(text))).toEqual([]);
    expect([...inBars, ...inFields].filter(({ text }) => text.endsWith("…"))).toEqual([]);
  }, 60_000);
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

  it("appear once per page at full size", () => {
    const ROW = /<(?:PageTabRow|Tabs|OsTabStrip|OsSectionHead|AdminSectionHeader)\b/;
    const NAMES = new Set(["PageTabRow", "Tabs", "OsTabStrip", "OsSectionHead", "AdminSectionHeader"]);
    const DRAWS_ONE = new Set(["components/os-page.tsx", "components/os-section.tsx"]);
    const offenders = matching(ROW)
      .filter((f) => !DRAWS_ONE.has(f))
      .filter((f) => {
        const rows = tags(f).filter((t) => NAMES.has(t.tagName.getText()) && attr(t, "size") !== '"sm"');
        const sameRow = new Set(rows.map((t) => `${t.tagName.getText()} ${attr(t, "label") ?? attr(t, "section") ?? ""}`));
        return sameRow.size > 1;
      });
    expect(offenders, `One row of page tabs. A row in a panel or dialog takes size="sm". ${GUIDE}`).toEqual([]);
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

describe("a switch with an All option is a filter", () => {
  function allSwitches(file: string) {
    const source = readAppFile(file);
    return tags(file).filter((t) => {
      if (t.tagName.getText() !== "Segmented") return false;
      let options = attr(t, "options") ?? "";
      const name = options.match(/^\{(\w+)\}$/)?.[1];
      if (name) options = source.slice(source.search(new RegExp(`(?:const|let) ${name}\\b`))).split("];")[0];
      return /value: "all"/i.test(options);
    }).length;
  }

  // "all" here is an answer that is sent, not a filter that is off.
  const NOT_A_FILTER = new Set(["calendar/components/composer.tsx"]);

  it("so none is left", () => {
    const found = Object.fromEntries(
      matching(/<Segmented\b/)
        .filter((f) => !NOT_A_FILTER.has(f))
        .map((f) => [f, allSwitches(f)] as const)
        .filter(([, n]) => n > 0),
    );
    expect(found, `Use a filter button instead. ${GUIDE}`).toEqual({});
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
