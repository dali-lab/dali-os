import type { ReactNode } from "react";
import { useLocation } from "react-router";
import type { LucideIcon } from "lucide-react";
import { Tabs } from "~/components/ui/Tabs";

// A section page's head: title, one line of explanation, and the row of tabs
// that switches between its tools. The breadcrumb above it comes from the
// route's `handle`, so the header doesn't draw one.

export function OsPageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className={description || actions ? "flex flex-wrap items-end justify-between gap-4" : "sr-only"}>
      <div className="min-w-0">
        <h1 className="sr-only">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-os-grey">{description}</p>}
      </div>
      {actions}
    </header>
  );
}

export type OsTab = { key: string; label: string; to: string; icon: LucideIcon };

/** Tabs that are routes. The open one is whichever holds the current path. */
export function OsTabStrip({ label, tabs, prefetch }: { label: string; tabs: OsTab[]; prefetch?: "intent" }) {
  const { pathname } = useLocation();
  return (
    <Tabs
      label={label}
      prefetch={prefetch}
      items={tabs.map((t) => ({
        label: t.label,
        icon: t.icon,
        href: t.to,
        active: pathname === t.to || pathname.startsWith(`${t.to}/`),
      }))}
    />
  );
}

/** The header and tab strip together, spaced as the design stacks them. */
export function OsSectionHead({
  title,
  description,
  actions,
  tabsLabel,
  tabs,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  tabsLabel: string;
  tabs: OsTab[];
}) {
  return (
    <div className="flex flex-col gap-6">
      <OsPageHeader title={title} description={description} actions={actions} />
      <OsTabStrip label={tabsLabel} tabs={tabs} />
    </div>
  );
}
