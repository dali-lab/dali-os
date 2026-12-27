import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import { cardColorHex, type CardColor } from "~/components/cover/CoverPattern";
import { DisplayTitle } from "~/components/ui/DisplayTitle";
import { cn } from "~/lib/cn";

/**
 * The one picture card: a cover, the name, one line of facts, and the status
 * under them. The whole card is the link; an `action` sits above it.
 * `variant="color"` is for a thing with a color of its own: the card takes the
 * color, the name gets larger, three lines of facts fit, and the cover goes to the side.
 */
export function CoverCard({
  variant = "picture",
  color,
  to,
  onOpen,
  cover,
  icon,
  title,
  status,
  facts,
  action,
  menu,
  fill = false,
  className,
  style,
  titleStyle,
  coverStyle,
  viewTransition,
  onClick,
  ...data
}: ({ variant?: "picture"; color?: undefined } | { variant: "color"; color: CardColor }) & {
  /** Where the card goes. Without one, `onOpen` runs instead. With neither it is a preview. */
  to?: string;
  onOpen?: () => void;
  cover: ReactNode;
  icon?: ReactNode;
  title: ReactNode;
  status?: ReactNode;
  facts?: ReactNode;
  action?: ReactNode;
  /** The card's ⋯ menu, beside its name. */
  menu?: ReactNode;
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
  const colored = variant === "color";
  const hit = cn(
    "min-w-0 [overflow-wrap:anywhere] rounded-md text-left after:absolute after:inset-0 after:z-[1] after:rounded-os-card focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset",
    colored ? "line-clamp-3 focus-visible:after:ring-[var(--os-on-art-ink)]" : "line-clamp-2 focus-visible:after:ring-ring",
  );
  const name = to ? (
    <Link to={to} viewTransition={viewTransition} onClick={onClick} className={hit}>
      {title}
    </Link>
  ) : onOpen ? (
    <button type="button" onClick={onOpen} className={hit}>
      {title}
    </button>
  ) : (
    title
  );
  const factsTitle = typeof facts === "string" ? facts : undefined;

  if (colored)
    return (
      <article
        className={cn("os-cover-card os-cover-card--color group", fill && "h-full", className)}
        style={{ backgroundColor: cardColorHex(color), ...style }}
        {...data}
      >
        <div className="flex min-h-0 flex-1 gap-4">
          <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
            <DisplayTitle size="card" style={titleStyle} className="flex min-w-0 max-w-full items-start gap-1.5">
              {icon && <span className="flex h-[1lh] shrink-0 items-center">{icon}</span>}
              {name}
            </DisplayTitle>
            {facts && (
              <p data-slot="facts" className="line-clamp-3 text-sm [overflow-wrap:anywhere]" title={factsTitle}>
                {facts}
              </p>
            )}
            {status && <div className="flex flex-wrap items-center gap-1.5 pt-1">{status}</div>}
            {menu && <div className="relative z-10">{menu}</div>}
            {!action && (
              <span aria-hidden data-slot="arrow" className="mt-auto grid h-9 w-9 shrink-0 place-items-center rounded-full border">
                <ArrowRight className="size-icon" />
              </span>
            )}
          </div>
          <div data-slot="cover" className="relative w-[44%] shrink-0 self-stretch overflow-hidden rounded-os-item" style={coverStyle}>
            {cover}
          </div>
        </div>
        {action && <div className="relative z-10">{action}</div>}
      </article>
    );

  return (
    <article className={cn("os-cover-card group", fill && "h-full", className)} style={style} {...data}>
      <div className={cn("relative overflow-hidden bg-os-well", fill ? "min-h-0 flex-1" : "h-[156px] shrink-0 max-md:h-[120px]")} style={coverStyle}>
        {cover}
      </div>
      <div className={cn("flex gap-2 p-4", fill ? "shrink-0" : "flex-1")}>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="flex min-w-0 items-start gap-1.5 text-base font-bold text-foreground" style={titleStyle}>
            {icon && <span className="flex h-[1lh] shrink-0 items-center">{icon}</span>}
            {name}
          </h2>
          {facts && (
            <p className="truncate text-sm text-muted-foreground" title={factsTitle}>
              {facts}
            </p>
          )}
          {status && <div className="flex flex-wrap items-center gap-1.5 pt-1">{status}</div>}
          {action && <div className="relative z-10 mt-auto pt-3">{action}</div>}
        </div>
        {menu && <div className="relative z-10 -mr-1 shrink-0 self-start">{menu}</div>}
      </div>
    </article>
  );
}
