import { describe, expect, it } from "vitest";
import { helpArticlesFor, isHelpPage } from "../page-match";

const article = (slug: string, paths: string[]) => ({ slug, title: slug, paths });

describe("helpArticlesFor", () => {
  const articles = [
    article("getting-started", ["/", "/drive", "/calendar"]),
    article("forms", ["/forms", "/drive"]),
    article("drive", ["/drive", "/drive/templates"]),
    article("tasks", ["/projects/:id/board"]),
    article("projects", ["/projects", "/projects/:id"]),
  ];
  const slugs = (pathname: string) => helpArticlesFor(pathname, articles).map((a) => a.slug);

  it("puts the longest literal match first", () => {
    expect(slugs("/drive/templates")).toEqual(["drive", "forms", "getting-started"]);
    expect(slugs("/projects/p1/board")).toEqual(["tasks", "projects"]);
  });

  it("breaks a tie by where the article lists the path, then by fewer paths", () => {
    expect(slugs("/drive")).toEqual(["drive", "forms", "getting-started"]);
  });

  it("matches whole segments only, and / only on the home page", () => {
    expect(slugs("/drives")).toEqual([]);
    expect(slugs("/")).toEqual(["getting-started"]);
    expect(slugs("/elsewhere")).toEqual([]);
  });
});

describe("isHelpPage", () => {
  it.each([
    ["/help", true],
    ["/help/articles/drive", true],
    ["/docs/building/api-keys", true],
    ["/helpers", false],
    ["/drive", false],
  ])("%s → %s", (path, expected) => {
    expect(isHelpPage(path)).toBe(expected);
  });
});
