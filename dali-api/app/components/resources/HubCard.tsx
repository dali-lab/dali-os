import { CoverCard } from "~/components/ui/CoverCard";
import { StatusTag } from "~/components/ui/Pill";
import { useState } from "react";
import { useViewTransitionState } from "react-router";
import { CoverTile, coverGround, isPatternCover, parseCover, type CardColor } from "~/components/cover/CoverPattern";
import { InitialCover } from "~/components/cover/InitialCover";
import { cn } from "~/lib/cn";

function CoverArt({ cover, title }: { cover: string | null; title: string }) {
  if (isPatternCover(cover))
    return (
      <div className="h-full w-full" style={{ background: coverGround(cover) }}>
        <CoverTile url={cover} />
      </div>
    );
  if (!cover) return <InitialCover name={title} className="h-full w-full bg-card" />;
  return <div className="h-full w-full bg-os-well bg-cover bg-center" style={{ backgroundImage: `url(${cover})` }} aria-hidden />;
}

const hubColor = (cover: string | null): CardColor => parseCover(cover)?.card ?? "ink";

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
      variant="color"
      color={hubColor(cover)}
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
  if (!parseCover(cover)) return null;
  return <CoverCard variant="color" color={hubColor(cover)} cover={<CoverArt cover={cover} title={title} />} title={title} facts={description} />;
}
