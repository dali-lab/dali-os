import type { ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "~/lib/cn";

/** For a `tr` that holds a `RowLink`: the transform keeps the link's hit area inside the row. */
export const LINKED_ROW_CLASS = "group relative [transform:translate(0)]";

/** The name in a table row, which makes the whole row open it. */
export function RowLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className={cn(
        "flex min-w-0 items-center gap-3 after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-os-accent-ink",
        className,
      )}
    >
      {children}
    </Link>
  );
}
