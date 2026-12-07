import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import type { RouteConfigEntry } from "@react-router/dev/routes";
import routes from "~/routes";
import { helpArticles } from "../library.server";
import { helpArticlesFor, isHelpPage } from "../page-match";

function appPages(entries: RouteConfigEntry[], prefix = ""): string[] {
  return entries.flatMap((r) => {
    const path = r.path ? `${prefix}/${r.path}`.replace(/\/+/g, "/") : prefix;
    const page = (r.path || r.index) && r.file.endsWith(".tsx") ? [path || "/"] : [];
    return [...page, ...appPages(r.children ?? [], path)];
  });
}

const shell = (routes as RouteConfigEntry[]).find((r) => r.file === "routes/layout.tsx")!;
const PAGES = [...new Set(appPages(shell.children ?? []))].filter((p) => !isHelpPage(p)).sort();

// Pages no article describes yet. Write or extend an article to cover a page,
// then remove it here; a new page needs an article's `paths` to cover it.
const KNOWN_GAPS = [
  "/currently",
  "/feedback",
  "/fellowship/:cycleId?",
  "/onboarding",
  "/release-notes",
  "/release-notes/:id",
  "/whiteboard/:pageId",
];

describe("help coverage", () => {
  it("finds the app's pages", () => {
    expect(PAGES.length).toBeGreaterThan(50);
    expect(PAGES).toContain("/drive");
  });

  it("covers every page with an article, apart from the known gaps", () => {
    const uncovered = PAGES.filter((p) => helpArticlesFor(p.replace(/[?*]/g, ""), helpArticles()).length === 0);
    expect(uncovered).toEqual(KNOWN_GAPS);
  });
});
