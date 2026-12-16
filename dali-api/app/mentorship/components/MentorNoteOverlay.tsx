import { useEffect } from "react";
import { useFetcher } from "react-router";
import { Modal } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { IconButton } from "~/components/ui/IconButton";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { MentorNoteView, type MentorNoteData } from "./MentorNoteView";

const TITLE_ID = "mentor-note-overlay-title";

/**
 * A mentee's weekly note, opened over the mentorship grid instead of
 * navigating away. It loads the same loader as the /mentorship/notes/:id page
 * (so access checks, the page ensure and recents all behave identically) and
 * renders the shared <MentorNoteView>. The grid stays mounted underneath, so
 * closing returns to exactly where the viewer was.
 */
type WeekStep = { label: string; onClick: () => void };

export function MentorNoteOverlay({
  noteId,
  onClose,
  prev,
  next,
}: {
  noteId: string | null;
  onClose: () => void;
  /** Steps to the pairing's previous or next written week, beside the card. */
  prev?: WeekStep | null;
  next?: WeekStep | null;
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
      labelledBy={TITLE_ID}
      containerClassName={modalCardClass("h-[85vh] max-w-3xl !p-6 sm:!p-8")}
    >
      <div className="relative">
        {prev && <WeekArrow step={prev} side="left" />}
        {next && <WeekArrow step={next} side="right" />}
        <IconButton
          label="Close notes"
          icon={X}
          onClick={onClose}
          className="absolute right-0 top-0 z-10 p-1.5 rounded-full"
        />
        {data ? (
          <MentorNoteView data={data} variant="overlay" titleId={TITLE_ID} />
        ) : (
          <div className="py-16 text-center text-sm text-muted-foreground" role="status">
            <span id={TITLE_ID} className="sr-only">Mentor notes</span>
            Loading notes…
          </div>
        )}
      </div>
    </Modal>
  );
}

function WeekArrow({ step, side }: { step: WeekStep; side: "left" | "right" }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={step.onClick}
      aria-label={step.label}
      className={`fixed top-1/2 hidden w-[72px] -translate-y-1/2 flex-col items-center gap-2 md:flex ${
        side === "left" ? "left-[calc(50%-455px)]" : "right-[calc(50%-455px)]"
      }`}
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-os-bg text-foreground shadow-[0_6px_20px_var(--color-os-shadow)] transition-transform hover:scale-105">
        <Icon className="size-5" strokeWidth={2.2} aria-hidden />
      </span>
      <span className="text-[13px] font-bold leading-4 text-os-on-band">{step.label}</span>
    </button>
  );
}
