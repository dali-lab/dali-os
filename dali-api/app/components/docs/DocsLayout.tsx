import type { NavSection, OutlineItem } from "~/docs/model";
import { DocsNav, type DocsNavExtras } from "./DocsNav";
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
  return (
    <div className="flex gap-10 pt-2">
      <DocsNav sections={nav} {...navExtras} />
      {children}
      <DocsOutline items={outline} />
    </div>
  );
}
