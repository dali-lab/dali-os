import type { ReactNode } from "react";
import { Link } from "react-router";
import { InfoTip } from "~/components/ui/floating";
import { cn } from "~/lib/cn";

/**
 * The heading of a section. It sits above a card people read, and inside a card
 * they fill in. `link` goes to another page. `actions` holds small grey buttons
 * for things that change data.
 */
export function SectionHeading({
  title,
  id,
  level = 2,
  count,
  hint,
  info,
  link,
  actions,
  className,
}: {
  title: string;
  id?: string;
  level?: 2 | 3;
  count?: number;
  hint?: ReactNode;
  info?: string;
  link?: { label: string; to: string };
  actions?: ReactNode;
  className?: string;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <div className={cn("flex min-h-[28px] flex-wrap items-center justify-between gap-x-4 gap-y-1", className)}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        <Heading id={id} className="text-base font-semibold text-foreground">
          {title}
        </Heading>
        {info && <InfoTip content={info} />}
        {count !== undefined && <span className="text-sm tabular-nums text-muted-foreground">{count}</span>}
        {hint && <span className="text-sm text-muted-foreground">{hint}</span>}
      </div>
      {(link || actions) && (
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          {link && (
            <Link
              to={link.to}
              className="text-sm font-semibold text-os-accent-ink hover:underline touch:inline-flex touch:min-h-[40px] touch:items-center"
            >
              {link.label}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
