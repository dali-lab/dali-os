import { useState } from "react";
import { Link } from "react-router";
import { Smile, Meh, Frown, Flag } from "lucide-react";
import { Tooltip, InfoTip } from "~/components/ui/floating";
import { DocEditor } from "~/components/doc";
import { pageDocName } from "~/collab/roomName";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { Button } from "~/components/ui/Button";
import { SubmitWarningModal } from "./SubmitWarningModal";
import { VIBES, VIBE_META, type Vibe } from "../lib/vibe";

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
  canWarn?: boolean;
  collabToken: string | null;
  userName: string;
};

function fullName(u: { firstName: string; lastName: string }) {
  return `${u.firstName} ${u.lastName}`.trim();
}

function fmt(d: string) {
  return new Date(d).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    // weekOf is a Monday at UTC midnight; local time would show Sunday in the US.
    timeZone: "UTC",
  });
}

const EDITOR_CLASS = "min-h-[24rem]";
// In the overlay the card supplies the gutter, so the text sits flush with the title.
const OVERLAY_EDITOR_CLASS = "dali-doc--flush min-h-24";

const VIBE_ICON = { Good: Smile, Ok: Meh, Bad: Frown } as const;

function VibeIcon({ vibe }: { vibe: Vibe }) {
  const Icon = VIBE_ICON[vibe];
  return <Icon className={cn("size-4", VIBE_META[vibe].ink)} aria-hidden />;
}

/**
 * The mentor-note body: title, date/author, vibe check, divider, free-text
 * notes. Shared by the full-page route and the overlay opened from the
 * mentorship grid, so the two can't drift.
 *
 * `variant="overlay"` is only the vibe and the note; the dialog around it
 * owns the title, the week and the actions.
 */
export function MentorNoteView({
  data,
  variant = "page",
  titleId,
}: {
  data: MentorNoteData;
  variant?: "page" | "overlay";
  titleId?: string;
}) {
  const { pageTitle, bodyText, panel } = useOsChrome();
  const overlay = variant === "overlay";
  const [vibe, setVibe] = useState<Vibe | null>(data.vibe);
  const [warnOpen, setWarnOpen] = useState(false);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );

  // The vibe is a discrete choice, so persist it immediately (no debounce). It's
  // required (a note without one reads as "not filled in" on the grid), so
  // picking is one-way — clicking the active vibe again doesn't clear it.
  async function pickVibe(next: Vibe) {
    if (!data.canEdit || vibe === next) return;
    setVibe(next);
    setStatus("saving");
    try {
      const res = await fetch(`/api/mentorship/notes/${data.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vibe: next }),
      });
      if (!res.ok) throw new Error(`save failed: ${res.status}`);
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  // Page: the vibe row aligns with the editor's 54px text inset. Overlay: the
  // card supplies the outer padding, so header, vibe row and editor all sit on
  // the card's own gutter.
  const editorClass = overlay ? OVERLAY_EDITOR_CLASS : EDITOR_CLASS;

  const editor =
    data.canEdit && data.collabToken ? (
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
      <DocEditor features="notes" editable={false} initialContent={data.contentJson} className={editorClass} />
    );

  const warnModal = warnOpen && (
    <SubmitWarningModal member={{ id: data.mentee.id, name: fullName(data.mentee) }} onClose={() => setWarnOpen(false)} />
  );

  if (overlay) {
    const statusText =
      status === "saving" ? "Saving…" : status === "saved" ? "Saved" : status === "error" ? "Save failed, try again" : null;
    return (
      <div className="flex w-full min-w-0 flex-col gap-4">
        {warnModal}
        <div className="flex min-h-8 flex-wrap items-center gap-2">
          {data.canEdit ? (
            <div role="group" aria-label="Vibe" className="flex flex-wrap items-center gap-1.5">
              {VIBES.map((v) => {
                const Icon = VIBE_ICON[v];
                const active = vibe === v;
                return (
                  <button
                    key={v}
                    type="button"
                    onClick={() => pickVibe(v)}
                    aria-pressed={active}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-os-item border px-2.5 text-sm transition-colors",
                      active ? VIBE_META[v].pill : "border-os-container text-os-grey hover:bg-os-hover hover:text-foreground",
                    )}
                  >
                    <Icon className={cn("size-4", active ? "" : VIBE_META[v].ink)} aria-hidden />
                    {VIBE_META[v].label}
                  </button>
                );
              })}
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-sm text-foreground">
              {vibe ? (
                <>
                  <VibeIcon vibe={vibe} />
                  {VIBE_META[vibe].label}
                </>
              ) : (
                <span className="text-os-muted">No vibe yet</span>
              )}
            </span>
          )}
          {statusText && <span className="text-xs text-os-grey">{statusText}</span>}
        </div>
        {data.canWarn && vibe === "Bad" && (
          // The same size and shape as the vibe pills above, on its own line under them.
          <button
            type="button"
            onClick={() => setWarnOpen(true)}
            className="inline-flex h-8 w-fit items-center gap-1.5 rounded-os-item border border-os-container px-2.5 text-sm text-os-grey transition-colors hover:bg-os-hover hover:text-foreground"
          >
            <Flag className="size-4" aria-hidden />
            Submit a warning
          </button>
        )}
        {editor}
      </div>
    );
  }
  const rowPad = "px-3 sm:px-[54px]";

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
        <div className="flex items-center gap-1.5 flex-wrap">
          {VIBES.map((v) => {
            const Icon = VIBE_ICON[v];
            const active = vibe === v;
            const vibeButton = (
              <button
                key={v}
                type="button"
                onClick={() => pickVibe(v)}
                disabled={!data.canEdit}
                aria-pressed={active}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border transition",
                  "px-3.5 py-1.5 text-sm font-medium",
                  active
                    ? VIBE_META[v].pill
                    : "border-os-container text-os-grey hover:border-os-container-hi hover:text-foreground",
                  data.canEdit ? "" : "cursor-default opacity-70",
                )}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden />
                {VIBE_META[v].label}
              </button>
            );
            if (!data.canEdit) {
              return (
                <Tooltip
                  key={v}
                  content="Read only. Only the mentor or Core can set the vibe."
                  variant="rich"
                >
                  {/* Disabled buttons don't fire hover events; span captures them. */}
                  <span>{vibeButton}</span>
                </Tooltip>
              );
            }
            return vibeButton;
          })}
        </div>
        <span className={cn(bodyText, "ml-auto")}>
          {!data.canEdit
            ? "Read only"
            : status === "saving"
            ? "Saving…"
            : status === "saved"
            ? "Saved"
            : status === "error"
            ? "Save failed, try again"
            : null}
        </span>
      </div>

      {data.canWarn && vibe === "Bad" && (
        <div className={cn("flex flex-wrap items-center gap-3", rowPad)}>
          <span className={bodyText}>This week was marked concerning. Is this a participation concern?</span>
          <Button variant="secondary" size="xs" onClick={() => setWarnOpen(true)}>
            <Flag className="h-3.5 w-3.5" aria-hidden />
            Submit a warning
          </Button>
        </div>
      )}

      {/* Subtle rule between the structured vibe check and the free-text notes. */}
      <hr className="mx-3 border-0 border-t border-border/60 sm:mx-[54px]" />

      {editor}
    </>
  );

  return (
    <div className="flex flex-col gap-4 w-full min-w-0">
      {warnModal}
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 id={titleId} className={pageTitle}>
            Notes on {fullName(data.mentee)}
          </h1>
          {data.canWarn && (
            <Button variant="secondary" size="sm" onClick={() => setWarnOpen(true)}>
              <Flag className="h-3.5 w-3.5" aria-hidden />
              Submit a warning
            </Button>
          )}
        </div>
        <p className="text-base text-os-grey">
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

      <section className={cn(panel, "flex flex-col gap-4 py-6")}>{body}</section>
    </div>
  );
}
