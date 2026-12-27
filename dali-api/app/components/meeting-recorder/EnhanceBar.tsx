import { useRef, type ReactNode } from "react";
import { ListChecks, MoreHorizontal, Sparkles, Trash2 } from "lucide-react";
import { Link } from "react-router";
import { buttonClasses } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Menu, MenuItem } from "~/components/ui/floating";
import { enhanceWasUndone, useActionItemDraft, type ActionItemDraft } from "./action-item-draft";
import { BAR_ATTR } from "./block-dom";
import { BarTransition, type BarContent } from "./BarTransition";
import { CALL_AUDIO_OFF_DETAIL, micSilentDetail } from "./capture-warnings";
import { deriveRailState, ENHANCE_AGAIN_TIP } from "./RecordingRail";
import type { UseMeetingRecording } from "./use-meeting-recording";
import { Spinner } from "~/components/ui/Spinner";

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function BarShell({
  icon,
  title,
  detail,
  middle,
  actions,
  note,
}: {
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  middle?: ReactNode;
  actions?: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div role="region" aria-label="Recording progress" {...{ [BAR_ATTR]: "" }} className="border-b border-os-accent-ink/20 bg-os-accent-ink/5 px-4 py-2.5 sm:px-7">
      <div className="flex min-h-9 flex-wrap items-center gap-x-3.5 gap-y-2.5">
        {icon && <span className="text-os-accent-ink">{icon}</span>}
        <div aria-live="polite" className="flex min-w-[170px] flex-col">
          <span className="text-sm font-bold text-foreground">{title}</span>
          {detail && <span className="text-xs tabular-nums text-muted-foreground">{detail}</span>}
        </div>
        {middle}
        {actions && <div className="ml-auto flex items-center gap-1.5">{actions}</div>}
      </div>
      {note && <div className="mt-1.5 flex flex-col gap-0.5 text-xs text-muted-foreground empty:hidden">{note}</div>}
    </div>
  );
}

function ghost(onClick: () => void, label: string) {
  return (
    <button type="button" onClick={onClick} className={buttonClasses("ghost")}>
      {label}
    </button>
  );
}

function BarMenu({ rec, enhanceAgain }: { rec: UseMeetingRecording; enhanceAgain: () => void }) {
  if (!rec.canEdit) return null;
  return (
    <Menu align="right" ariaLabel="Actions for these notes" trigger={<IconButton label="Actions for these notes" icon={MoreHorizontal} />}>
      <MenuItem onSelect={enhanceAgain} label="Enhance again">
        <span className="flex flex-col text-left">
          <span>Enhance again</span>
          <span className="max-w-56 text-xs text-muted-foreground">{ENHANCE_AGAIN_TIP}</span>
        </span>
      </MenuItem>
      {rec.canDiscard && (
        <MenuItem destructive onSelect={() => void rec.discard()}>
          Discard recording
        </MenuItem>
      )}
    </Menu>
  );
}

function EnhanceErrorNote({ rec }: { rec: UseMeetingRecording }) {
  return rec.enhanceError ? <p>{rec.enhanceError}</p> : null;
}

function tasksBar(rec: UseMeetingRecording, draft: ActionItemDraft | null): BarContent {
  if (!draft) return null;

  if (draft.created !== null && !draft.stepVisible) {
    return {
      key: "tasks-created",
      node: (
        <BarShell
          icon={<ListChecks className="size-icon" aria-hidden />}
          title={`Added ${plural(draft.created, "task")}`}
          actions={
            draft.boardProjectId ? (
              <Link to={`/projects/${draft.boardProjectId}?tab=progress`} className={buttonClasses("ghost")}>
                View board
              </Link>
            ) : null
          }
        />
      ),
    };
  }

  if (!draft.stepVisible) return null;

  return {
    key: "tasks",
    node: (
      <BarShell
        icon={<ListChecks className="size-icon" aria-hidden />}
        title={plural(draft.untaskedCount, "suggested task")}
        middle={<p className="min-w-0 flex-1 text-sm text-muted-foreground">Check owners and dates, then add them.</p>}
        actions={
          <>
            {ghost(draft.dismiss, "Not now")}
            <button
              type="button"
              onClick={() => void draft.create()}
              disabled={draft.busy || draft.addableCount === 0}
              className={buttonClasses("primary")}
            >
              {draft.busy ? <Spinner label="Adding" className="text-current" /> : "Add all"}
            </button>
            <BarMenu rec={rec} enhanceAgain={() => void rec.enhanceNow()} />
          </>
        }
        note={
          <>
            {draft.created !== null && <p>Added {plural(draft.created, "task")}</p>}
            <EnhanceErrorNote rec={rec} />
          </>
        }
      />
    ),
  };
}

function ReviewTitle({ rec }: { rec: UseMeetingRecording }) {
  const last = useRef<string | null>(null);
  const text = `${plural(rec.pendingMarks.length, "suggestion")} from the transcript`;
  function jump() {
    const order = (rec.getNoteState?.()?.blocks ?? []).map((b) => b.id);
    const ids = rec.pendingMarks.map((m) => m.id);
    const sorted = order.length > 0 ? [...ids].sort((a, b) => rank(order, a) - rank(order, b)) : ids;
    if (sorted.length === 0) return;
    const at = last.current ? sorted.indexOf(last.current) : -1;
    const next = sorted[(at + 1) % sorted.length]!;
    last.current = next;
    rec.scrollToBlock(next);
  }
  return (
    <button type="button" onClick={jump} className="text-left text-sm font-bold text-foreground hover:underline">
      {text}
    </button>
  );
}

function rank(order: string[], id: string): number {
  const at = order.indexOf(id);
  return at === -1 ? Number.MAX_SAFE_INTEGER : at;
}

function ReviewNotes({ rec }: { rec: UseMeetingRecording }) {
  const verified = rec.enhanceNotes?.verified;
  const lines: string[] = [];
  if (verified && verified.droppedBlocks > 0) {
    lines.push(
      `${plural(verified.droppedBlocks, "addition")} couldn't be verified against the transcript and ${verified.droppedBlocks === 1 ? "was" : "were"} left out.`,
    );
  }
  if (verified && verified.droppedCites > 0) {
    lines.push(`${plural(verified.droppedCites, "citation")} didn't match the transcript and ${verified.droppedCites === 1 ? "was" : "were"} dropped.`);
  }
  if (rec.enhanceSkipped > 0) {
    lines.push(`${plural(rec.enhanceSkipped, "block")} changed while this ran and ${rec.enhanceSkipped === 1 ? "was" : "were"} left as typed.`);
  }
  if (lines.length === 0) return null;
  return (
    <>
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </>
  );
}

/**
 * The bar under the notebook tabs: what the recording dock and panel can't
 * carry. Mic warnings while recording, a failed or empty transcript, the
 * pending review's Keep all / Revert all, a stale preview, and the tasks step.
 * Recording, transcribing, ready and enhancing live in the dock and panel.
 */
export function EnhanceBar({ rec }: { rec: UseMeetingRecording }) {
  const state = deriveRailState(rec);
  const draft = useActionItemDraft();
  return <BarTransition content={barContent(rec, state, draft)} />;
}

function barContent(
  rec: UseMeetingRecording,
  state: ReturnType<typeof deriveRailState>,
  draft: ActionItemDraft | null,
): BarContent {
  switch (state) {
    case "recording":
      if (rec.noSound) {
        return {
          key: "noSound",
          node: rec.micDevice ? (
            <BarShell title="Your mic isn't picking up sound" detail={micSilentDetail(rec.micDevice)} />
          ) : (
            <BarShell title="No sound detected" detail="Nothing has been picked up so far. Stop and record again." />
          ),
        };
      }
      return rec.callAudioOff
        ? { key: "callAudioOff", node: <BarShell title="Call audio is off" detail={CALL_AUDIO_OFF_DETAIL} /> }
        : null;

    case "failed":
      return {
        key: "failed",
        node: (
          <BarShell
            title="Transcription failed"
            middle={<p className="min-w-0 flex-1 text-sm text-muted-foreground">{rec.error ?? "Something went wrong while transcribing."}</p>}
            actions={
              rec.canEdit ? (
                <>
                  {rec.canDiscard && (
                    <IconButton label="Discard recording" icon={Trash2} tone="destructive" onClick={() => void rec.discard()} />
                  )}
                  {rec.drives && !rec.finalized && (
                    <button type="button" onClick={() => void rec.retryProcessing()} className={buttonClasses("primary")}>
                      Try again
                    </button>
                  )}
                </>
              ) : null
            }
          />
        ),
      };

    case "enhanced":
      return enhanceWasUndone(rec) ? null : tasksBar(rec, draft);

    case "noSpeech":
      return {
        key: "noSpeech",
        node: <BarShell title="No speech was captured" detail="Nothing was transcribed from this recording. Discard it and record again." />,
      };

    case "pendingReview": {
      return {
        key: "review",
        node: (
          <BarShell
            icon={<Sparkles className="size-icon" aria-hidden />}
            title={<ReviewTitle rec={rec} />}
            middle={
              rec.canEdit ? (
                <p className="min-w-0 flex-1 text-sm text-muted-foreground">Edit any line to keep it. Your own lines stay as typed.</p>
              ) : null
            }
            actions={
              rec.canEdit ? (
                <>
                  {ghost(() => rec.revertAll(), "Revert all")}
                  <button type="button" onClick={() => rec.keepAll()} className={buttonClasses("primary")}>
                    Keep all
                  </button>
                  <BarMenu rec={rec} enhanceAgain={() => void rec.revertAllAndEnhanceAgain()} />
                </>
              ) : null
            }
            note={
              <>
                <ReviewNotes rec={rec} />
                <EnhanceErrorNote rec={rec} />
              </>
            }
          />
        ),
      };
    }

    case "stalePreview":
      return {
        key: "stale",
        node: (
          <BarShell
            title="Someone enhanced this note after your preview."
            actions={
              <>
                {ghost(rec.dismissStalePreview, "Cancel")}
                <button type="button" onClick={rec.reloadStalePreview} className={buttonClasses("primary")}>
                  Reload preview
                </button>
              </>
            }
          />
        ),
      };

    default:
      return null;
  }
}
