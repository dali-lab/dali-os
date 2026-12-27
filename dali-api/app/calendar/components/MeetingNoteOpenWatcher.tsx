import { useEffect, useRef } from "react";
import { useFetcher, useNavigate } from "react-router";
import { filedNoteFrom, filedWhere, type FiledNoteResponse } from "~/calendar/lib/filed-note";
import { useFiledNoteToast } from "~/calendar/lib/useFiledNoteToast";
import { useSeriesNotebook } from "~/calendar/lib/useSeriesNotebook";

export const OPEN_NOTE_FETCHER_KEY = "open-meeting-note";

type NoteResponse = FiledNoteResponse & { seriesNotebookId?: string | null };

/** Finishes "add or open this occurrence's note": says where the note was
 *  filed, navigates to it, and, when it landed in a notebook other than the
 *  series' default, offers to file future meetings there. Lives at the app
 *  root because the button that started the request (often in a popover) can
 *  be gone by the time it answers; holding the same keyed fetcher here is also
 *  what keeps its result from being discarded. */
export function MeetingNoteOpenWatcher() {
  const navigate = useNavigate();
  const showFiledNote = useFiledNoteToast();
  const { offerFutureFiling } = useSeriesNotebook();
  const { data, state, formData } = useFetcher<NoteResponse>({ key: OPEN_NOTE_FETCHER_KEY });
  const armed = useRef<{ meetingId: string } | null>(null);
  useEffect(() => {
    if (state === "submitting") {
      armed.current = { meetingId: String(formData?.get("meetingId") ?? "") };
      return;
    }
    if (!armed.current || !data?.notePageId) return;
    const { meetingId } = armed.current;
    armed.current = null;
    const filed = filedNoteFrom(data);
    if (filed) showFiledNote(filed, { open: false });
    navigate(`/documents/${data.notePageId}`);
    if (meetingId) {
      void offerFutureFiling(meetingId, {
        notebookId: data.notebookId ?? null,
        seriesNotebookId: data.seriesNotebookId ?? null,
        notebookTitle: filed ? filedWhere(filed).title : undefined,
      });
    }
  }, [state, data, formData, navigate, showFiledNote, offerFutureFiling]);
  return null;
}
