import type { useFetcher } from "react-router";
import { useDialog } from "~/components/ui/dialog";
import { NotesConfirmBody } from "~/calendar/components/NotesConfirmBody";
import { notesStayLine } from "~/calendar/lib/notes-audience";

export type CancelRequestBody = { scope: "this"; occurrenceStart: string } | null;

export function attendanceCancelCopy(input: { title: string; recurring: boolean }): {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
} {
  if (input.recurring) {
    return {
      title: "Cancel this date?",
      description: `Only this date of "${input.title}" is cancelled. The other dates stay. This can't be undone.`,
      confirmLabel: "Cancel this date",
      cancelLabel: "Keep date",
    };
  }
  return {
    title: "Cancel this event?",
    description: `"${input.title}" will be removed for everyone invited, and disappears from Attendance. This can't be undone.`,
    confirmLabel: "Cancel event",
    cancelLabel: "Keep event",
  };
}

export function attendanceCancelBody(input: { recurring: boolean; occurrenceStart: string }): CancelRequestBody {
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
  return async function cancelEvent() {
    const notes = await notesOf(event.meetingId);
    const copy = attendanceCancelCopy({ title: event.title, recurring: event.recurring });
    const ok = await dialog.confirm({
      title: copy.title,
      description: notes ? (
        <NotesConfirmBody body={copy.description} notes={[notesStayLine(notes.count, notes.path)]} />
      ) : (
        copy.description
      ),
      confirmLabel: copy.confirmLabel,
      cancelLabel: copy.cancelLabel,
      tone: "destructive",
    });
    if (!ok) return;
    const action = `/api/scheduled-meetings/${event.meetingId}/cancel`;
    const body = attendanceCancelBody(event);
    if (body) fetcher.submit(body, { method: "post", action, encType: "application/json" });
    else fetcher.submit(null, { method: "post", action });
  };
}
