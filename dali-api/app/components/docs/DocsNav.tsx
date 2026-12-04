import { useState } from "react";
import { Link } from "react-router";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "~/lib/cn";
import type { NavSection } from "~/docs/model";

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
              <div className="px-2.5 pb-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-os-muted">
                {group.title}
              </div>
              {group.pages.map((page) => (
                <Link
                  key={page.slug}
                  to={page.href}
                  aria-current={page.active ? "page" : undefined}
                  className={cn(
                    "rounded-lg px-2.5 py-1.5 text-sm",
                    page.active
                      ? "bg-os-accent-fill font-semibold text-os-accent-label"
                      : "text-os-grey hover:bg-os-hover hover:text-os-fg",
                  )}
                >
                  {page.title}
                </Link>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function DocsNav({ sections }: { sections: NavSection[] }) {
  return (
    <nav aria-label="Developer docs" className="flex w-58 shrink-0 flex-col gap-1.5 self-start pr-2">
      {sections.map((section) => (
        <Section key={section.key} section={section} />
      ))}
    </nav>
  );
}
