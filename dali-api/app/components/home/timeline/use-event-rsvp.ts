import { useEffect } from "react";
import { useFetcher } from "react-router";
import { useToast } from "~/components/ui/toast";
import type { TimelineEvent } from "./term-timeline";

/** RSVPs to an alumni event from Home, through the Community page's action. */
export function useEventRsvp(event: TimelineEvent): { going: boolean; saving: boolean; rsvp: () => void } {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const toast = useToast();
  useEffect(() => {
    if (fetcher.data?.ok === false) toast.error(fetcher.data.error ?? "Couldn't save your RSVP.");
  }, [fetcher.data, toast]);
  const pending = fetcher.formData?.get("going");
  return {
    going: pending != null ? pending === "true" : event.viewerGoing,
    saving: fetcher.state !== "idle",
    rsvp: () =>
      void fetcher.submit(
        { intent: "rsvp", eventId: event.id, going: "true" },
        { method: "post", action: "/community" },
      ),
  };
}
