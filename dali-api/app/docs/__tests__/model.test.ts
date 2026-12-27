import { describe, expect, it } from "vitest";
import {
  buildNavModel,
  DocFormatError,
  extractHeadings,
  extractOutline,
  headingId,
  locateDoc,
  navProblems,
  parseDocPage,
  rewriteDocLink,
  type DocNavFile,
} from "../model";

const page = (slug: string, title = slug) => parseDocPage(slug, `---\ntitle: "${title}"\n---\nBody`);
const pages = new Map([page("a/one", "One"), page("a/two", "Two"), page("b/three", "Three")].map((p) => [p.slug, p]));
const nav: DocNavFile = {
  sections: [
    { key: "a", title: "Section A", groups: [{ title: "First", pages: ["a/one"] }, { title: "Second", pages: ["a/two"] }] },
    { key: "b", title: "Section B", groups: [{ title: "Third", pages: ["b/three"] }] },
  ],
};

describe("parseDocPage", () => {
  it("reads quoted and bare header values and trims the body", () => {
    expect(parseDocPage("x", '---\ntitle: "Hi: there"\ndescription: Plain words\n---\n\n# Body\n')).toEqual({
      slug: "x",
      title: "Hi: there",
      description: "Plain words",
      questions: [],
      body: "# Body",
    });
  });

  it("reads questions as a JSON list and defaults to none", () => {
    const withQuestions = '---\ntitle: "X"\nquestions: ["How do I start, exactly?", "What\'s next?"]\n---\nBody';
    expect(parseDocPage("x", withQuestions).questions).toEqual(["How do I start, exactly?", "What's next?"]);
    expect(parseDocPage("x", '---\ntitle: "X"\n---\nBody').questions).toEqual([]);
  });

  it("rejects questions that are not a list of strings", () => {
    expect(() => parseDocPage("x", '---\ntitle: "X"\nquestions: nope\n---\nBody')).toThrow(DocFormatError);
    expect(() => parseDocPage("x", '---\ntitle: "X"\nquestions: [""]\n---\nBody')).toThrow("questions must be");
  });

  it("rejects a page without a header or title", () => {
    expect(() => parseDocPage("x", "no header")).toThrow(DocFormatError);
    expect(() => parseDocPage("x", "---\ndescription: d\n---\nbody")).toThrow("missing title");
    expect(() => parseDocPage("x", "---\nnonsense\n---\nbody")).toThrow("can't read header line");
  });
});

describe("headings and outline", () => {
  const body = ["Intro", "## What gets delivered", "text", "```md", "## Not a heading", "```", "### A `code` step", "## Verify [the signature](/x)"].join("\n");

  it("collects h2 and h3 outside fenced blocks with plain text and ids", () => {
    expect(extractHeadings(body)).toEqual([
      { level: 2, text: "What gets delivered", id: "what-gets-delivered" },
      { level: 3, text: "A code step", id: "a-code-step" },
      { level: 2, text: "Verify the signature", id: "verify-the-signature" },
    ]);
  });

  it("outlines only the h2s", () => {
    expect(extractOutline(body).map((o) => o.text)).toEqual(["What gets delivered", "Verify the signature"]);
  });

  it("makes ids from words only", () => {
    expect(headingId("Retries and auto-off")).toBe("retries-and-auto-off");
    expect(headingId("list_my_tasks")).toBe("listmytasks");
  });
});

describe("change labels", () => {
  const body = "## December 2026\n\n### Added\n\n- x\n\n### Changed\n\n- y\n\n## November 2026\n\n### Added\n\n- z\n\n### A real subhead\n";

  it("leaves Added and Changed subheads out of headings, so repeated labels share no id", () => {
    expect(extractHeadings(body).map((h) => h.text)).toEqual(["December 2026", "November 2026", "A real subhead"]);
  });

  it("outlines only the months", () => {
    expect(extractOutline(body).map((o) => o.text)).toEqual(["December 2026", "November 2026"]);
  });
});

describe("rewriteDocLink", () => {
  const slugs = new Set(["building/webhooks", "changelog"]);

  it("moves links to docs pages under /docs and keeps anchors and queries", () => {
    expect(rewriteDocLink("/building/webhooks", slugs)).toBe("/docs/building/webhooks");
    expect(rewriteDocLink("/building/webhooks#headers", slugs)).toBe("/docs/building/webhooks#headers");
    expect(rewriteDocLink("/changelog?x=1", slugs)).toBe("/docs/changelog?x=1");
  });

  it("leaves other app links, external links and anchors alone", () => {
    expect(rewriteDocLink("/projects/1", slugs)).toBe("/projects/1");
    expect(rewriteDocLink("https://example.com/building/webhooks", slugs)).toBe("https://example.com/building/webhooks");
    expect(rewriteDocLink("#top", slugs)).toBe("#top");
    expect(rewriteDocLink("//cdn.example/changelog", slugs)).toBe("//cdn.example/changelog");
    expect(rewriteDocLink(undefined, slugs)).toBeUndefined();
  });
});

describe("nav model", () => {
  it("opens only the section holding the current page and marks the page", () => {
    const model = buildNavModel(nav, pages, "a/two");
    expect(model.map((s) => [s.key, s.open])).toEqual([
      ["a", true],
      ["b", false],
    ]);
    expect(model[0]!.groups.map((g) => g.title)).toEqual(["First", "Second"]);
    expect(model[0]!.groups.flatMap((g) => g.pages).map((p) => [p.title, p.href, p.active])).toEqual([
      ["One", "/docs/a/one", false],
      ["Two", "/docs/a/two", true],
    ]);
  });

  it("opens nothing for a page outside the nav", () => {
    expect(buildNavModel(nav, pages, "zzz").some((s) => s.open)).toBe(false);
  });

  it("finds a page's section and group", () => {
    expect(locateDoc(nav, "b/three")).toEqual({ section: "Section B", group: "Third" });
    expect(locateDoc(nav, "zzz")).toBeNull();
  });

  it("reports pages missing from the nav, nav entries without pages and duplicates", () => {
    expect(navProblems(nav, pages)).toEqual([]);
    const broken: DocNavFile = { sections: [{ key: "a", title: "A", groups: [{ title: "G", pages: ["a/one", "a/one", "gone"] }] }] };
    expect(navProblems(broken, pages)).toEqual([
      "nav lists gone, which has no page",
      "a/two is not in the nav",
      "b/three is not in the nav",
      "a/one is listed twice",
    ]);
  });
});
