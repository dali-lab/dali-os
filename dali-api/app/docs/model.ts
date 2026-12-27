import { parseQuestionList } from "~/lib/starter-questions";

export type DocPage = { slug: string; title: string; description: string; questions: string[]; body: string };

export type DocNavFile = {
  sections: { key: string; title: string; groups: { title: string; pages: string[] }[] }[];
};

export type NavLink = { slug: string; title: string; href: string; active: boolean };
export type NavGroup = { title: string; pages: NavLink[] };
export type NavSection = { key: string; title: string; description?: string; open: boolean; groups: NavGroup[] };
export type OutlineItem = { id: string; text: string };
export type DocHeading = OutlineItem & { level: number };

export class DocFormatError extends Error {}

export const DOCS_ROOT = "/docs";
export const DOCS_HOME_SLUG = "building/overview";
export const docHref = (slug: string) => `${DOCS_ROOT}/${slug}`;

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n?/;

function unquote(v: string): string {
  const t = v.trim();
  if (t.startsWith('"') && t.endsWith('"')) return JSON.parse(t) as string;
  return /^'.*'$/.test(t) ? t.slice(1, -1) : t;
}

export function parseDocPage(slug: string, raw: string): DocPage {
  const text = raw.replace(/\r\n/g, "\n");
  const match = FRONTMATTER.exec(text);
  if (!match) throw new DocFormatError(`${slug}: missing the --- header`);
  const fields = new Map<string, string>();
  let questionsRaw: string | undefined;
  for (const line of match[1].split("\n")) {
    const colon = line.indexOf(":");
    if (colon < 1) throw new DocFormatError(`${slug}: can't read header line "${line}"`);
    const key = line.slice(0, colon).trim();
    if (key === "questions") questionsRaw = line.slice(colon + 1);
    else fields.set(key, unquote(line.slice(colon + 1)));
  }
  const questions = parseQuestionList(questionsRaw);
  if (!questions) throw new DocFormatError(`${slug}: questions must be a JSON list of strings`);
  const title = fields.get("title");
  if (!title) throw new DocFormatError(`${slug}: missing title`);
  return { slug, title, description: fields.get("description") ?? "", questions, body: text.slice(match[0].length).trim() };
}

export function plainHeadingText(markdown: string): string {
  return markdown
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_]/g, "")
    .trim();
}

export function headingId(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

const CHANGE_LABELS = new Set(["Added", "Changed", "Removed", "Fixed"]);

export const isChangeLabel = (text: string) => CHANGE_LABELS.has(text);

export function extractHeadings(body: string): DocHeading[] {
  const out: DocHeading[] = [];
  let fence: string | null = null;
  for (const line of body.split("\n")) {
    const f = /^(```+|~~~+)/.exec(line);
    if (f) {
      if (fence === null) fence = f[1];
      else if (line.startsWith(fence)) fence = null;
      continue;
    }
    if (fence) continue;
    const h = /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) {
      const text = plainHeadingText(h[2]);
      if (h[1].length === 3 && isChangeLabel(text)) continue;
      out.push({ level: h[1].length, text, id: headingId(text) });
    }
  }
  return out;
}

export const extractOutline = (body: string): OutlineItem[] =>
  extractHeadings(body)
    .filter((h) => h.level === 2)
    .map(({ id, text }) => ({ id, text }));

export function rewriteDocLink(href: string | undefined, slugs: ReadonlySet<string>): string | undefined {
  if (!href?.startsWith("/") || href.startsWith("//")) return href;
  const cut = href.search(/[?#]/);
  const path = (cut === -1 ? href : href.slice(0, cut)).replace(/^\/|\/$/g, "");
  if (!slugs.has(path)) return href;
  return docHref(path) + (cut === -1 ? "" : href.slice(cut));
}

export function buildNavModel(nav: DocNavFile, pages: ReadonlyMap<string, DocPage>, activeSlug: string): NavSection[] {
  return nav.sections.map((section) => ({
    key: section.key,
    title: section.title,
    open: section.groups.some((g) => g.pages.includes(activeSlug)),
    groups: section.groups.map((g) => ({
      title: g.title,
      pages: g.pages.map((slug) => ({
        slug,
        title: pages.get(slug)?.title ?? slug,
        href: docHref(slug),
        active: slug === activeSlug,
      })),
    })),
  }));
}

export function locateDoc(nav: DocNavFile, slug: string): { section: string; group: string } | null {
  for (const section of nav.sections) {
    const group = section.groups.find((g) => g.pages.includes(slug));
    if (group) return { section: section.title, group: group.title };
  }
  return null;
}

export function navProblems(nav: DocNavFile, pages: ReadonlyMap<string, DocPage>): string[] {
  const listed = nav.sections.flatMap((s) => s.groups.flatMap((g) => g.pages));
  return [
    ...listed.filter((s) => !pages.has(s)).map((s) => `nav lists ${s}, which has no page`),
    ...[...pages.keys()].filter((s) => !listed.includes(s)).map((s) => `${s} is not in the nav`),
    ...listed.filter((s, i) => listed.indexOf(s) !== i).map((s) => `${s} is listed twice`),
  ];
}
