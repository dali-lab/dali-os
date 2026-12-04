import type { NavSection, OutlineItem } from "~/docs/model";
import { DocsNav } from "./DocsNav";
import { DocsOutline } from "./DocsOutline";

export function DocsLayout({
  nav,
  outline,
  children,
}: {
  nav: NavSection[];
  outline: OutlineItem[];
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-10 pt-2">
      <DocsNav sections={nav} />
      {children}
      <DocsOutline items={outline} />
    </div>
  );
}
