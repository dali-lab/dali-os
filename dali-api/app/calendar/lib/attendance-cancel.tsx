import { quoted } from "~/lib/confirm-copy";
import type { useFetcher } from "react-router";
import { useDialog } from "~/components/ui/dialog";
import { NotesConfirmBody } from "~/calendar/components/NotesConfirmBody";
import { notesStayLine } from "~/calendar/lib/notes-audience";
import { STOP_TRACKING_DESCRIPTION, STOP_TRACKING_LABEL } from "~/calendar/lib/stop-tracking";

export type CancelRequestBody = { scope: "this"; occurrenceStart: string } | { stopTracking: true } | null;

export function attendanceCancelCopy(input: { title: string; recurring: boolean }): {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
} {
  if (input.recurring) {
    return {
      title: `Cancel this date of ${quoted(input.title, "the event")}?`,
      description: `Only this date is cancelled. The other dates stay. This can't be undone.`,
      confirmLabel: "Cancel this date",
      cancelLabel: "Keep date",
    };
  }
  return {
    title: `Cancel ${quoted(input.title, "this event")}?`,
    description: `It's removed for everyone invited, and disappears from Attendance. This can't be undone.`,
    confirmLabel: "Cancel event",
    cancelLabel: "Keep event",
  };
}

export function attendanceCancelBody(input: {
  recurring: boolean;
  occurrenceStart: string;
  stopTracking?: boolean;
}): CancelRequestBody {
  if (input.stopTracking) return { stopTracking: true };
  return input.recurring ? { scope: "this", occurrenceStart: input.occurrenceStart } : null;
}

type NotesInfo = { count: number; path: string } | null;

async function notesOf(meetingId: string): Promise<NotesInfo> {
  try {
    const res = await fetch(`/api/scheduled-meetings/${meetingId}/notes`, { credentials: "include" });
    if (!res.ok) return null;
    return ((await res.json()) as { notes: NotesInfo }).notes ?? null;
  } catch {
    return null;
  }
}

export function useCancelAttendanceEvent(
  event: { meetingId: string; title: string; recurring: boolean; occurrenceStart: string },
  fetcher: Pick<ReturnType<typeof useFetcher>, "submit">,
) {
  const dialog = useDialog();
  return async function cancelEvent(opts?: { stopTracking?: boolean }) {
    const stopTracking = opts?.stopTracking === true;
    const notes = stopTracking ? null : await notesOf(event.meetingId);
    const copy = attendanceCancelCopy({ title: event.title, recurring: event.recurring });
    const ok = await dialog.confirm(
      stopTracking
        ? {
            title: `${STOP_TRACKING_LABEL} “${event.title}”?`,
            description: STOP_TRACKING_DESCRIPTION,
            confirmLabel: STOP_TRACKING_LABEL,
            tone: "destructive",
          }
        : {
            title: copy.title,
            description: notes ? (
              <NotesConfirmBody body={copy.description} notes={[notesStayLine(notes.count, notes.path)]} />
            ) : (
              copy.description
            ),
            confirmLabel: copy.confirmLabel,
            cancelLabel: copy.cancelLabel,
            tone: "destructive",
          },
    );
    if (!ok) return;
    const action = `/api/scheduled-meetings/${event.meetingId}/cancel`;
    const body = attendanceCancelBody({ ...event, stopTracking });
    if (body) fetcher.submit(body, { method: "post", action, encType: "application/json" });
    else fetcher.submit(null, { method: "post", action });
  };
}
