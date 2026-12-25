import { CalendarDays, Copy, Pause, Pencil, Play, Trash2 } from "lucide-react";
import { ROW_CLASS, ROWS_CLASS } from "~/components/ui/Table";
import { PageTitle } from "~/components/PageTitle";
import { Link } from "react-router";
import { ExternalLink, MoreHorizontal, Plus } from "lucide-react";
import { Button, buttonClasses } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Pill } from "~/components/ui/Pill";
import { Menu, MenuLinkItem } from "~/components/ui/floating";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { formatInTimeZone } from "~/lib/timezone";
import { LinkArtIcon, LinkArtPanel } from "~/components/LinkArt";
import { BOOKING_LINKS_PATH, editLinkPath, useLinkActions } from "~/booking/components/use-link-actions";
import {
  AUDIENCE_LABEL,
  groupBookings,
  kindSummary,
  upcomingLabel,
  type BookingRow,
} from "~/booking/lib/host-ui";
import type { HostLinkView } from "~/booking/lib/types";
import type { HostBookingView } from "~/booking/lib/booking.server";

export type BookingLinksPageData = {
  links: HostLinkView[];
  bookings: Pick<
    HostBookingView,
    "id" | "linkId" | "linkTitle" | "start" | "end" | "guestName" | "guestEmail" | "scheduledMeetingId"
  >[];
  filterLinkId: string | null;
  bookingPageUrl: string;
  hoursSummary: string;
  timezone: string;
};

const NEW_LINK_PATH = `${BOOKING_LINKS_PATH}/new`;
const HOURS_PATH = "/calendar?settings=hours";

function shortUrl(url: string) {
  return url.replace(/^https?:\/\//, "");
}

export function BookingPageBar({ url, onCopy }: { url: string; onCopy: () => void }) {
  const chrome = useOsChrome();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">Your booking page</span>
        <code className="truncate rounded-lg bg-popover px-2.5 py-1 text-sm text-foreground border border-border">{shortUrl(url)}</code>
        <Button variant="ghost" onClick={onCopy}>
          Copy
        </Button>
      </div>
      <Link to={NEW_LINK_PATH} className={buttonClasses("primary")}>
        <Plus className={chrome.actionIcon} /> New link
      </Link>
    </div>
  );
}

function LinkRow({
  link,
  actions,
}: {
  link: HostLinkView;
  actions: ReturnType<typeof useLinkActions>;
}) {
  const paused = link.pausedAt !== null;
  return (
    <li className="flex items-center gap-4 border-b border-border px-4 py-3 last:border-0">
      <LinkArtIcon linkId={link.id} artSalt={link.artSalt} size={40} muted={paused} />
      <div className="min-w-0 flex-1">
        <Link to={editLinkPath(link.id)} className="block truncate text-sm font-semibold text-foreground hover:underline">
          {link.title}
        </Link>
        <p className="truncate text-sm text-muted-foreground">{kindSummary(link)}</p>
      </div>
      <span className="hidden w-40 shrink-0 text-sm text-muted-foreground @3xl:block">{AUDIENCE_LABEL[link.audience]}</span>
      <span className="hidden w-28 shrink-0 text-sm text-foreground @xl:block">
        {paused ? <Pill>Paused</Pill> : upcomingLabel(link.upcomingCount)}
      </span>
      {paused ? (
        <Button variant="secondary" onClick={() => actions.setPaused(link.id, false)}>
          Resume
        </Button>
      ) : (
        <Button variant="secondary" onClick={() => actions.copyLink(link.url)}>
          Copy link
        </Button>
      )}
      <Menu
        align="right"
        ariaLabel={`Actions for ${link.title}`}
        trigger={<IconButton label={`Actions for ${link.title}`} icon={MoreHorizontal} />}
      >
        <MenuLinkItem icon={<Pencil />} to={editLinkPath(link.id)}>Edit</MenuLinkItem>
        <Menu.Item onSelect={() => window.open(link.url, "_blank", "noopener")} icon={<ExternalLink className="size-icon" />}>
          Open booking page
        </Menu.Item>
        <MenuLinkItem icon={<CalendarDays />} to={`${BOOKING_LINKS_PATH}?link=${link.id}#bookings`}>See bookings</MenuLinkItem>
        <Menu.Item icon={<Copy />} onSelect={() => actions.duplicate(link.id)}>Duplicate</Menu.Item>
        <Menu.Item icon={paused ? <Play /> : <Pause />} onSelect={() => actions.setPaused(link.id, !paused)}>{paused ? "Resume link" : "Pause link"}</Menu.Item>
        <Menu.Item destructive icon={<Trash2 />} onSelect={() => actions.requestDelete(link)}>
          Delete link
        </Menu.Item>
      </Menu>
    </li>
  );
}

function bookingDate(row: BookingRow, timezone: string) {
  return formatInTimeZone(row.start, timezone, { weekday: "short", month: "short", day: "numeric" });
}
function bookingTime(row: BookingRow, timezone: string) {
  return formatInTimeZone(row.start, timezone, { hour: "numeric", minute: "2-digit" });
}

export function BookedList({
  rows,
  timezone,
  filterTitle,
}: {
  rows: BookingRow[];
  timezone: string;
  filterTitle: string | null;
}) {
  const chrome = useOsChrome();
  return (
    <section id="bookings" className={chrome.sectionShell}>
      <div className="flex items-baseline gap-3">
        <h2 className={chrome.heading}>{filterTitle ? `Bookings for ${filterTitle}` : "Booked with you"}</h2>
        {filterTitle ? (
          <Link to={BOOKING_LINKS_PATH} className="text-sm font-semibold text-os-accent-ink hover:underline">
            Show all
          </Link>
        ) : (
          <span className="text-sm text-os-muted">next 7 days</span>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {filterTitle ? "Nobody has booked this link yet." : "Nobody has booked time with you in the next 7 days."}
        </p>
      ) : (
        <ul className={cn(ROWS_CLASS, "@container")}>
          {rows.map((row) => (
            <li
              key={row.key}
              className={cn(ROW_CLASS, "grid grid-cols-[6rem_5rem_1fr_auto] items-center gap-x-4 @3xl:grid-cols-[7rem_6rem_1fr_12rem_3rem]")}
            >
              <span className="font-semibold text-foreground">{bookingDate(row, timezone)}</span>
              <span className="text-foreground">{bookingTime(row, timezone)}</span>
              <span className="min-w-0 truncate text-foreground">
                {row.seats !== null ? (
                  `${row.guests.length} of ${row.seats} seats taken`
                ) : (
                  <>
                    {row.guests[0].name} <span className="text-os-muted">· {row.guests[0].email}</span>
                  </>
                )}
              </span>
              <span className="hidden truncate text-muted-foreground @3xl:block">{row.linkTitle}</span>
              {row.meetingId ? (
                <Link to={`/calendar/meeting/${row.meetingId}`} className="text-right font-semibold text-os-accent-ink hover:underline">
                  Open
                </Link>
              ) : (
                <span />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function FirstVisit({
  hoursSummary,
  onCreateGeneral,
  creating,
}: {
  hoursSummary: string;
  onCreateGeneral: () => void;
  creating: boolean;
}) {
  const chrome = useOsChrome();
  return (
    <div className={cn(chrome.panel, "flex flex-col items-center gap-6 p-6 md:flex-row md:p-8")}>
      <LinkArtPanel seed="first-booking-link" cell={44} />
      <div className="flex min-w-0 flex-col gap-3">
        <h2 className="text-lg font-bold text-foreground">No booking links yet</h2>
        <p className={chrome.bodyText}>
          A booking link lets anyone, in DALI or not, pick a time from your open hours. The meeting lands on both
          calendars with a Google Meet link.
        </p>
        <p className="text-sm text-muted-foreground">
          Your working hours: {hoursSummary} ·{" "}
          <Link to={HOURS_PATH} className="font-semibold text-os-accent-ink hover:underline">
            Edit hours
          </Link>
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={onCreateGeneral} disabled={creating}>
            Create a General meeting link
          </Button>
          <Link to={NEW_LINK_PATH} className={buttonClasses("secondary")}>
            Start from scratch
          </Link>
        </div>
      </div>
    </div>
  );
}

export function BookingLinksPage({ data }: { data: BookingLinksPageData }) {
  const chrome = useOsChrome();
  const actions = useLinkActions();
  const filtered = data.filterLinkId ? data.links.find((l) => l.id === data.filterLinkId) : undefined;
  const rows = groupBookings(data.bookings, data.links);

  return (
    <div className="flex w-full flex-col gap-8">
      <PageTitle hidden>Booking links</PageTitle>
      <BookingPageBar url={data.bookingPageUrl} onCopy={() => actions.copyLink(data.bookingPageUrl)} />
      {data.links.length === 0 ? (
        <FirstVisit hoursSummary={data.hoursSummary} onCreateGeneral={actions.createGeneral} creating={actions.creating} />
      ) : (
        <>
          <section className={chrome.sectionShell}>
            <div className="flex items-baseline gap-3">
              <h2 className={chrome.heading}>Links</h2>
              <span className="text-sm text-os-muted">{data.links.length}</span>
            </div>
            <ul className={cn(chrome.panel, "@container overflow-hidden")}>
              {data.links.map((link) => (
                <LinkRow key={link.id} link={link} actions={actions} />
              ))}
            </ul>
          </section>
          <BookedList rows={rows} timezone={data.timezone} filterTitle={filtered?.title ?? null} />
        </>
      )}
      {actions.dialogNode}
    </div>
  );
}
