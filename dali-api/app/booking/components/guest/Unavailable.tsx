import { ChevronRight, Mail } from "lucide-react";
import { linkArt } from "~/lib/link-art";
import type { HostContact } from "~/booking/lib/guest-types";
import type { PublicLinkView } from "~/booking/lib/types";
import { ArtTiles } from "./ArtTiles";
import { GuestHeading, GuestShell } from "./GuestShell";

export function NoTimes({ hostName, title }: { hostName: string; title: string }) {
  const host = hostName.split(" ")[0];
  return (
    <GuestHeading
      title="No open times right now"
      sub={`${host} has no open times for ${title} at the moment. New times show up here as they open.`}
    />
  );
}

function ReachRow({
  href,
  icon,
  title,
  sub,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  sub: string;
}) {
  return (
    <a
      href={href}
      className="flex items-center gap-3.5 rounded-os-card border border-border px-4 py-3.5 transition-colors hover:border-os-container-hi hover:bg-os-card-hover"
    >
      {icon}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-base font-semibold text-foreground">{title}</span>
        <span className="truncate text-sm text-muted-foreground">{sub}</span>
      </span>
      <ChevronRight className="size-icon shrink-0 text-muted-foreground" aria-hidden="true" />
    </a>
  );
}

export function UnavailablePage({
  link,
  host,
}: {
  link: PublicLinkView;
  host: HostContact;
}) {
  const first = host.name.split(" ")[0];
  const art = linkArt(link.id, link.artSalt);
  return (
    <GuestShell link={link}>
      <div className="flex max-w-[520px] flex-col gap-9">
        <GuestHeading
          title="This link isn't taking bookings right now"
          sub={`${first} has paused ${link.title}. Times open again when ${first} turns it back on.`}
        />
        <div className="flex flex-col gap-4">
          <div className="text-sm font-bold text-foreground">Other ways to reach {first}</div>
          <div className="flex flex-col gap-3">
            <ReachRow
              href={host.bookingPageUrl}
              icon={<ArtTiles tiles={art.icon} cols={2} rows={2} cell={18} className="rounded-lg" />}
              title={`${first}'s booking page`}
              sub={`Every link ${first} has open, such as office hours.`}
            />
            <ReachRow
              href={`mailto:${host.email}`}
              icon={
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-background text-foreground dark:bg-card">
                  <Mail className="size-icon" aria-hidden="true" />
                </span>
              }
              title={`Email ${first}`}
              sub={host.email}
            />
          </div>
        </div>
      </div>
    </GuestShell>
  );
}
