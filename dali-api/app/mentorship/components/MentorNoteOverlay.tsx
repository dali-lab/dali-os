import { SkeletonText } from "~/components/ui/Skeleton";
import { useEffect } from "react";
import { useFetcher } from "react-router";
import { Modal } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { IconButton } from "~/components/ui/IconButton";
import { X } from "lucide-react";
import { MentorNoteView, type MentorNoteData } from "./MentorNoteView";

const TITLE_ID = "mentor-note-overlay-title";

/**
 * A mentee's weekly note, opened over the mentorship grid instead of
 * navigating away. It loads the same loader as the /mentorship/notes/:id page
 * (so access checks, the page ensure and recents all behave identically) and
 * renders the shared <MentorNoteView>. The grid stays mounted underneath, so
 * closing returns to exactly where the viewer was.
 */
export function MentorNoteOverlay({
  noteId,
  onClose,
}: {
  noteId: string | null;
  onClose: () => void;
}) {
  const fetcher = useFetcher<MentorNoteData>();
  const { load } = fetcher;

  useEffect(() => {
    if (noteId) load(`/mentorship/notes/${noteId}`);
  }, [noteId, load]);

  const data = fetcher.data && fetcher.data.id === noteId ? fetcher.data : null;

  return (
    <Modal
      open={noteId != null}
      onClose={onClose}
      isDirty={false}
      labelledBy={TITLE_ID}
      containerClassName={modalCardClass("wide")}
    >
      <div className="relative isolate">
        <IconButton
          label="Close notes"
          icon={X}
          size="md"
          onClick={onClose}
          className="absolute right-0 top-0 z-[1]"
        />
        {data ? (
          <MentorNoteView data={data} variant="overlay" titleId={TITLE_ID} />
        ) : (
          <>
            <span id={TITLE_ID} className="sr-only">Mentor notes</span>
            <SkeletonText lines={6} label="Loading notes" className="p-6" />
          </>
        )}
      </div>
    </Modal>
  );
}
