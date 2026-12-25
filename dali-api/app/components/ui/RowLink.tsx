import type { ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "~/lib/cn";

/** For a `tr` that holds a `RowLink`: the transform keeps the link's hit area inside the row. */
export const LINKED_ROW_CLASS = "group relative [transform:translate(0)]";

const HIT =
  "flex min-w-0 items-center gap-3 text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-os-accent-ink";

/** The name in a table row, which makes the whole row open it: `to` for a page, `onClick` for a dialog or panel. */
export function RowLink({
  className,
  children,
  ...rest
}: { className?: string; children: ReactNode } & ({ to: string } | { onClick: () => void })) {
  return "to" in rest ? (
    <Link to={rest.to} className={cn(HIT, className)}>
      {children}
    </Link>
  ) : (
    <button type="button" onClick={rest.onClick} className={cn(HIT, className)}>
      {children}
    </button>
  );
}
