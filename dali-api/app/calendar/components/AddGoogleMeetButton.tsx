import { useFetcher } from "react-router";
import { LoaderCircle, Video } from "lucide-react";
import type { EventBlock } from "~/calendar/lib/types";

export function AddGoogleMeetButton({
  target,
  actionPath,
  className,
}: {
  target: NonNullable<EventBlock["addMeet"]>;
  actionPath?: string;
  className?: string;
}) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const busy = fetcher.state !== "idle";

  return (
    <>
      <fetcher.Form method="post" action={actionPath}>
        <input type="hidden" name="intent" value="event-add-meet" />
        <input type="hidden" name="eventId" value={target.eventId} />
        <input type="hidden" name="recurringEventId" value={target.recurringEventId ?? ""} />
        <input type="hidden" name="iCalUID" value={target.iCalUID ?? ""} />
        <input type="hidden" name="destination" value={`${target.linkId}:${target.calendarId}`} />
        <button type="submit" disabled={busy} aria-busy={busy || undefined} className={className}>
          {busy ? (
            <LoaderCircle className="size-icon shrink-0 animate-spin text-muted-foreground" aria-hidden />
          ) : (
            <Video className="size-icon shrink-0 text-muted-foreground" aria-hidden />
          )}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="leading-5">Add Google Meet</span>
            {target.recurringEventId && (
              <span className="text-xs font-normal leading-4 text-os-muted">Adds it to every event in the series</span>
            )}
          </span>
        </button>
      </fetcher.Form>
      {fetcher.data?.error && <p className="mt-1.5 text-xs text-destructive">{fetcher.data.error}</p>}
    </>
  );
}
