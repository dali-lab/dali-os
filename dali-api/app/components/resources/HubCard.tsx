import { CoverCard } from "~/components/ui/CoverCard";
import { StatusTag } from "~/components/ui/Pill";
import { useState } from "react";
import { useViewTransitionState } from "react-router";
import { CoverTile, cardColorHex, coverGround, isPatternCover, parseCover } from "~/components/cover/CoverPattern";
import { InitialCover } from "~/components/cover/InitialCover";
import { cn } from "~/lib/cn";

function CoverArt({ cover, title }: { cover: string | null; title: string }) {
  if (isPatternCover(cover))
    return (
      <div className="h-full w-full" style={{ background: coverGround(cover) }}>
        <CoverTile url={cover} />
      </div>
    );
  if (!cover) return <InitialCover name={title} />;
  return <div className="h-full w-full bg-os-well bg-cover bg-center" style={{ backgroundImage: `url(${cover})` }} aria-hidden />;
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
  title: string;
  description?: string | null;
  href: string;
  draft?: boolean;
}) {
  const [launching, setLaunching] = useState(false);
  const morphing = useViewTransitionState(href);
  const name = (n: string) => (morphing ? { viewTransitionName: n } : undefined);
  return (
    <CoverCard
      to={href}
      viewTransition
      onClick={(e) => {
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) setLaunching(true);
      }}
      data-launching={launching || undefined}
      className={cn("h-full", launching && "hub-card-launching")}
      style={name(HUB_TRANSITION.band)}
      cover={<CoverArt cover={cover} title={title} />}
      coverStyle={name(HUB_TRANSITION.cover)}
      title={title}
      titleStyle={name(HUB_TRANSITION.title)}
      status={draft && <StatusTag word="Draft" />}
      facts={description}
    />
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
  title: string;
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
        <p className="text-lg font-semibold leading-tight [overflow-wrap:anywhere]">{title}</p>
        {description && <p className="mt-1.5 line-clamp-3 text-sm opacity-80 [overflow-wrap:anywhere]">{description}</p>}
      </div>
      <div className="aspect-[8/3] w-1/2 shrink-0 overflow-hidden rounded-xl" style={{ background: coverGround(cover!) }}>
        <CoverTile url={cover!} />
      </div>
    </div>
  );
}
