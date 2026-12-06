import { useState } from "react";
import { Link } from "react-router";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "~/lib/cn";
import type { NavLink, NavSection } from "~/docs/model";

function PageLink({ page }: { page: NavLink }) {
  return (
    <Link
      to={page.href}
      aria-current={page.active ? "page" : undefined}
      className={cn(
        "rounded-lg px-2.5 py-1.5 text-sm",
        page.active ? "bg-os-hover-strong font-medium text-foreground" : "text-os-grey hover:bg-os-hover hover:text-os-fg",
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
        className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm font-semibold text-os-fg hover:bg-os-hover"
      >
        <Chevron size={14} aria-hidden className="shrink-0 text-os-grey" />
        {section.title}
      </button>
      {open ? (
        <div className="flex flex-col gap-3.5 pb-1.5 pl-4 pt-1">
          {section.groups.map((group) => (
            <div key={group.title} className="flex flex-col gap-px">
              {group.title ? (
                <div className="px-2.5 pb-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-os-muted">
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

export type DocsNavExtras = {
  label?: string;
  links?: NavLink[];
  after?: { heading: string; sections: NavSection[] };
};

export function activeNavTitle(sections: NavSection[], links: NavLink[] = [], after?: DocsNavExtras["after"]): string | null {
  const pages = [
    ...links,
    ...[...sections, ...(after?.sections ?? [])].flatMap((s) => s.groups.flatMap((g) => g.pages)),
  ];
  return pages.find((p) => p.active)?.title ?? null;
}

export function DocsNav({
  sections,
  label = "Developer docs",
  links = [],
  after,
  className = "flex w-58 shrink-0 self-start pr-2",
}: { sections: NavSection[]; className?: string } & DocsNavExtras) {
  return (
    <nav aria-label={label} className={cn("flex-col gap-1.5", className)}>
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
      {after && after.sections.length > 0 ? (
        <>
          <hr className="mx-2.5 my-2 border-os-container" />
          <div className="px-2.5 text-[11px] font-bold uppercase tracking-[0.08em] text-os-muted">{after.heading}</div>
          {after.sections.map((section) => (
            <Section key={section.key} section={section} />
          ))}
        </>
      ) : null}
    </nav>
  );
}
