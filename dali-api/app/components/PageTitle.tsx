import type { ReactNode } from "react";
import { cn } from "~/lib/cn";

export const PAGE_TITLE_CLASS = "font-os text-[24px] font-bold leading-[30px] text-foreground";

/**
 * A page about one named thing shows its name. A place you go to find things
 * (a list, board, calendar, dashboard, settings or Admin section) passes
 * `hidden`: its name is in the trail, and the h1 is for screen readers.
 */
export function PageTitle({
  children,
  hidden = false,
  className,
  id,
}: {
  children: ReactNode;
  hidden?: boolean;
  className?: string;
  id?: string;
}) {
  return (
    <h1 id={id} className={hidden ? "sr-only" : cn(PAGE_TITLE_CLASS, "min-w-0", className)}>
      {children}
    </h1>
  );
}
