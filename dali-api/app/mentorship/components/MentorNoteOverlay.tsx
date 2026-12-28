import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { Spinner } from "~/components/ui/Spinner";
import { IconButton } from "~/components/ui/IconButton";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { AnchoredCard } from "~/components/ui/floating";
import { OS_SURFACE_CLASS } from "~/components/ui/floating/styles";
import { cn } from "~/lib/cn";
import { formatDateShort } from "~/lib/display";
import { MentorNoteView, type MentorNoteData } from "./MentorNoteView";
import { VIBES, VIBE_META } from "../lib/vibe";
import { forgetNoteText } from "../lib/note-text";
import { markNoteOpen } from "../lib/open-note";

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
  onRated,
  initial,
  variant = "modal",
  anchor,
}: {
  noteId: string | null;
  onClose: () => void;
  /** "modal" centers over the whole page (the mentorship grid). "card" opens a
   *  floating card beside the row it came from, so the profile stays in view. */
  variant?: "modal" | "card";
  /** Where the card opens from, for variant "card". */
  anchor?: DOMRect | Element | null;
  /** The header the opener already knows, shown from the first frame so it
   *  doesn't swap from a placeholder when the note lands. */
  initial?: { title: string; week: string | null } | null;
  /** Steps to the pairing's previous or next written week. */
  prev?: WeekStep | null;
  next?: WeekStep | null;
  /** A rating was saved, so the grid behind can refresh. */
  onRated?: () => void;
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
  // While a note is open, the week cells show no hover previews.
  const isOpen = noteId != null;
  useEffect(() => (isOpen ? markNoteOpen() : undefined), [isOpen]);
  useEffect(() => (noteId ? () => forgetNoteText(noteId) : undefined), [noteId]);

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

  // The arrows' tooltips would otherwise take the first Escape.
  const stepButtons = (prev || next) && (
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
  );

  const body = (
    <div
      aria-busy={pending || undefined}
      className={cn(
        "max-h-[60vh] overflow-y-auto os-scroll-fade overscroll-contain transition-opacity duration-open ease-os",
        pending && "opacity-50",
      )}
    >
      {data ? (
        <MentorNoteView key={data.id} data={data} variant="overlay" onRated={onRated} />
      ) : error ? (
        <p className="py-10 text-center text-sm text-muted-foreground" role="alert">
          {error === "forbidden" ? "You can't open this note." : "This note no longer exists."}
        </p>
      ) : (
        // The loaded note's shape (the vibe chips, wrapping as they will,
        // then a three-line editor), so nothing moves when it lands.
        <div data-testid="note-loading" className="flex flex-col gap-4">
          <div className="relative flex min-h-8 flex-wrap items-center gap-1.5">
            {VIBES.map((v) => (
              <span key={v} aria-hidden data-testid="vibe-placeholder" className="invisible inline-flex h-control items-center gap-1.5 rounded-lg border px-3 text-sm">
                <span className="size-icon-sm" />
                {VIBE_META[v].label}
              </span>
            ))}
            <span className="absolute inset-y-0 left-0 flex items-center"><Spinner label="Loading notes" /></span>
          </div>
          <div aria-hidden className="min-h-24" />
        </div>
      )}
    </div>
  );

  if (variant === "card") {
    if (noteId == null) return null;
    return (
      <AnchoredCard
        anchor={anchor}
        onClose={onClose}
        ariaLabel={title}
        // Where the hover preview sat, and growing out of it.
        placement="top"
        fallbackPlacement="bottom"
        grow
        className={cn(OS_SURFACE_CLASS, "w-[min(34rem,calc(100vw-2rem))] p-5")}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={TITLE_ID} className="wrap-anywhere text-base font-semibold text-foreground">
              {title}
            </h2>
            {week && <p className="mt-0.5 text-sm text-muted-foreground">{week}</p>}
          </div>
          {/* One size for all three: the arrows and the close are the same button. */}
          <div className="flex shrink-0 items-center gap-0.5">
            {stepButtons}
            <IconButton label="Close" icon={X} onClick={onClose} />
          </div>
        </div>
        {body}
      </AnchoredCard>
    );
  }

  return (
    <Modal
      open={noteId != null}
      onClose={onClose}
      isDirty={false}
      labelledBy={TITLE_ID}
      initialFocusRef={doneRef}
      containerClassName={modalCardClass("wide")}
    >
      <ModalHeader
        titleId={TITLE_ID}
        title={title}
        subtitle={week}
        onClose={onClose}
        hideClose
        actions={
          <>
            {stepButtons}
            <IconButton label="Close" icon={X} onClick={onClose} />
          </>
        }
      />
      {body}
      <div className="mt-5 flex justify-end">
        <Button ref={doneRef} onClick={onClose}>
          Done
        </Button>
      </div>
    </Modal>
  );
}

function weekOf(iso: string) {
  return `Week of ${formatDateShort(iso, "UTC")}`;
}
