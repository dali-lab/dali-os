import { describe, expect, it } from "vitest";
import { DOC_NAV, docPages, findDocPage, loadDocPages } from "../library";
import { STARTER_QUESTIONS_MAX, STARTER_QUESTIONS_MIN } from "~/lib/starter-questions";
import { extractHeadings, navProblems } from "../model";

describe("developer docs library", () => {
  it("lists every page in the nav and every nav entry has a page", () => {
    expect(navProblems(DOC_NAV, docPages())).toEqual([]);
  });

  it("gives every page a title and body", () => {
    for (const p of docPages().values()) {
      expect(p.title, p.slug).not.toBe("");
      expect(p.body, p.slug).not.toBe("");
    }
  });

  it("gives every page two or three starter questions for Ask DALI", () => {
    for (const p of docPages().values()) {
      expect(p.questions.length, p.slug).toBeGreaterThanOrEqual(STARTER_QUESTIONS_MIN);
      expect(p.questions.length, p.slug).toBeLessThanOrEqual(STARTER_QUESTIONS_MAX);
      for (const q of p.questions) {
        expect(q, p.slug).toMatch(/\?$/);
        expect(q, p.slug).not.toMatch(/—/);
      }
      expect(new Set(p.questions).size, p.slug).toBe(p.questions.length);
    }
  });

  it("keeps heading ids unique within a page so anchors and the outline resolve", () => {
    for (const p of docPages().values()) {
      const ids = extractHeadings(p.body).map((h) => h.id);
      expect(new Set(ids).size, p.slug).toBe(ids.length);
    }
  });

  it("uses no Mintlify components or MDX syntax", () => {
    for (const p of docPages().values()) {
      expect(p.body, p.slug).not.toMatch(/<(Card|CardGroup|CodeGroup|Warning|Note|Tip)\b|\{\/\*/);
    }
  });

  it("resolves a page by slug and returns null for an unknown one", () => {
    expect(findDocPage("building/webhooks")?.title).toBe("Webhooks");
    expect(findDocPage("index")?.title).toBe("DALI OS developers");
    expect(findDocPage("nope")).toBeNull();
    expect(findDocPage("")).toBeNull();
  });

  it("derives slugs from file paths", () => {
    const loaded = loadDocPages({ "./pages/x/y.md": "---\ntitle: Y\n---\nbody", "./pages/z.md": "---\ntitle: Z\n---\nbody" });
    expect([...loaded.keys()]).toEqual(["x/y", "z"]);
  });
});
