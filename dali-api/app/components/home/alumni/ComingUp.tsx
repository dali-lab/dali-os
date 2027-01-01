import { Link } from "react-router";
import { Avatar } from "~/components/ui/Avatar";
import { Button, buttonClasses } from "~/components/ui/Button";
import { cn } from "~/lib/cn";
import { eventWhenWhere, type TimelineEvent } from "~/components/home/timeline/term-timeline";
import { useEventRsvp } from "~/components/home/timeline/use-event-rsvp";
import { DateStack } from "./DateStack";
import { HomeSection } from "./HomeSection";

const EVENTS_PATH = "/community?tab=events";
const SOFT =
  "w-16 justify-center bg-[color-mix(in_srgb,var(--area-tint)_30%,transparent)] text-[var(--area-ink)] hover:bg-[color-mix(in_srgb,var(--area-tint)_45%,transparent)] dark:text-[var(--area-tint)]";

export function ComingUp({ events, tz }: { events: TimelineEvent[]; tz: string }) {
  return (
    <HomeSection title="Coming up" link={{ label: "All events", to: EVENTS_PATH }}>
      {events.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing on the calendar yet.{" "}
          <Link
            to={EVENTS_PATH}
            className="font-semibold text-[var(--area-ink)] hover:underline dark:text-[var(--area-tint)]"
          >
            Host an event
          </Link>
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {events.map((e) => (
            <EventRow key={e.id} event={e} tz={tz} />
          ))}
        </ul>
      )}
    </HomeSection>
  );
}

function EventRow({ event, tz }: { event: TimelineEvent; tz: string }) {
  return (
    <li className="flex items-center gap-2">
      <DateStack at={event.startsAt} tz={tz} />
      <span className="flex min-w-0 flex-1 flex-col wrap-anywhere">
        <span className="line-clamp-2 text-base font-semibold text-foreground">{event.title}</span>
        <span className="line-clamp-2 text-sm text-muted-foreground">{eventWhenWhere(event, tz)}</span>
      </span>
      <Going event={event} />
      <EventAction event={event} />
    </li>
  );
}

function Going({ event }: { event: TimelineEvent }) {
  if (event.goingCount === 0) return null;
  return (
    <span role="img" aria-label={`${event.goingCount} going`} className="flex shrink-0 items-center gap-2 px-1">
      {event.attendees.length > 0 && (
        <span className="flex -space-x-1.5">
          {event.attendees.map((a) => (
            <Avatar key={a.id} name={a.name} photoUrl={a.photoUrl} size="compact" className="ring-1 ring-background" />
          ))}
        </span>
      )}
      <span className="text-sm tabular-nums text-muted-foreground">{event.goingCount}</span>
    </span>
  );
}

function EventAction({ event }: { event: TimelineEvent }) {
  const { going, saving, rsvp } = useEventRsvp(event);
  if (event.href) {
    return (
      <Link to={event.href} className={cn(buttonClasses("ghost"), SOFT)}>
        View
      </Link>
    );
  }
  if (going) {
    return (
      <span className="w-16 shrink-0 text-center text-sm font-semibold text-[var(--area-ink)] dark:text-[var(--area-tint)]">
        Going
      </span>
    );
  }
  return (
    <Button variant="ghost" className={SOFT} disabled={saving} onClick={rsvp} aria-label={`RSVP to ${event.title}`}>
      RSVP
    </Button>
  );
}
