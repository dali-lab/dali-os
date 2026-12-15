import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { NavSection, OutlineItem } from "~/docs/model";
import { Button } from "~/components/ui/Button";
import { Drawer } from "~/components/ui/Drawer";
import { DocsNav, activeNavTitle, type DocsNavExtras } from "./DocsNav";
import { DocsOutline } from "./DocsOutline";

export function DocsLayout({
  nav,
  outline,
  navExtras,
  children,
}: {
  nav: NavSection[];
  outline: OutlineItem[];
  navExtras?: DocsNavExtras;
  children: React.ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const label = navExtras?.label ?? "Help";
  const current = activeNavTitle(nav, navExtras?.links, navExtras?.after);
  return (
    <div className="flex flex-col gap-4 pt-2 md:flex-row md:gap-10">
      <DocsNav sections={nav} {...navExtras} className="hidden w-58 shrink-0 self-start pr-2 md:flex" />
      <div className="md:hidden">
        <Button
          variant="secondary"
          size="md"
          data-testid="docs-mobile-nav"
          aria-haspopup="dialog"
          onClick={() => setMenuOpen(true)}
          className="w-full"
        >
          <span className="min-w-0 flex-1 truncate text-left">{current ?? label}</span>
          <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />
        </Button>
        <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} title={label} width={360} side="left">
          <div
            className="min-h-0 flex-1 overflow-y-auto px-4 pb-6"
            onClick={(e) => {
              if ((e.target as Element).closest("a, [data-docs-search]")) setMenuOpen(false);
            }}
          >
            <DocsNav sections={nav} {...navExtras} className="flex" />
          </div>
        </Drawer>
      </div>
      {children}
      <DocsOutline items={outline} />
    </div>
  );
}
