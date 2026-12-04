import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Modal } from "~/components/Modal";
import { ModalSidePanelContext } from "~/components/ModalSidePanel";
import { cn } from "~/lib/cn";
import { useFetcher, useNavigate } from "react-router";
import { FileText, Plus, X } from "lucide-react";
import {
  useMeetingNote,
  meetingNoteValid,
  meetingNotePayload,
  inviteOf,
  MeetingNoteFields,
  type FilingSuggestionInput,
} from "~/calendar/components/MeetingNoteFields";
import { filedNoteFrom, type FiledNoteResponse } from "~/calendar/lib/filed-note";
import { useFiledNoteToast } from "~/calendar/lib/useFiledNoteToast";
import { OPEN_NOTE_FETCHER_KEY } from "~/calendar/components/MeetingNoteOpenWatcher";
import { useSeriesNotebook } from "~/calendar/lib/useSeriesNotebook";
import { suggestInputOfMeeting } from "~/calendar/lib/note-suggest-input";
import type { EditContext } from "~/calendar/components/EditMeetingModal";
import { Z } from "~/components/ui/z";

// Post-hoc counterpart to the create modal's meeting-note fields: adds a notes
// doc to a meeting that was created without one. The note config (which
// notebook, where it is filed) isn't captured for a note-less meeting, so this
// collects it the same way the create form does and posts the `add-meeting-note`
// calendar action, which files the doc and links it. A revalidation then swaps
// the popover's "Add meeting notes" affordance for the "Meeting notes" link.

const fieldClass =
  "w-full px-3.5 py-2.5 text-sm border border-border rounded-[10px] bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-os-accent/40";
const labelClass =
  "block text-[11px] font-bold text-muted-foreground uppercase tracking-[0.08em] mb-2";

/** Makes the note for one occurrence of a meeting that already keeps notes
 *  (the meeting's type and filing are known, so there is nothing to ask). The
 *  request runs on a keyed fetcher so it outlives the button that started it;
 *  `MeetingNoteOpenWatcher`, mounted at the app root, says where it went and
 *  opens it. */
export function useOpenMeetingNote({
  meetingId,
  occurrenceStart,
  actionPath,
}: {
  meetingId?: string;
  occurrenceStart?: string;
  actionPath?: string;
}) {
  const fetcher = useFetcher<FiledNoteResponse>({ key: OPEN_NOTE_FETCHER_KEY });
  const openOccurrence = useCallback(
    (target: { meetingId: string; occurrenceStart: string }) => {
      fetcher.submit(
        { intent: "add-meeting-note", meetingId: target.meetingId, occurrence: target.occurrenceStart },
        { method: "post", ...(actionPath ? { action: actionPath } : {}) },
      );
    },
    [fetcher, actionPath],
  );
  const open = useCallback(
    () => openOccurrence({ meetingId: meetingId ?? "", occurrenceStart: occurrenceStart ?? "" }),
    [openOccurrence, meetingId, occurrenceStart],
  );
  return { open, openOccurrence, pending: fetcher.state !== "idle", error: fetcher.data?.error ?? null };
}

/** "Meeting note" for an occurrence of a meeting that already keeps notes but
 *  has none for this occurrence yet. */
export function OpenMeetingNoteButton({
  meetingId,
  occurrenceStart,
  actionPath,
  className,
}: {
  meetingId: string;
  occurrenceStart: string;
  actionPath?: string;
  className?: string;
}) {
  const note = useOpenMeetingNote({ meetingId, occurrenceStart, actionPath });
  return (
    <>
      <button type="button" className={className} disabled={note.pending} onClick={note.open}>
        <FileText className="h-3.5 w-3.5 text-os-grey" /> Meeting note
      </button>
      {note.error && <p className="w-full text-[12px] text-destructive">{note.error}</p>}
    </>
  );
}

/** The popover's "Add meeting notes" button + the modal it opens. Rendered only
 *  when the meeting has no note yet and the viewer may add one. */
export function AddMeetingNoteButton({
  meetingId,
  meetingTitle,
  occurrenceStart,
  actionPath,
  className,
}: {
  meetingId: string;
  /** Seeds a new notebook's name. */
  meetingTitle?: string;
  /** Which occurrence the first note is for (ISO); omitted = the first. */
  occurrenceStart?: string;
  /** Callers that still pass it are ignored: where the note is filed decides Core. */
  isCoreMeeting?: boolean;
  /** Route the action posts to; defaults to the current route. */
  actionPath?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <Plus className="h-3.5 w-3.5 text-os-grey" /> Add meeting note
      </button>
      {open && (
        <AddMeetingNoteModal
          meetingId={meetingId}
          meetingTitle={meetingTitle}
          occurrenceStart={occurrenceStart}
          actionPath={actionPath}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function AddMeetingNoteModal({
  meetingId,
  meetingTitle,
  occurrenceStart,
  actionPath,
  onClose,
}: {
  meetingId: string;
  meetingTitle?: string;
  occurrenceStart?: string;
  actionPath?: string;
  onClose: () => void;
}) {
  const titleId = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const note = useMeetingNote();
  const fetcher = useFetcher<FiledNoteResponse & { seriesNotebookId?: string | null }>();
  const showFiledNote = useFiledNoteToast();
  const { offerFutureFiling } = useSeriesNotebook();

  // The guests decide which notebooks are suggested; the fields render without
  // them and pick them up on arrival. A meeting the viewer can't read the
  // context of just gets no suggestions.
  const [suggest, setSuggest] = useState<FilingSuggestionInput | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/scheduled-meetings/${meetingId}/edit-context`, { credentials: "include" })
      .then(async (res) => (res.ok ? suggestInputOfMeeting((await res.json()) as EditContext) : null))
      .catch(() => null)
      .then((input) => {
        if (!cancelled) setSuggest(input);
      });
    return () => {
      cancelled = true;
    };
  }, [meetingId]);

  // The note is being added explicitly, so it's always "enabled" — the toggle
  // that gates it in the create form has no place here.
  useEffect(() => {
    note.setEnabled(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The pickers open in a pane this card grows to the right, not as stacked
  // dialogs: this is the pane plumbing MeetingNoteFields renders into.
  const [panelEl, setPanelEl] = useState<HTMLDivElement | null>(null);
  const [panelDismiss, setPanelDismiss] = useState<(() => void) | null>(null);
  const setDismiss = useCallback((d: (() => void) | null) => setPanelDismiss(() => d), []);
  const sidePanel = useMemo(() => ({ el: panelEl, setDismiss }), [panelEl, setDismiss]);
  const panelOpen = panelDismiss !== null;

  // Until a notebook is chosen, the chooser IS the modal: the form column
  // collapses and the card shows only the picker pane, from the first paint.
  // Closing the chooser with nothing picked closes the whole modal.
  const chooserOnly = note.state.place == null;
  const panelWasOpen = useRef(false);
  useEffect(() => {
    if (panelOpen) {
      panelWasOpen.current = true;
      return;
    }
    if (panelWasOpen.current && note.state.place == null) onClose();
    panelWasOpen.current = false;
  }, [panelOpen, note.state.place, onClose]);

  // Capture phase keeps Escape from reaching the popover's own handler and
  // closing that too. With the pane open, Escape closes just the pane.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const overlay = (e.target as Element | null)?.closest?.(".os-modal-overlay");
      if (e.key === "Escape" && (!overlay || overlay === contentRef.current?.closest(".os-modal-overlay"))) {
        e.stopPropagation();
        e.preventDefault();
        if (panelDismiss) panelDismiss();
        else onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, panelDismiss]);

  const submitting = fetcher.state !== "idle";
  // Guards against stale fetcher.data from an earlier submit closing a
  // freshly reopened modal before this one has submitted anything.
  const submittedRef = useRef(false);
  // Closes as soon as the action result arrives rather than waiting for the
  // loader revalidation that follows to finish — the popover picks up the new
  // note link on its own once that lands.
  useEffect(() => {
    if (submittedRef.current && fetcher.state !== "submitting" && fetcher.data?.ok) {
      submittedRef.current = false;
      const filed = filedNoteFrom(fetcher.data);
      if (filed) showFiledNote(filed);
      onClose();
      void offerFutureFiling(meetingId, {
        notebookId: fetcher.data.notebookId ?? null,
        seriesNotebookId: fetcher.data.seriesNotebookId ?? null,
      });
    }
  }, [fetcher.state, fetcher.data, onClose, showFiledNote, offerFutureFiling, meetingId]);

  const valid = meetingNoteValid(note.state);

  function submit() {
    const payload = meetingNotePayload(note.state, inviteOf([]));
    const fields: Record<string, string> = {
      intent: "add-meeting-note",
      meetingId,
      notebook: JSON.stringify(payload.notebook),
    };
    if (occurrenceStart) fields.occurrence = occurrenceStart;
    if (payload.projectId) fields.projectId = String(payload.projectId);
    submittedRef.current = true;
    fetcher.submit(fields, { method: "post", ...(actionPath ? { action: actionPath } : {}) });
  }

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy={titleId}
      layer={Z.popover}
      containerClassName="relative z-10 flex max-h-[90vh] w-auto max-w-[95vw] flex-row overflow-hidden rounded-xl cal-surface"
    >
      <ModalSidePanelContext.Provider value={sidePanel}>
      <div
        className={cn(
          "flex min-h-0 shrink-0 overflow-hidden transition-[width,opacity] duration-300 ease-out motion-reduce:transition-none",
          chooserOnly ? "w-0 opacity-0" : "w-[28rem] max-w-[90vw] opacity-100",
        )}
        aria-hidden={chooserOnly}
      >
      <div ref={contentRef} className="flex w-[28rem] max-w-[90vw] shrink-0 flex-col">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 id={titleId} className="font-heading text-base font-semibold text-foreground">Add meeting note</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-3 overflow-y-auto p-5 pt-4">
          <p className="text-sm text-muted-foreground">
            Starts a shared meeting note for everyone invited.
          </p>
          <MeetingNoteFields
            note={note}
            surface="note"
            fieldClass={fieldClass}
            labelClass={labelClass}
            meetingTitle={meetingTitle}
            meetingId={meetingId}
            suggest={suggest ?? undefined}
          />
          {fetcher.data?.error && <p className="text-sm text-destructive">{fetcher.data.error}</p>}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-border px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!valid || submitting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-os-accent px-4 py-2 text-sm font-semibold text-os-bg hover:bg-os-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? "Adding…" : "Add note"}
          </button>
        </div>
      </div>
      </div>
      {/* The pane the pickers grow into, widening the card to the right. */}
      <div
        aria-hidden={!panelOpen && !chooserOnly}
        className={cn(
          "flex min-h-0 shrink-0 overflow-hidden transition-[width,opacity] duration-300 ease-out motion-reduce:transition-none",
          panelOpen || chooserOnly ? "w-[24rem] max-w-[45vw] opacity-100" : "w-0 opacity-0",
          panelOpen && !chooserOnly && "border-l border-border",
        )}
      >
        <div ref={setPanelEl} className="flex min-h-0 w-[24rem] max-w-[45vw] flex-1 flex-col p-5" />
      </div>
      </ModalSidePanelContext.Provider>
    </Modal>
  );
}
