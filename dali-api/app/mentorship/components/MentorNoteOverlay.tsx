import { useEffect, useRef } from "react";
import { useFetcher } from "react-router";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { MentorNoteView, type MentorNoteData } from "./MentorNoteView";

const TITLE_ID = "mentor-note-overlay-title";

/**
 * A mentee's weekly note, opened over the mentorship grid instead of
 * navigating away. It loads the /mentorship/notes/:id loader (same access
 * checks) and shows the mentee, the week, the vibe and the note. Nothing else.
 */
type WeekStep = { label: string; onClick: () => void };

export type MentorNoteOverlayError = { id: string; error: "forbidden" | "missing" };
type Loaded = MentorNoteData | MentorNoteOverlayError;

export function MentorNoteOverlay({
  noteId,
  onClose,
  prev,
  next,
}: {
  noteId: string | null;
  onClose: () => void;
  /** Steps to the pairing's previous or next written week. */
  prev?: WeekStep | null;
  next?: WeekStep | null;
}) {
  const fetcher = useFetcher<Loaded>();
  const { load } = fetcher;
  const doneRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (noteId) load(`/mentorship/notes/${noteId}?overlay`);
  }, [noteId, load]);

  const loaded = fetcher.data && fetcher.data.id === noteId ? fetcher.data : null;
  const error = loaded && "error" in loaded ? loaded.error : null;
  const data = loaded && !("error" in loaded) ? loaded : null;
  const title = data ? `${data.mentee.firstName} ${data.mentee.lastName}`.trim() : "Mentor notes";
  const week = data ? (data.weekNumber != null ? `Week ${data.weekNumber}` : weekOf(data.weekOfIso)) : null;

  return (
    <Modal
      open={noteId != null}
      onClose={onClose}
      labelledBy={TITLE_ID}
      initialFocusRef={doneRef}
      containerClassName={modalCardClass("max-w-2xl")}
    >
      <ModalHeader
        titleId={TITLE_ID}
        title={title}
        subtitle={week}
        onClose={onClose}
        actions={
          (prev || next) && (
            // The arrows' tooltips would otherwise take the first Escape.
            <span
              className="contents"
              onKeyDownCapture={(e) => {
                if (e.key !== "Escape") return;
                e.preventDefault();
                onClose();
              }}
            >
              <IconButton label={prev?.label ?? "No earlier week"} icon={ChevronLeft} onClick={prev?.onClick} disabled={!prev} />
              <IconButton label={next?.label ?? "No later week"} icon={ChevronRight} onClick={next?.onClick} disabled={!next} />
            </span>
          )
        }
      />
      <div className="min-h-[16rem] max-h-[60vh] overflow-y-auto os-scroll-fade overscroll-contain">
        {data ? (
          <MentorNoteView data={data} variant="overlay" />
        ) : error ? (
          <p className="py-10 text-center text-sm text-os-grey" role="alert">
            {error === "forbidden" ? "You can't open this note." : "This note no longer exists."}
          </p>
        ) : (
          <p className="py-16 text-center text-sm text-os-muted" role="status">
            Loading notes…
          </p>
        )}
      </div>
      <div className="mt-5 flex justify-end">
        <Button ref={doneRef} onClick={onClose}>
          Done
        </Button>
      </div>
    </Modal>
  );
}

function weekOf(iso: string) {
  return `Week of ${new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`;
}
