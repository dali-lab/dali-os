export type AskPageContext = { path: string; articleSlug: string | null; title: string | null };

const PATH_MAX = 300;
const TITLE_MAX = 120;
const SLUG = /^(docs\/)?[a-z0-9][a-z0-9/-]*$/;
const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) || null : null;

export function parseAskPage(value: unknown): AskPageContext | null {
  if (!value || typeof value !== "object") return null;
  const p = value as Record<string, unknown>;
  const path = clean(p.path, PATH_MAX);
  if (!path?.startsWith("/") || path.startsWith("//")) return null;
  const slug = clean(p.articleSlug, 120);
  return { path, articleSlug: slug && SLUG.test(slug) ? slug : null, title: clean(p.title, TITLE_MAX) };
}
