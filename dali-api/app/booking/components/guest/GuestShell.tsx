import type { CSSProperties, ReactNode } from "react";
import { Video, MapPin, Phone, CalendarDays } from "lucide-react";
import { cn } from "~/lib/cn";
import { areaToneVars } from "~/lib/nav-areas";
import { useOsShellRoot } from "~/lib/os-shell";
import { CORNER_SIZE, PANEL_COLS, PANEL_ROWS, linkArt } from "~/lib/link-art";
import { initials, whereText } from "~/booking/lib/guest-time";
import type { PublicLinkView } from "~/booking/lib/types";
import { ArtTiles } from "./ArtTiles";

/** The ground every guest page stands on: dali.os in the lab's blue, outside the member shell. */
export function GuestPage({ className, children }: { className?: string; children: ReactNode }) {
  useOsShellRoot(true);
  return (
    <div
      className={cn("os-shell guest-page min-h-screen bg-card font-os text-foreground dark:bg-background", className)}
      style={areaToneVars("projects") as CSSProperties}
    >
      {children}
    </div>
  );
}

export type TimeCard = { primary: string; secondary: string };

export function HostAvatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  return photoUrl ? (
    <img src={photoUrl} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
  ) : (
    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-coral-light text-base font-bold text-navy-deep">
      {initials(name)}
    </div>
  );
}

function WhereIcon({ kind }: { kind: PublicLinkView["locationKind"] }) {
  const Icon = kind === "Meet" ? Video : kind === "Phone" ? Phone : MapPin;
  return <Icon className="size-icon-lg shrink-0 text-accent-teal-light" aria-hidden="true" />;
}

export function HostPanel({
  link,
  chips,
  timeCard,
  hideWhere,
}: {
  link: Pick<
    PublicLinkView,
    "id" | "artSalt" | "title" | "description" | "host" | "locationKind" | "locationText" | "seats" | "kind"
  >;
  chips?: { options: number[]; value: number; onChange?: (minutes: number) => void };
  timeCard?: TimeCard;
  hideWhere?: boolean;
}) {
  const art = linkArt(link.id, link.artSalt);
  return (
    <aside
      className="relative overflow-hidden bg-navy px-5 [--color-border:rgb(255_255_255/35%)] pb-16 pt-6 text-white md:sticky md:top-0 md:flex md:h-screen md:w-[420px] md:shrink-0 md:flex-col md:justify-between md:px-14 md:pb-0 md:pt-14"
      data-testid="host-panel"
    >
      <div className="flex flex-col gap-5 md:gap-8">
        <img src="/logo-white.svg" alt="DALI Lab" className="h-[42px] w-[112px] object-contain object-left" />
        <div className="flex flex-col gap-3.5">
          <div className="flex items-center gap-3">
            <HostAvatar name={link.host.name} photoUrl={link.host.photoUrl} />
            <div className="flex flex-col gap-0.5">
              <span className="text-base font-bold leading-5">{link.host.name}</span>
              <span className="text-sm leading-[18px] text-accent-teal-light">DALI Lab</span>
            </div>
          </div>
          <h1 className="pt-2 text-3xl font-bold">
            {link.title}
          </h1>
          {link.description ? (
            <p className="text-base leading-[22px] text-white/85">{link.description}</p>
          ) : null}
        </div>
        {timeCard ? (
          <div className="flex items-center gap-3 rounded-xl bg-white/10 px-4 py-3.5">
            <CalendarDays className="size-icon-lg shrink-0 text-accent-yellow" aria-hidden="true" />
            <div className="flex flex-col">
              <span className="text-sm font-bold leading-[18px]">{timeCard.primary}</span>
              <span className="text-sm leading-[18px] text-white/70">{timeCard.secondary}</span>
            </div>
          </div>
        ) : null}
        <div className="flex flex-col gap-3.5">
          {chips ? (
            <div className="flex items-center gap-2" role="group" aria-label="Meeting length">
              {chips.options.map((minutes) => {
                const selected = minutes === chips.value;
                return (
                  <button
                    key={minutes}
                    type="button"
                    aria-pressed={selected}
                    disabled={!chips.onChange}
                    onClick={() => chips.onChange?.(minutes)}
                    className={cn(
                      "flex h-8 items-center rounded-lg border px-3 text-sm transition-colors",
                      selected
                        ? "border-white bg-[#ffffff] font-bold text-navy-deep"
                        : "border-white/35 font-bold text-white hover:border-white/70",
                    )}
                  >
                    {minutes} min
                  </button>
                );
              })}
              {hideWhere ? null : (
                <span className="ml-1 text-xs text-white/70 md:hidden">
                  {link.locationKind === "Meet" ? "Google Meet" : link.locationKind === "Phone" ? "Phone call" : "In person"}
                </span>
              )}
            </div>
          ) : null}
          {hideWhere ? null : (
            <div className={cn("items-center gap-2.5", chips ? "hidden md:flex" : "flex")}>
              <WhereIcon kind={link.locationKind} />
              <span className="text-sm leading-5">{whereText(link)}</span>
            </div>
          )}
        </div>
      </div>
      <div className="hidden flex-col gap-7 md:flex">
        <span className="text-sm leading-[18px] text-white/70">DALI Lab at Dartmouth</span>
        <ArtTiles tiles={art.panel} cols={PANEL_COLS} rows={PANEL_ROWS} />
      </div>
      <ArtTiles
        tiles={art.corner}
        cols={CORNER_SIZE}
        rows={CORNER_SIZE}
        cell={28}
        className="!absolute right-0 top-[62px] md:hidden"
      />
    </aside>
  );
}

export function GuestShell({
  link,
  chips,
  timeCard,
  hideWhere,
  children,
}: {
  link: Parameters<typeof HostPanel>[0]["link"];
  chips?: Parameters<typeof HostPanel>[0]["chips"];
  timeCard?: TimeCard;
  hideWhere?: boolean;
  children: ReactNode;
}) {
  const art = linkArt(link.id, link.artSalt);
  return (
    <GuestPage className="relative isolate md:flex">
      <HostPanel link={link} chips={chips} timeCard={timeCard} hideWhere={hideWhere} />
      <ArtTiles
        tiles={art.corner}
        cols={CORNER_SIZE}
        rows={CORNER_SIZE}
        className="pointer-events-none !absolute right-0 top-0 z-[2] hidden md:block"
      />
      <main className="relative z-[1] -mt-6 flex min-h-[60vh] flex-1 flex-col rounded-t-[28px] bg-card px-5 pb-28 dark:bg-background pt-6 md:mt-0 md:min-h-screen md:rounded-none md:px-[88px] md:pb-10 md:pt-[72px]">
        {children}
      </main>
    </GuestPage>
  );
}

export function GuestFooter({ left, right }: { left?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-sm leading-[18px] text-muted-foreground md:max-w-[728px]">
      <span>{left}</span>
      <span>{right}</span>
    </div>
  );
}

export function GuestHeading({ title, sub }: { title: string; sub?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h2 className="text-2xl font-bold text-foreground">{title}</h2>
      {sub ? <p className="text-sm text-muted-foreground">{sub}</p> : null}
    </div>
  );
}
