import { useState } from "react";
import { Link } from "react-router";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { OPEN_SEARCH_EVENT } from "~/lib/open-search";
import { cn } from "~/lib/cn";
import type { NavLink, NavSection } from "~/docs/model";

function PageLink({ page }: { page: NavLink }) {
  return (
    <Link
      to={page.href}
      aria-current={page.active ? "page" : undefined}
      className={cn(
        "rounded-lg px-2.5 py-1.5 text-sm",
        page.active ? "bg-os-hover-strong font-medium text-foreground" : "text-muted-foreground hover:bg-os-hover hover:text-foreground",
      )}
    >
      {page.title}
    </Link>
  );
}

function Section({ section }: { section: NavSection }) {
  const [open, setOpen] = useState(section.open);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm font-semibold text-foreground hover:bg-os-hover"
      >
        <Chevron size={14} aria-hidden className="shrink-0 text-muted-foreground" />
        {section.title}
      </button>
      {open ? (
        <div className="flex flex-col gap-3.5 pb-1.5 pl-4 pt-1">
          {section.groups.map((group) => (
            <div key={group.title} className="flex flex-col gap-px">
              {group.title ? (
                <div className="px-2.5 pb-1.5 text-xs font-bold uppercase tracking-[0.08em] text-os-muted">
                  {group.title}
                </div>
              ) : null}
              {group.pages.map((page) => (
                <PageLink key={page.slug} page={page} />
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export type DocsNavGroup = { heading: string; sections: NavSection[] };

export type DocsNavExtras = {
  label?: string;
  links?: NavLink[];
  after?: DocsNavGroup[];
};

function SearchRow() {
  return (
    <button
      type="button"
      data-docs-search
      onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT))}
      className="mb-1.5 flex items-center gap-2 rounded-lg border border-border px-2.5 py-1.5 text-left text-sm text-muted-foreground hover:bg-os-hover hover:text-foreground"
    >
      <Search  aria-hidden className="size-icon-sm shrink-0" />
      <span className="flex-1">Search help</span>
      <kbd className="text-xs text-os-muted">⌘K</kbd>
    </button>
  );
}

export function activeNavTitle(sections: NavSection[], links: NavLink[] = [], after: DocsNavGroup[] = []): string | null {
  const pages = [
    ...links,
    ...[...sections, ...after.flatMap((g) => g.sections)].flatMap((s) => s.groups.flatMap((g) => g.pages)),
  ];
  return pages.find((p) => p.active)?.title ?? null;
}

export function DocsNav({
  sections,
  label = "Help",
  links = [],
  after = [],
  className = "flex w-58 shrink-0 self-start pr-2",
}: { sections: NavSection[]; className?: string } & DocsNavExtras) {
  return (
    <nav aria-label={label} className={cn("flex-col gap-1.5", className)}>
      <SearchRow />
      {links.length > 0 ? (
        <div className="flex flex-col gap-px">
          {links.map((link) => (
            <PageLink key={link.slug} page={link} />
          ))}
        </div>
      ) : null}
      {sections.map((section) => (
        <Section key={section.key} section={section} />
      ))}
      {after
        .filter((group) => group.sections.length > 0)
        .map((group) => (
          <div key={group.heading} className="flex flex-col gap-1.5">
            <hr className="mx-2.5 my-2 border-border" />
            <div className="px-2.5 text-xs font-bold uppercase tracking-[0.08em] text-os-muted">{group.heading}</div>
            {group.sections.map((section) => (
              <Section key={section.key} section={section} />
            ))}
          </div>
        ))}
    </nav>
  );
}
