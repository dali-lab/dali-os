import { SkeletonText } from "~/components/ui/Skeleton";
import { useEffect } from "react";
import { useFetcher } from "react-router";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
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
  onRated,
}: {
  noteId: string | null;
  onClose: () => void;
  onRated?: () => void;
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
      <div>
        {data ? (
          <MentorNoteView key={data.id} data={data} variant="overlay" titleId={TITLE_ID} onClose={onClose} onRated={onRated} />
        ) : (
          <>
            <ModalHeader titleId={TITLE_ID} title="Mentor notes" onClose={onClose} closeLabel="Close notes" />
            <SkeletonText lines={6} label="Loading notes" className="p-6" />
          </>
        )}
      </div>
    </Modal>
  );
}
