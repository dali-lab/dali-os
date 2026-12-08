import { useState } from "react";
import { useRevalidator } from "react-router";
import { Button } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";
import { EndSeriesDialog } from "~/calendar/components/EndSeriesDialog";
import type { EventMeetingDTO } from "~/calendar/lib/types";

export function SeriesEndNotice({ meeting }: { meeting: Pick<EventMeetingDTO, "meetingId" | "repeatLine" | "endNotice"> }) {
  const toast = useToast();
  const revalidator = useRevalidator();
  const [ending, setEnding] = useState(false);
  const [snoozing, setSnoozing] = useState(false);
  if (!meeting.repeatLine) return null;

  async function keepGoing() {
    setSnoozing(true);
    try {
      const res = await fetch(`/api/scheduled-meetings/${meeting.meetingId}/end-series`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snooze: true }),
      });
      if (!res.ok) return toast.error((await res.json()).error ?? "Could not save that");
      revalidator.revalidate();
    } catch {
      toast.error("Network error");
    } finally {
      setSnoozing(false);
    }
  }

  return (
    <div className="mt-3" onPointerDown={(ev) => ev.stopPropagation()}>
      <p className="text-[13px] text-os-grey">{meeting.repeatLine}</p>
      {meeting.endNotice && (
        <div className="mt-2 rounded-os-item border border-os-amber/40 bg-os-amber/10 px-3 py-2">
          <p className="text-[13px] text-os-amber">{meeting.endNotice.message}</p>
          <div className="mt-2 flex items-center gap-2">
            <Button size="sm" onClick={() => setEnding(true)}>
              End series…
            </Button>
            <Button size="sm" variant="ghost" disabled={snoozing} onClick={() => void keepGoing()}>
              Keep it going
            </Button>
          </div>
        </div>
      )}
      {ending && <EndSeriesDialog meetingId={meeting.meetingId} onClose={() => setEnding(false)} />}
    </div>
  );
}
