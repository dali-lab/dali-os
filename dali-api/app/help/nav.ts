import nav from "./nav.json";
import type { NavLink, NavSection } from "~/docs/model";

export type HelpNavSection = { key: string; title: string; description: string; pages: string[] };
export type HelpNavFile = { sections: HelpNavSection[]; core: HelpNavSection[] };
export type HelpNavEntry = { slug: string; title: string; url: string };
export type HelpNavModel = { links: NavLink[]; sections: NavSection[]; core: NavSection[]; developer: NavSection[] };

export const HELP_NAV: HelpNavFile = nav;
export const HELP_ROOT = "/help";
export const HELP_OVERVIEW_SLUG = "overview";

const allSections = (file: HelpNavFile) => [...file.sections, ...file.core];

export function buildHelpNav(
  file: HelpNavFile,
  visible: readonly HelpNavEntry[],
  activeSlug: string | null,
  developer: NavSection[] = [],
  { core = true }: { core?: boolean } = {},
): HelpNavModel {
  const bySlug = new Map(visible.map((a) => [a.slug, a]));
  const link = (slug: string): NavLink | null => {
    const a = bySlug.get(slug);
    return a ? { slug, title: a.title, href: a.url, active: slug === activeSlug } : null;
  };
  const toSections = (sections: HelpNavSection[]): NavSection[] =>
    sections.flatMap((s) => {
      const pages = s.pages.map(link).filter((p): p is NavLink => p !== null);
      return pages.length
        ? [
            {
              key: s.key,
              title: s.title,
              description: s.description,
              open: pages.some((p) => p.active),
              groups: [{ title: "", pages }],
            },
          ]
        : [];
    });
  const overview: NavLink = {
    slug: HELP_OVERVIEW_SLUG,
    title: "Overview",
    href: HELP_ROOT,
    active: activeSlug === HELP_OVERVIEW_SLUG,
  };
  return {
    links: visible.length > 0 ? [overview] : [],
    sections: toSections(core ? file.sections : allSections(file)),
    core: core ? toSections(file.core) : [],
    developer,
  };
}

export function locateHelpArticle(file: HelpNavFile, slug: string): string | null {
  return allSections(file).find((s) => s.pages.includes(slug))?.title ?? null;
}

export function helpNavProblems(file: HelpNavFile, slugs: readonly string[]): string[] {
  const listed = allSections(file).flatMap((s) => s.pages);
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
