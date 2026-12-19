import { useState, type CSSProperties, type ReactNode } from "react";
import { Link, useViewTransitionState } from "react-router";
import { ArrowRight } from "lucide-react";
import { CoverTile, cardColorHex, coverGround, isPatternCover, parseCover } from "~/components/cover/CoverPattern";
import { cn } from "~/lib/cn";

function CoverArt({ cover, style }: { cover: string | null; style?: CSSProperties }) {
  if (isPatternCover(cover)) {
    return (
      <div className="w-[44%] shrink-0 self-stretch overflow-hidden rounded-xl" style={{ background: coverGround(cover), ...style }}>
        <CoverTile url={cover} />
      </div>
    );
  }
  return (
    <div className="w-[44%] shrink-0 self-stretch overflow-hidden rounded-xl" style={style}>
      <div
        className="h-full min-h-[8rem] w-full bg-os-hover bg-cover bg-center"
        style={{ backgroundImage: cover ? `url(${cover})` : undefined }}
        aria-hidden
      />
    </div>
  );
}

export const HUB_TRANSITION = { band: "hub-band", cover: "hub-cover", title: "hub-title" } as const;

function HubCardLink({
  cover,
  title,
  description,
  href,
  draft,
}: {
  cover: string | null;
  title: ReactNode;
  description?: string | null;
  href: string;
  draft?: boolean;
}) {
  const [launching, setLaunching] = useState(false);
  const morphing = useViewTransitionState(href);
  const name = (n: string) => (morphing ? { viewTransitionName: n } : undefined);
  return (
    <Link
      to={href}
      viewTransition
      onClick={(e) => {
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) setLaunching(true);
      }}
      data-launching={launching || undefined}
      style={{ backgroundColor: cardColorHex(parseCover(cover)?.card), ...name(HUB_TRANSITION.band) }}
      className={cn(
        "group flex h-full min-h-[13rem] gap-4 overflow-hidden rounded-os-card p-4 text-[var(--os-on-art-ink)] outline-none transition-[filter,transform] duration-150 ease-out hover:brightness-110 active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-os-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-os-card",
        launching && "hub-card-launching",
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
        <div className="min-w-0">
          <h2 className="w-fit font-heading text-xl font-semibold leading-tight [overflow-wrap:anywhere]" style={name(HUB_TRANSITION.title)}>
            {title}
          </h2>
          {description && <p className="mt-1.5 line-clamp-3 text-sm opacity-80 [overflow-wrap:anywhere]">{description}</p>}
          {draft && <p className="mt-1 text-xs opacity-60">Draft</p>}
        </div>
        <span
          aria-hidden
          className="hub-card-arrow grid h-9 w-9 place-items-center rounded-full border border-current/50 transition-colors duration-150 group-hover:bg-current/10"
        >
          <ArrowRight className="h-4 w-4 transition-transform duration-150 ease-out group-hover:translate-x-0.5" />
        </span>
      </div>
      <CoverArt cover={cover} style={name(HUB_TRANSITION.cover)} />
    </Link>
  );
}

export function HubCard({
  cover,
  title,
  description,
  href,
  draft,
}: {
  cover: string | null;
  title: ReactNode;
  description?: string | null;
  href?: string;
  draft?: boolean;
}) {
  if (href) return <HubCardLink cover={cover} title={title} description={description} href={href} draft={draft} />;
  const parsed = parseCover(cover ?? "");
  if (!parsed) return null;
  return (
    <div
      style={{ backgroundColor: cardColorHex(parsed.card) }}
      className="flex gap-4 overflow-hidden rounded-os-card p-3 text-[var(--os-on-art-ink)]"
    >
      <div className="min-w-0 flex-1">
        <p className="font-heading text-xl font-semibold leading-tight [overflow-wrap:anywhere]">{title}</p>
        {description && <p className="mt-1.5 line-clamp-3 text-sm opacity-80 [overflow-wrap:anywhere]">{description}</p>}
      </div>
      <div className="aspect-[8/3] w-1/2 shrink-0 overflow-hidden rounded-xl" style={{ background: coverGround(cover!) }}>
        <CoverTile url={cover!} />
      </div>
    </div>
  );
}
