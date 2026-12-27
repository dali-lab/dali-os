import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import { buildHelpNav, helpNavProblems, helpOpenAction, locateHelpArticle, HELP_NAV, HELP_OVERVIEW_SLUG, type HelpNavFile } from "../nav";
import { helpArticles } from "../library.server";

const FILE: HelpNavFile = {
  sections: [
    { key: "a", title: "Area A", description: "About A.", pages: ["start", "one", "two"] },
    { key: "b", title: "Area B", description: "About B.", pages: ["three"] },
  ],
  core: [{ key: "c", title: "Core area", description: "About C.", pages: ["four"] }],
};
const entry = (slug: string) => ({ slug, title: slug.toUpperCase(), url: `/help/articles/${slug}` });
const ALL = ["start", "one", "two", "three", "four"].map(entry);

describe("buildHelpNav", () => {
  it("opens only the section holding the current article and marks it active", () => {
    const nav = buildHelpNav(FILE, ALL, "two");
    expect(nav.sections.map((s) => [s.title, s.open])).toEqual([["Area A", true], ["Area B", false]]);
    expect(nav.sections[0]!.groups[0]!.pages.map((p) => [p.slug, p.active, p.href])).toEqual([
      ["start", false, "/help/articles/start"],
      ["one", false, "/help/articles/one"],
      ["two", true, "/help/articles/two"],
    ]);
    expect(nav.sections[0]!.description).toBe("About A.");
    expect(nav.core.map((s) => s.title)).toEqual(["Core area"]);
  });

  it("lists Core sections with the rest, with no Core group, for someone outside Core", () => {
    const nav = buildHelpNav(FILE, ALL, "four", [], { core: false });
    expect(nav.sections.map((s) => [s.title, s.open])).toEqual([["Area A", false], ["Area B", false], ["Core area", true]]);
    expect(nav.core).toEqual([]);
  });

  it("keeps every section closed when no article is current", () => {
    const nav = buildHelpNav(FILE, ALL, null);
    expect([...nav.sections, ...nav.core].some((s) => s.open)).toBe(false);
  });

  it("opens a Core section when its article is current", () => {
    expect(buildHelpNav(FILE, ALL, "four").core[0]!.open).toBe(true);
  });

  it("leaves out articles the viewer can't see, and sections that end up empty", () => {
    const nav = buildHelpNav(FILE, [entry("one"), entry("three")], "one");
    expect(nav.sections[0]!.groups[0]!.pages.map((p) => p.slug)).toEqual(["one"]);
    expect(nav.core).toEqual([]);
  });

  it("starts with an Overview link to /help, active only on the landing page", () => {
    expect(buildHelpNav(FILE, ALL, null).links).toEqual([
      { slug: "overview", title: "Overview", href: "/help", active: false },
    ]);
    expect(buildHelpNav(FILE, ALL, HELP_OVERVIEW_SLUG).links[0]!.active).toBe(true);
    expect(buildHelpNav(FILE, ALL, "one").links[0]!.active).toBe(false);
  });

  it("has no Overview link when the viewer can see no articles", () => {
    expect(buildHelpNav(FILE, [], null).links).toEqual([]);
  });

  it("carries the developer sections it is given, empty by default", () => {
    const dev = [{ key: "building", title: "Building on DALI OS", open: true, groups: [] }];
    expect(buildHelpNav(FILE, ALL, null).developer).toEqual([]);
    expect(buildHelpNav(FILE, ALL, null, dev).developer).toBe(dev);
  });

  it("uses the article's own url, as the shortcuts page has one", () => {
    const nav = buildHelpNav(FILE, [{ slug: "one", title: "One", url: "/help/shortcuts" }], null);
    expect(nav.sections[0]!.groups[0]!.pages[0]!.href).toBe("/help/shortcuts");
  });
});

describe("locateHelpArticle", () => {
  it("names the section holding an article, Core ones included", () => {
    expect(locateHelpArticle(FILE, "three")).toBe("Area B");
    expect(locateHelpArticle(FILE, "four")).toBe("Core area");
    expect(locateHelpArticle(FILE, "missing")).toBeNull();
  });
});

describe("helpNavProblems", () => {
  it("reports missing, unlisted and duplicate entries", () => {
    expect(helpNavProblems(FILE, ["start", "one", "two", "three", "four"])).toEqual([]);
    expect(helpNavProblems(FILE, ["start", "one", "two", "three"])).toEqual(["nav lists four, which has no article"]);
    expect(helpNavProblems(FILE, ["start", "one", "two", "three", "four", "five"])).toEqual(["five is not in the nav"]);
    expect(helpNavProblems({ ...FILE, core: [{ key: "c", title: "C", description: "d", pages: ["one", "four"] }] }, ["start", "one", "two", "three", "four"])).toContain("one is listed twice");
  });
});

describe("helpOpenAction", () => {
  it("opens the first concrete path with the article title", () => {
    expect(helpOpenAction("Rooms", ["/rooms", "/admin/rooms"])).toEqual({ label: "Open Rooms", to: "/rooms" });
  });

  it("skips paths with parameters and is null without a usable path", () => {
    expect(helpOpenAction("Projects", ["/projects/:id", "/projects"])).toEqual({ label: "Open Projects", to: "/projects" });
    expect(helpOpenAction("Projects", ["/projects/:id"])).toBeNull();
    expect(helpOpenAction("Getting started", [])).toBeNull();
  });
});

describe("the help nav file", () => {
  it("lists every article exactly once and nothing that does not exist", () => {
    expect(helpNavProblems(HELP_NAV, helpArticles().map((a) => a.slug))).toEqual([]);
  });
});

describe("the help nav file content", () => {
  it("describes every area in one plain sentence", () => {
    for (const s of [...HELP_NAV.sections, ...HELP_NAV.core]) {
      expect(s.description, s.key).toMatch(/^[A-Z].*\.$/);
      expect(s.description).not.toContain("\u2014");
    }
  });

  it("keeps Getting started and Keyboard shortcuts as articles inside Settings and apps", () => {
    const settings = HELP_NAV.sections.find((x) => x.key === "settings")!;
    expect(settings.pages[0]).toBe("getting-started");
    expect(settings.pages).toContain("shortcuts");
  });
});
