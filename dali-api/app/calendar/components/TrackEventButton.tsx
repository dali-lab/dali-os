import { useFetcher } from "react-router";
import { CalendarPlus, LoaderCircle } from "lucide-react";
import type { EventBlock } from "~/calendar/lib/types";

// "Track in DALI OS" on the detail popover of an external event with no DALI
// meeting behind it.
//
// The lab's general calendar is authored in Google Calendar, so its events
// reach the grid as plain external events — nothing to hang a meeting note or
// an attendance roster off, which is why those events looked bare next to every
// other meeting on the same grid. This posts the `track-event-as-meeting`
// action; the revalidation that follows swaps this button for the ordinary
// Attendance link and "Add meeting notes" affordance.
//
// No modal: there is nothing to ask. Title, time and guests all come off the
// Google event, read server-side. Note filing is the existing modal's job, one
// step later, once there is a meeting to file against.

export function TrackEventButton({
  trackable,
  className,
}: {
  trackable: NonNullable<EventBlock["trackable"]>;
  className?: string;
}) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const busy = fetcher.state !== "idle";

  return (
    <>
      <fetcher.Form method="post" action={trackable.actionPath}>
        <input type="hidden" name="intent" value="track-event-as-meeting" />
        <input type="hidden" name="eventId" value={trackable.eventId} />
        {trackable.recurringEventId && (
          <input type="hidden" name="recurringEventId" value={trackable.recurringEventId} />
        )}
        <input type="hidden" name="linkId" value={trackable.linkId} />
        <input type="hidden" name="calendarId" value={trackable.calendarId} />
        <button type="submit" disabled={busy} aria-busy={busy || undefined} className={className}>
          {busy ? (
            <LoaderCircle className="size-icon shrink-0 animate-spin text-muted-foreground" aria-hidden />
          ) : (
            <CalendarPlus className="size-icon shrink-0 text-muted-foreground" aria-hidden />
          )}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="leading-5">Track in DALI OS</span>
            <span className="text-xs font-normal leading-4 text-os-muted">
              Adds attendance and a meeting note
            </span>
          </span>
        </button>
      </fetcher.Form>
      {fetcher.data?.error && (
        <p className="mt-1.5 text-xs text-destructive">{fetcher.data.error}</p>
      )}
    </>
  );
}
