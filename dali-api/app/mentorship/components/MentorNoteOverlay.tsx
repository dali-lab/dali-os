import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "~/lib/cn";
import { MentorNoteView, type MentorNoteData } from "./MentorNoteView";
import { VIBES, VIBE_META } from "../lib/vibe";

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
  initial,
}: {
  noteId: string | null;
  onClose: () => void;
  /** The header the opener already knows, shown from the first frame so it
   *  doesn't swap from a placeholder when the note lands. */
  initial?: { title: string; week: string | null } | null;
  /** Steps to the pairing's previous or next written week. */
  prev?: WeekStep | null;
  next?: WeekStep | null;
}) {
  const fetcher = useFetcher<Loaded>();
  const { load } = fetcher;
  const doneRef = useRef<HTMLButtonElement>(null);
  // While an arrow loads another week, the last note stays up, dimmed.
  const [stepping, setStepping] = useState<string | null>(null);

  useEffect(() => {
    if (noteId) load(`/mentorship/notes/${noteId}?overlay`);
    else setStepping(null);
  }, [noteId, load]);

  const loaded = fetcher.data && fetcher.data.id === noteId ? fetcher.data : null;
  const error = loaded && "error" in loaded ? loaded.error : null;
  const fresh = loaded && !("error" in loaded) ? loaded : null;
  const stale = stepping && !error && fetcher.data && !("error" in fetcher.data) ? fetcher.data : null;
  const data = fresh ?? stale;
  const pending = !fresh && !!stale;
  const title = data ? `${data.mentee.firstName} ${data.mentee.lastName}`.trim() : (initial?.title ?? "Mentor notes");
  const week = pending
    ? stepping
    : data
      ? data.weekNumber != null
        ? `Week ${data.weekNumber}`
        : weekOf(data.weekOfIso)
      : (initial?.week ?? null);
  const step = (s: WeekStep) => () => {
    setStepping(s.label);
    s.onClick();
  };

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
              <IconButton label={prev?.label ?? "No earlier week"} icon={ChevronLeft} onClick={prev ? step(prev) : undefined} disabled={!prev} />
              <IconButton label={next?.label ?? "No later week"} icon={ChevronRight} onClick={next ? step(next) : undefined} disabled={!next} />
            </span>
          )
        }
      />
      <div
        aria-busy={pending || undefined}
        className={cn(
          "max-h-[60vh] overflow-y-auto os-scroll-fade overscroll-contain transition-opacity duration-150",
          pending && "opacity-50",
        )}
      >
        {data ? (
          <MentorNoteView data={data} variant="overlay" />
        ) : error ? (
          <p className="py-10 text-center text-sm text-os-grey" role="alert">
            {error === "forbidden" ? "You can't open this note." : "This note no longer exists."}
          </p>
        ) : (
          // The loaded note's shape (the vibe chips, wrapping as they will,
          // then a three-line editor), so nothing moves when it lands.
          <div role="status" data-testid="note-loading" className="flex flex-col gap-4">
            <div className="relative flex min-h-8 flex-wrap items-center gap-1.5">
              {VIBES.map((v) => (
                <span key={v} aria-hidden data-testid="vibe-placeholder" className="invisible inline-flex h-8 items-center gap-1.5 rounded-os-item border px-2.5 text-sm">
                  <span className="size-4" />
                  {VIBE_META[v].label}
                </span>
              ))}
              <p className="absolute inset-0 flex items-center text-sm text-os-muted">Loading notes…</p>
            </div>
            <div aria-hidden className="min-h-24" />
          </div>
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
