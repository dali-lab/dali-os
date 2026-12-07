import { describe, it, expect } from "vitest";
import {
  matchScore,
  bestScore,
  rankResults,
  buildUrl,
  computeHiringVisibility,
  pageKindLabel,
  PER_CATEGORY_CAP,
  searchPageKind,
  type Rankable,
} from "~/lib/search";

describe("matchScore", () => {
  it("ranks exact > prefix > word-start > substring", () => {
    expect(matchScore("Alex", "alex")).toBe(0);
    expect(matchScore("Alexander", "alex")).toBe(1);
    expect(matchScore("Jordan Alexander", "alex")).toBe(2);
    expect(matchScore("Malex", "alex")).toBe(3);
  });

  it("is case- and whitespace-insensitive", () => {
    expect(matchScore("  PROJECT Zero ", "project")).toBe(1);
  });

  it("ranks every query word found out of order below a substring", () => {
    expect(matchScore("Ada Lovelace", "lovelace ada")).toBe(4);
    expect(matchScore("Ada Lovelace", "ada byron")).toBeNull();
  });

  it("treats punctuation as a word boundary", () => {
    expect(matchScore("UI/UX Lead", "ux")).toBe(2);
    expect(matchScore("Design + Staff 26F", "staff")).toBe(2);
    expect(matchScore("Ada, Lovelace", "lovelace")).toBe(2);
    expect(matchScore("Alpha-beta", "beta")).toBe(2);
  });

  it("matches every word across punctuation and word order", () => {
    expect(matchScore("Design + Staff 26F", "staff design")).toBe(4);
    expect(matchScore("UI/UX Lead / Staff Meetings", "ui ux")).toBe(4);
    expect(matchScore("Domain UI/UX Design", "ui/ux design")).toBe(3);
    expect(matchScore("UI Lead", "ui ux")).toBeNull();
  });

  it("returns null for no match or empty query", () => {
    expect(matchScore("Alex", "bob")).toBeNull();
    expect(matchScore("Alex", "")).toBeNull();
    expect(matchScore("", "alex")).toBeNull();
  });
});

describe("bestScore", () => {
  it("takes the best score across fields (e.g. name vs email)", () => {
    // name is a substring match (3), email is a prefix match (1) → best is 1.
    expect(bestScore(["Sam Malex", "alex@dali.dev"], "alex")).toBe(1);
  });

  it("returns null when no field matches", () => {
    expect(bestScore(["Sam", "sam@dali.dev"], "zzz")).toBeNull();
  });
});

describe("rankResults", () => {
  const mk = (title: string): Rankable => ({
    result: { type: "project", id: title, title, url: buildUrl.project(title) },
    text: [title],
  });

  it("orders by score then alphabetically, dropping non-matches", () => {
    const out = rankResults([mk("Zeta Query"), mk("Query"), mk("Query Tools"), mk("Nope")], "query");
    expect(out.map((r) => r.title)).toEqual(["Query", "Query Tools", "Zeta Query"]);
  });

  it("ranks a secondary-field match below any primary match, whatever its tier", () => {
    const withSecondary = (title: string, secondary: string[]): Rankable => ({ ...mk(title), secondary });
    const out = rankResults(
      [withSecondary("Atlas", ["design system"]), withSecondary("Zed design lab", []), withSecondary("Undesigned", [])],
      "design",
    );
    expect(out.map((r) => r.title)).toEqual(["Zed design lab", "Undesigned", "Atlas"]);
  });

  it("orders secondary-only matches by their own tier", () => {
    const e = (title: string, secondary: string): Rankable => ({ ...mk(title), secondary: [secondary] });
    const out = rankResults([e("A", "xdesign"), e("B", "design")], "design");
    expect(out.map((r) => r.title)).toEqual(["B", "A"]);
  });

  it("breaks score ties by most recent first, then title", () => {
    const at = (title: string, recency?: Date): Rankable => ({ ...mk(title), recency });
    const out = rankResults(
      [at("Query b", new Date(1)), at("Query c", new Date(5)), at("Query a", new Date(1)), at("Query none")],
      "query",
    );
    expect(out.map((r) => r.title)).toEqual(["Query c", "Query a", "Query b", "Query none"]);
  });

  it("lets a better score beat a newer item", () => {
    const at = (title: string, recency: Date): Rankable => ({ ...mk(title), recency });
    const out = rankResults([at("Old Query", new Date(9)), at("Query", new Date(1))], "query");
    expect(out.map((r) => r.title)).toEqual(["Query", "Old Query"]);
  });

  it("caps each category at PER_CATEGORY_CAP", () => {
    const many = Array.from({ length: PER_CATEGORY_CAP + 3 }, (_, i) => mk(`Query ${i}`));
    expect(rankResults(many, "query")).toHaveLength(PER_CATEGORY_CAP);
  });
});

describe("buildUrl (route-param gotchas)", () => {
  it("maps each type to its canonical detail URL", () => {
    expect(buildUrl.person("u1")).toBe("/members/u1");
    expect(buildUrl.project("p1")).toBe("/projects/p1");
    expect(buildUrl.education("o1")).toBe("/education/o1");
    expect(buildUrl.partner("g1")).toBe("/core/partners/orgs/g1");
    expect(buildUrl.partnerContact("ct1")).toBe("/core/partners/contacts/ct1");
    expect(buildUrl.document("d1")).toBe("/documents/d1");
    expect(buildUrl.application("da1")).toBe("/hiring/applications/da1");
    expect(buildUrl.form("f1")).toBe("/forms/edit/f1");
    expect(buildUrl.challenge("c1")).toBe("/hiring/challenges/c1");
    expect(buildUrl.rubric("r1")).toBe("/hiring/rubrics/r1");
    expect(buildUrl.confidentialityAgreement("a1")).toBe("/hiring/confidentiality-agreements/a1");
    expect(buildUrl.partnerApplication("pa1")).toBe("/core/partners/applications/pa1");
    expect(buildUrl.cycle("cy1")).toBe("/hiring/lead/cycle/cy1");
  });

  it("opens a guide as a ?doc=1 overlay on its host route, keyed by pageKey", () => {
    expect(buildUrl.guide("calendar")).toBe("/calendar?doc=1");
    // A host route that already carries a query gets doc appended, not a 2nd `?`.
    expect(buildUrl.guide("drive.mine")).toBe("/drive?scope=mine&doc=1");
    // Unknown key falls back home rather than to a dead URL.
    expect(buildUrl.guide("nope")).toBe("/?doc=1");
  });

  it("maps a help article and a developer doc to their pages", () => {
    expect(buildUrl.helpArticle("getting-started")).toBe("/help/articles/getting-started");
    expect(buildUrl.devDoc("building/webhooks")).toBe("/docs/building/webhooks");
    expect(buildUrl.resources("h1")).toBe("/resources/h1");
  });
});

describe("computeHiringVisibility (leak-proofing)", () => {
  const rows = [
    { applicationCycleId: "c1", domainId: "d1" },
    { applicationCycleId: "c1", domainId: "d2" },
  ];

  it("Core sees everything", () => {
    expect(computeHiringVisibility(true, [])).toEqual({ all: true });
  });

  it("a reviewer sees only their assigned (cycle, domain) pairs", () => {
    expect(computeHiringVisibility(false, rows)).toEqual({ all: false, pairs: rows });
  });

  it("a non-Core user with no reviewer rows sees nothing", () => {
    expect(computeHiringVisibility(false, [])).toEqual({ all: false, pairs: [] });
  });
});

describe("searchPageKind", () => {
  it.each(["Folder", "Whiteboard", "Notebook"])("keeps %s, which has its own Drive glyph", (kind) => {
    expect(searchPageKind(kind)).toBe(kind);
  });

  it.each(["FreeForm", "Structured", "Form", "Shortcut", "", null, undefined])(
    "drops %s, which reads as a document",
    (kind) => {
      expect(searchPageKind(kind)).toBeUndefined();
    },
  );
});

describe("pageKindLabel", () => {
  it("names each non-document kind and falls back to Document", () => {
    expect(pageKindLabel("Folder")).toBe("Folder");
    expect(pageKindLabel("Whiteboard")).toBe("Whiteboard");
    expect(pageKindLabel("Notebook")).toBe("Notebook");
    expect(pageKindLabel(undefined)).toBe("Document");
  });
});
