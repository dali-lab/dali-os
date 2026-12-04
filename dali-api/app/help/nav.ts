import nav from "./nav.json";
import type { NavLink, NavSection } from "~/docs/model";

export type HelpNavSection = { key: string; title: string; pages: string[] };
export type HelpNavFile = { top: string[]; sections: HelpNavSection[]; core: HelpNavSection[] };
export type HelpNavEntry = { slug: string; title: string; url: string };
export type HelpNavModel = { links: NavLink[]; sections: NavSection[]; core: NavSection[] };

export const HELP_NAV: HelpNavFile = nav;
export const HELP_ROOT = "/help";

const allSections = (file: HelpNavFile) => [...file.sections, ...file.core];

export function buildHelpNav(file: HelpNavFile, visible: readonly HelpNavEntry[], activeSlug: string | null): HelpNavModel {
  const bySlug = new Map(visible.map((a) => [a.slug, a]));
  const link = (slug: string): NavLink | null => {
    const a = bySlug.get(slug);
    return a ? { slug, title: a.title, href: a.url, active: slug === activeSlug } : null;
  };
  const toSections = (sections: HelpNavSection[]): NavSection[] =>
    sections.flatMap((s) => {
      const pages = s.pages.map(link).filter((p): p is NavLink => p !== null);
      return pages.length
        ? [{ key: s.key, title: s.title, open: pages.some((p) => p.active), groups: [{ title: "", pages }] }]
        : [];
    });
  return {
    links: file.top.map(link).filter((p): p is NavLink => p !== null),
    sections: toSections(file.sections),
    core: toSections(file.core),
  };
}

export function locateHelpArticle(file: HelpNavFile, slug: string): string | null {
  return allSections(file).find((s) => s.pages.includes(slug))?.title ?? null;
}

export function helpNavProblems(file: HelpNavFile, slugs: readonly string[]): string[] {
  const listed = [...file.top, ...allSections(file).flatMap((s) => s.pages)];
  return [
    ...listed.filter((s) => !slugs.includes(s)).map((s) => `nav lists ${s}, which has no article`),
    ...slugs.filter((s) => !listed.includes(s)).map((s) => `${s} is not in the nav`),
    ...listed.filter((s, i) => listed.indexOf(s) !== i).map((s) => `${s} is listed twice`),
  ];
}

export function helpOpenAction(title: string, paths: readonly string[]): { label: string; to: string } | null {
  const to = paths.find((p) => p.startsWith("/") && !p.includes(":"));
  return to ? { label: `Open ${title}`, to } : null;
}
