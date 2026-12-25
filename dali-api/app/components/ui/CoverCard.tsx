import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "~/lib/cn";

/**
 * The one picture card: a cover, the name with its status beside it, and one
 * line of facts. The whole card is the link; an `action` sits above it.
 */
export function CoverCard({
  to,
  onOpen,
  cover,
  icon,
  title,
  status,
  facts,
  action,
  fill = false,
  className,
  style,
  titleStyle,
  coverStyle,
  viewTransition,
  onClick,
  ...data
}: {
  /** Where the card goes. Without one, `onOpen` runs instead. */
  to?: string;
  onOpen?: () => void;
  cover: ReactNode;
  icon?: ReactNode;
  title: ReactNode;
  status?: ReactNode;
  facts?: ReactNode;
  action?: ReactNode;
  /** Stretch to the parent's height, the cover taking what is left. */
  fill?: boolean;
  className?: string;
  style?: CSSProperties;
  titleStyle?: CSSProperties;
  coverStyle?: CSSProperties;
  viewTransition?: boolean;
  onClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
  [data: `data-${string}`]: string | boolean | undefined;
}) {
  const hit = "min-w-0 truncate rounded-md text-left after:absolute after:inset-0 after:rounded-os-card focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring";
  return (
    <article className={cn("os-cover-card group", fill && "h-full", className)} style={style} {...data}>
      <div className={cn("relative overflow-hidden bg-os-well", fill ? "min-h-24 flex-1" : "h-[156px] shrink-0 max-md:h-[120px]")} style={coverStyle}>
        {cover}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-4">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h3 className="flex min-w-0 items-center gap-1.5 text-base font-bold text-foreground" style={titleStyle}>
            {icon}
            {to ? (
              <Link to={to} viewTransition={viewTransition} onClick={onClick} className={hit}>
                {title}
              </Link>
            ) : (
              <button type="button" onClick={onOpen} className={hit}>
                {title}
              </button>
            )}
          </h3>
          {status && <span className="flex shrink-0 items-center gap-1.5">{status}</span>}
        </div>
        {facts && (
          <p className="truncate text-sm text-muted-foreground" title={typeof facts === "string" ? facts : undefined}>
            {facts}
          </p>
        )}
        {action && <div className="relative z-10 mt-auto pt-3">{action}</div>}
      </div>
    </article>
  );
}
