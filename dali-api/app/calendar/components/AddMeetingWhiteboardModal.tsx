import { useEffect, useId, useRef, useState } from "react";
import { Modal } from "~/components/Modal";
import { useFetcher } from "react-router";
import { Shapes, X } from "lucide-react";
import { Z } from "~/components/ui/z";
import { Button } from "~/components/ui/Button";

// Post-hoc counterpart to the create modal's whiteboard toggle: adds a whiteboard
// to a meeting that doesn't have one, posting the `add-meeting-whiteboard`
// calendar action. The server files the board beside the meeting's note, or at
// its space's receiver folder. A revalidation then swaps the "Add whiteboard"
// affordance for the "Whiteboard" link. Only rendered when the whiteboard flag
// is on and no board exists yet.

export function AddMeetingWhiteboardButton({
  meetingId,
  hasType,
  actionPath,
  className,
}: {
  meetingId: string;
  /** Callers that still pass it are ignored: where the board is filed decides Core. */
  isCoreMeeting?: boolean;
  hasType: boolean;
  actionPath?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <Shapes className="size-icon-sm text-muted-foreground" /> Add whiteboard
      </button>
      {open && (
        <AddMeetingWhiteboardModal
          meetingId={meetingId}
          hasType={hasType}
          actionPath={actionPath}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function AddMeetingWhiteboardModal({
  meetingId,
  hasType,
  actionPath,
  onClose,
}: {
  meetingId: string;
  hasType: boolean;
  actionPath?: string;
  onClose: () => void;
}) {
  const titleId = useId();
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();

  // Close only this modal on Escape (capture + stopPropagation) so the key
  // doesn't also close the popover behind it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const submitting = fetcher.state !== "idle";
  // Guards against stale fetcher.data from an earlier submit closing a
  // freshly reopened modal before this one has submitted anything.
  const submittedRef = useRef(false);
  // Closes as soon as the action result arrives rather than waiting for the
  // loader revalidation that follows to finish.
  useEffect(() => {
    if (submittedRef.current && fetcher.state !== "submitting" && fetcher.data?.ok) {
      submittedRef.current = false;
      onClose();
    }
  }, [fetcher.state, fetcher.data, onClose]);

  function submit() {
    submittedRef.current = true;
    fetcher.submit(
      { intent: "add-meeting-whiteboard", meetingId },
      { method: "post", ...(actionPath ? { action: actionPath } : {}) },
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy={titleId}
      layer={Z.popover}
      containerClassName="relative flex w-full max-w-[480px] flex-col overflow-hidden os-surface max-h-[90vh]"
    >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 id={titleId} className="text-base font-semibold text-foreground">Add whiteboard</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-icon" />
          </button>
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto p-5">
          <p className="text-sm text-muted-foreground">
            {hasType
              ? "Starts a shared whiteboard canvas linked to this meeting, filed alongside the meeting note."
              : "Starts a shared whiteboard canvas linked to this meeting."}
          </p>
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
          <Button variant="primary"
            type="button"
            onClick={submit}
            pending={submitting}
          >
            Create whiteboard
          </Button>
        </div>
    </Modal>
  );
}
