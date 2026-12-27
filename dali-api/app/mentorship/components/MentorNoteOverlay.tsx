import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { AnchoredCard } from "~/components/ui/floating";
import { OS_SURFACE_CLASS } from "~/components/ui/floating/styles";
import { IconButton } from "~/components/ui/IconButton";
import { SkeletonText } from "~/components/ui/Skeleton";
import { cn } from "~/lib/cn";
import { formatDateShort } from "~/lib/display";
import { forgetNoteText } from "../lib/note-text";
import { markNoteOpen } from "../lib/open-note";
import { MentorNoteView, type MentorNoteData } from "./MentorNoteView";

const TITLE_ID = "mentor-note-overlay-title";

export type MentorNoteOverlayError = { id: string; error: "forbidden" | "missing" };
export type WeekStep = { label: string; onClick: () => void };

export function NoteUnavailable({ error }: { error: MentorNoteOverlayError["error"] }) {
  return (
    <p className="py-10 text-center text-sm text-muted-foreground" role="alert">
      {error === "forbidden" ? "You can't open this note." : "This note no longer exists."}
    </p>
  );
}

/**
 * A mentee's weekly note, opened without leaving the page it was opened from.
 * It loads the /mentorship/notes/:id loader, so access checks, the page ensure
 * and recents behave the same as on the note's own page.
 */
export function MentorNoteOverlay({
  noteId,
  onClose,
  onRated,
  variant = "modal",
  anchor,
  initial,
  prev,
  next,
}: {
  noteId: string | null;
  onClose: () => void;
  onRated?: () => void;
  /** "card" floats beside the week it was opened from, so the profile stays in view. */
  variant?: "modal" | "card";
  anchor?: DOMRect | null;
  /** The header the opener already knows, shown while the note loads. */
  initial?: { title: string; week: string | null } | null;
  /** The pairing's previous and next written week, for variant "card". */
  prev?: WeekStep | null;
  next?: WeekStep | null;
}) {
  const fetcher = useFetcher<MentorNoteData | MentorNoteOverlayError>();
  const { load } = fetcher;
  const [stepping, setStepping] = useState<string | null>(null);

  useEffect(() => {
    if (noteId) load(`/mentorship/notes/${noteId}?overlay`);
    else setStepping(null);
  }, [noteId, load]);

  useEffect(() => {
    if (!noteId) return;
    const release = markNoteOpen();
    return () => {
      release();
      forgetNoteText(noteId);
    };
  }, [noteId]);

  const loaded = fetcher.data && fetcher.data.id === noteId ? fetcher.data : null;
  const error = loaded && "error" in loaded ? loaded.error : null;
  const fresh = loaded && !("error" in loaded) ? loaded : null;

  if (variant === "card") {
    if (noteId == null) return null;
    const last = stepping && !error && fetcher.data && !("error" in fetcher.data) ? fetcher.data : null;
    const data = fresh ?? last;
    const pending = !fresh && !!last;
    const title = data ? `${data.mentee.firstName} ${data.mentee.lastName}`.trim() : (initial?.title ?? "Mentor notes");
    const week = pending ? stepping : data ? weekLabel(data) : (initial?.week ?? null);
    const step = (s: WeekStep) => () => {
      setStepping(s.label);
      s.onClick();
    };
    return (
      <AnchoredCard
        anchor={anchor}
        onClose={onClose}
        ariaLabel={title}
        placement="bottom-start"
        className={cn(OS_SURFACE_CLASS, "w-[min(34rem,calc(100vw-2rem))] p-5")}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="wrap-anywhere text-base font-semibold text-foreground">{title}</h2>
            {week && <p className="mt-0.5 text-sm text-muted-foreground">{week}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {(prev || next) && (
              <>
                <IconButton label={prev?.label ?? "No earlier week"} icon={ChevronLeft} onClick={prev ? step(prev) : undefined} disabled={!prev} />
                <IconButton label={next?.label ?? "No later week"} icon={ChevronRight} onClick={next ? step(next) : undefined} disabled={!next} />
              </>
            )}
            <IconButton label="Close notes" icon={X} onClick={onClose} />
          </div>
        </div>
        <div
          aria-busy={pending || undefined}
          className={cn("max-h-[60vh] overflow-y-auto overscroll-contain transition-opacity", pending && "opacity-50")}
        >
          {data ? (
            <MentorNoteView key={data.id} data={data} variant="card" onRated={onRated} />
          ) : error ? (
            <NoteUnavailable error={error} />
          ) : (
            <SkeletonText lines={4} label="Loading notes" className="min-h-32" />
          )}
        </div>
      </AnchoredCard>
    );
  }

  return (
    <Modal
      open={noteId != null}
      onClose={onClose}
      isDirty={false}
      labelledBy={TITLE_ID}
      containerClassName={modalCardClass("wide")}
    >
      <div>
        {fresh ? (
          <MentorNoteView key={fresh.id} data={fresh} variant="overlay" titleId={TITLE_ID} onClose={onClose} onRated={onRated} />
        ) : (
          <>
            <ModalHeader titleId={TITLE_ID} title={initial?.title ?? "Mentor notes"} subtitle={initial?.week} onClose={onClose} closeLabel="Close notes" />
            {error ? <NoteUnavailable error={error} /> : <SkeletonText lines={6} label="Loading notes" className="p-6" />}
          </>
        )}
      </div>
    </Modal>
  );
}

function weekLabel(data: MentorNoteData) {
  return data.weekNumber != null ? `Week ${data.weekNumber}` : `Week of ${formatDateShort(data.weekOfIso, "UTC")}`;
}
