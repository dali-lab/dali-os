import type { ReactNode } from "react";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";

export const PROFILE_CARD = "overflow-hidden rounded-os-card border border-border bg-card";

/** The one line a profile card shows when it has nothing in it. */
export function NoneYet({ inline = false }: { inline?: boolean }) {
  if (inline) return <span className="text-muted-foreground">None yet</span>;
  return <p className="py-2 text-sm text-muted-foreground">None yet</p>;
}

export function CardHeader({ title, trailing }: { title: string; trailing?: ReactNode }) {
  const { sectionTitle } = useOsChrome();
  return (
    <div className="flex min-h-7 items-center gap-3 px-5 pt-5 pb-1">
      <h3 className={cn(sectionTitle, "flex-1")}>{title}</h3>
      {trailing && <div className="shrink-0">{trailing}</div>}
    </div>
  );
}
