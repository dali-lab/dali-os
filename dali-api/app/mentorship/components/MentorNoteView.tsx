import { formatDateShort } from "~/lib/display";
import { SaveStatus } from "~/components/ui/SaveStatus";
import { PageBarPortal } from "~/components/shell/page-bar-slot";
import { PageTitle } from "~/components/PageTitle";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Avatar } from "~/components/ui/Avatar";
import { InfoTip } from "~/components/ui/floating";
import { ToggleChip } from "~/components/ui/ToggleChip";
import { ModalHeader } from "~/components/Modal";
import { DocEditor } from "~/components/doc";
import { pageDocName } from "~/collab/roomName";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { VIBES, VIBE_META, type Vibe } from "../lib/vibe";
import { VIBE_ICON, VibePill } from "./VibePill";

export type MentorNoteData = {
  id: string;
  pageId: string;
  weekOfIso: string;
  weekNumber: number | null;
  contentJson: unknown;
  vibe: Vibe | null;
  mentor: { id: string; firstName: string; lastName: string };
  mentee: { id: string; firstName: string; lastName: string; photoUrl?: string | null };
  projectName: string;
  termCode: string;
  domainDisplay: string;
  canEdit: boolean;
  collabToken: string | null;
  userName: string;
};

function fullName(u: { firstName: string; lastName: string }) {
  return `${u.firstName} ${u.lastName}`.trim();
}

function fmt(d: string) {
  return formatDateShort(d, "UTC");
}

const EDITOR_CLASS = "min-h-[24rem]";
// In the overlay the card supplies the gutter, so drop BlockNote's own 54px
// inline inset — the notes text then starts on the same edge as the title.
const OVERLAY_EDITOR_CLASS = "min-h-[16rem] [&_.bn-editor]:!px-0";
const CARD_EDITOR_CLASS = "dali-doc--flush min-h-24";

/**
 * The mentor-note body: title, date/author, vibe check, divider, free-text
 * notes. Shared by the full-page route and the overlay opened from the
 * mentorship grid, so the two can't drift.
 *
 * `variant="overlay"` renders inside a dialog card: no page-level panel
 * (the card is the surface), a close-aware title id, and even inline padding
 * so the header, vibe row, divider and editor share one left/right edge.
 *
 * `variant="card"` is only the vibe and the note; the pop-up around it owns
 * the title, the week and the actions.
 */
export function MentorNoteView({
  data,
  variant = "page",
  titleId = "mentor-note-title",
  onClose = () => {},
  onRated,
}: {
  data: MentorNoteData;
  variant?: "page" | "overlay" | "card";
  titleId?: string;
  /** Closes the dialog the overlay shows in. */
  onClose?: () => void;
  onRated?: () => void;
}) {
  const { pageTitle, bodyText, panel } = useOsChrome();
  const overlay = variant === "overlay";
  const [vibe, setVibe] = useState<Vibe | null>(data.vibe);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );
  const saving = useRef(false);

  useEffect(() => {
    if (!saving.current) setVibe(data.vibe);
  }, [data.vibe]);

  // The vibe is a discrete choice, so persist it immediately (no debounce). It's
  // required (a note without one reads as "not filled in" on the grid), so
  // picking is one-way — clicking the active vibe again doesn't clear it.
  async function pickVibe(next: Vibe) {
    if (!data.canEdit || vibe === next) return;
    setVibe(next);
    await saveVibe(next);
  }

  async function saveVibe(next: Vibe) {
    setStatus("saving");
    saving.current = true;
    try {
      const res = await fetch(`/api/mentorship/notes/${data.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vibe: next }),
      });
      if (!res.ok) throw new Error(`save failed: ${res.status}`);
      setStatus("saved");
      onRated?.();
    } catch {
      setStatus("error");
    } finally {
      saving.current = false;
    }
  }

  // Page: the vibe row aligns with the editor's 54px text inset. Overlay: the
  // card supplies the outer padding, so header, vibe row and editor all sit on
  // the card's own gutter.
  const editorClass = variant === "card" ? CARD_EDITOR_CLASS : overlay ? OVERLAY_EDITOR_CLASS : EDITOR_CLASS;
  const rowPad = overlay ? "" : "px-3 sm:px-[54px]";

  const retry = () => vibe && void saveVibe(vibe);

  const picker = (
    <div role="group" aria-label="Vibe" className="flex items-center gap-1.5 flex-wrap">
      {VIBES.map((v) => {
        const Icon = VIBE_ICON[v];
        const active = vibe === v;
        return (
          <ToggleChip
            key={v}
            on={active}
            tone={VIBE_META[v].tone}
            onToggle={() => void pickVibe(v)}
            disabledReason={!data.canEdit && "Only the mentor or Core can set the rating."}
          >
            <Icon className="size-icon-sm" aria-hidden />
            {VIBE_META[v].label}
          </ToggleChip>
        );
      })}
    </div>
  );

  const editor = data.canEdit && data.collabToken ? (
    <DocEditor
      features="notes"
      collab={{
        documentName: pageDocName(data.pageId),
        token: data.collabToken,
        userName: data.userName,
      }}
      placeholder="What went well, what's blocked, what to follow up on…"
      ariaLabel={`Week note for ${data.mentee.firstName}`}
      className={editorClass}
    />
  ) : (
    <DocEditor
      features="notes"
      editable={false}
      initialContent={data.contentJson}
      ariaLabel={`Week note for ${data.mentee.firstName}`}
      className={editorClass}
    />
  );

  if (variant === "card") {
    return (
      <div className="flex w-full min-w-0 flex-col gap-4">
        <div className="flex min-h-8 flex-wrap items-center gap-2">
          {data.canEdit ? picker : vibe ? <VibePill vibe={vibe} /> : <span className="text-sm text-os-muted">No rating yet</span>}
          {data.canEdit && <SaveStatus state={status} onRetry={retry} />}
        </div>
        {editor}
      </div>
    );
  }

  const body = (
    <>
      <div className={cn("flex items-center gap-2 flex-wrap", rowPad)}>
        <span className={cn(bodyText, "inline-flex items-center gap-1")}>
          Vibe check
          <span className="os-required-mark" aria-hidden>
            *
          </span>
          <InfoTip content="How this week went. Excellent means things are going well, Room for improvement means something to work on, Concerning means it needs follow-up. Mentors and Core can see this, the mentee can't." />
          :
        </span>
        {picker}
        {!data.canEdit && <span className={cn(bodyText, "ml-auto")}>Read only</span>}
        {data.canEdit && !overlay && (
          <PageBarPortal slot="status">
            <SaveStatus state={status} onRetry={retry} />
          </PageBarPortal>
        )}
      </div>

      {/* Subtle rule between the structured vibe check and the free-text notes. */}
      <hr className={cn("border-0 border-t border-border", overlay ? "" : "mx-3 sm:mx-[54px]")} />

      {editor}
    </>
  );

  return (
    <div className="flex flex-col gap-4 w-full min-w-0">
      <header className="flex flex-col gap-1">
        {overlay ? (
          <ModalHeader
            titleId={titleId}
            title={
              <span className="flex items-center gap-3">
                <Avatar photoUrl={data.mentee.photoUrl ?? null} name={fullName(data.mentee)} size="md" />
                <span className="truncate">{fullName(data.mentee)}</span>
              </span>
            }
            onClose={onClose}
            closeLabel="Close notes"
            actions={data.canEdit && <SaveStatus state={status} onRetry={retry} />}
          />
        ) : (
          <PageTitle id={titleId}>
            Notes on {fullName(data.mentee)}
          </PageTitle>
        )}
        <p className="text-base text-muted-foreground">
          {data.weekNumber != null && `Week ${data.weekNumber} · `}
          {fmt(data.weekOfIso)}
          {" · "}
          <Link to={`/documents/${data.pageId}`} className="underline hover:text-foreground">
            Open in Drive
          </Link>
        </p>
        <p className={cn(bodyText, "inline-flex items-center gap-1")}>
          Author: {fullName(data.mentor)}
          <InfoTip content="Mentor notes are visible to all lab mentors and Core members, not to the mentee. Only the author or Core can edit a note." />
        </p>
      </header>

      {overlay ? (
        <div className="flex flex-col gap-4">{body}</div>
      ) : (
        <section className={cn(panel, "flex flex-col gap-4 py-6")}>{body}</section>
      )}
    </div>
  );
}
