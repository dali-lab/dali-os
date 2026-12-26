import { globSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import type { RouteConfigEntry } from "@react-router/dev/routes";
import routes from "~/routes";
import { FEATURE_FLAGS } from "~/lib/feature-flags";
import { STARTER_QUESTIONS_MAX, STARTER_QUESTIONS_MIN } from "~/lib/starter-questions";
import { helpArticles } from "../library.server";
import { ABOUT_ANOTHER_APP, BOLD_NOT_A_LABEL } from "./bold-not-a-label";

function routePaths(entries: RouteConfigEntry[], prefix = ""): string[] {
  return entries.flatMap((r) => {
    const path = r.path ? `${prefix}/${r.path}`.replace(/\/+/g, "/") : prefix;
    return [...(r.path || r.index ? [path || "/"] : []), ...routePaths(r.children ?? [], path)];
  });
}

const PATHS = new Set(routePaths(routes as RouteConfigEntry[]));
const PATTERNS = [...PATHS].map((p) => new RegExp(`^${p.replace(/:[^/]+/g, "[^/]+")}/?$`));
const isPage = (href: string) => PATTERNS.some((re) => re.test(href.split(/[?#]/)[0]));

const articles = helpArticles();
const SLUGS = articles.map((a) => a.slug);
const internalLinks = (body: string) => [...body.matchAll(/\]\((\/[^)\s]*)\)/g)].map((m) => m[1]);

describe("help articles", () => {
  it("all parse, with unique slugs", () => {
    expect(articles.length).toBeGreaterThan(1);
    expect(new Set(articles.map((a) => a.slug)).size).toBe(articles.length);
  });

  it.each(articles.map((a) => [a.slug, a] as const))("%s names real flags, paths and links", (_slug, a) => {
    if (a.flag) expect(FEATURE_FLAGS.map((f) => f.key)).toContain(a.flag);
    for (const path of a.paths) expect(PATHS, `paths: ${path}`).toContain(path);
    for (const href of internalLinks(a.body)) {
      expect(isPage(href), `link: ${href}`).toBe(true);
      const linked = /^\/help\/articles\/([^/?#]+)/.exec(href)?.[1];
      if (linked) expect(SLUGS, `article link: ${href}`).toContain(linked);
      const target = articles.find((t) => t.slug === linked);
      if (target?.flag) expect(target.flag, `links to flagged ${linked}`).toBe(a.flag);
    }
  });

  it.each(articles.map((a) => [a.slug, a] as const))("%s has two or three starter questions", (_slug, a) => {
    expect(a.questions.length).toBeGreaterThanOrEqual(STARTER_QUESTIONS_MIN);
    expect(a.questions.length).toBeLessThanOrEqual(STARTER_QUESTIONS_MAX);
    expect(new Set(a.questions).size).toBe(a.questions.length);
    for (const q of a.questions) {
      expect(q).toMatch(/^[A-Z].*\?$/);
      expect(q).not.toMatch(/—/);
    }
  });

  it.each(articles.map((a) => [a.slug, a] as const))("%s follows the copy rules", (_slug, a) => {
    for (const text of [a.title, a.summary, a.body]) expect(text).not.toMatch(/—/);
    expect(a.summary.length).toBeLessThanOrEqual(200);
    expect(a.title).toMatch(/^[A-Z0-9⌘]/);
    expect(a.body).not.toMatch(/^# /m);
  });

  it("bold only labels that are on screen, so an article never names a button that is gone", () => {
    const source = globSync("app/**/*.{ts,tsx}")
      .filter((f) => !/__tests__|\.test\.|\.server\.|generated|^app\/(help|docs|mcp)\//.test(f))
      .map((f) => readFileSync(f, "utf8"))
      .join("\n")
      .replace(/^\s*(?:import |export .* from |\/\/|\*|\/\*).*$/gm, "")
      .replace(/&apos;|&rsquo;/g, "'")
      .replace(/&amp;/g, "&")
      .replace(/[^\x00-\xff]/g, (c) => (c === "’" ? "'" : "?"));
    const bold = articles
      .filter((a) => !ABOUT_ANOTHER_APP.has(a.slug))
      .flatMap((a) =>
        [...a.body.matchAll(/\*\*([^*]+)\*\*/g)]
          .flatMap(([, text]) => text.replace(/\n/g, " ").split(/\s*>\s*/))
          .map((text) => ({ slug: a.slug, label: text.replace(/[.,:]$/, "").trim() })),
      );
    const onScreen = new Map<string, boolean>();
    for (const { label } of bold)
      if (!onScreen.has(label)) onScreen.set(label, source.includes(label.replace(/[^\x00-\xff]/g, (c) => (c === "’" ? "'" : "?"))));
    const gone = bold.filter(({ slug, label }) => !onScreen.get(label) && !BOLD_NOT_A_LABEL[slug]?.includes(label));
    expect(gone).toEqual([]);
  }, 60_000);
});
