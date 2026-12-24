import { useEffect, useRef, type ReactNode } from "react";
import { Check, Download, Mic, MonitorSpeaker, Pause, Play, Square, Trash2, X } from "lucide-react";
import { cn } from "~/lib/cn";
import { buttonClasses } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Tooltip } from "~/components/ui/floating/Tooltip";
import { formatClock } from "./transcript";
import { summarizeEnhanceMarks } from "./enhance-plan";
import { formatDateTime } from "./use-meeting-recording";
import type { UseMeetingRecording } from "./use-meeting-recording";
import type { Channel } from "./types";
import { RecordingTranscript } from "./RecordingTranscript";
import { LevelTrace } from "./LevelTrace";
import { describeProcessing } from "./processing-progress";
import { Spinner } from "~/components/ui/Spinner";
import { CALL_AUDIO_OFF_DETAIL, micSilentDetail } from "./capture-warnings";

export const ENHANCE_AGAIN_TIP = "Rebuilds the notes from the current text and the transcript.";

/** Stable id for the rail's own `<h2>` — ui/Drawer's narrow-canvas
 *  rendering passes this as `labelledBy` instead of rendering a second
 *  header on top of the rail's own. Safe as a fixed string: the wide sticky
 *  column and the narrow Drawer are never both mounted at once. */
export const RECORDING_RAIL_TITLE_ID = "recording-rail-title";

export type RailState =
  | "starting"
  | "recording"
  | "stopping"
  | "review"
  | "processing"
  | "failed"
  | "noSpeech"
  | "ready"
  | "generating"
  | "pendingReview"
  | "enhanced"
  | "inserted"
  | "stalePreview";

/** Maps the hook's phase + Enhance flags onto the named state in
 *  specs/archive/meeting-recording-rail.md Step 2's revised state table. Null while
 *  idle — there's no rail body for the start sheet. "pendingReview" is
 *  derived from the document (rec.pendingMarks), not a flag: Step 2,
 *  "Pending is derived from the document". */
export function deriveRailState(
  rec: Pick<UseMeetingRecording, "phase" | "insertedAt" | "stalePreview" | "enhanceBusy" | "pendingMarks" | "enhancedAt" | "hasTranscript">,
): RailState | null {
  if (rec.phase === "idle") return null;
  if (rec.phase !== "done") return rec.phase;
  if (!rec.hasTranscript) return "noSpeech";
  if (rec.stalePreview) return "stalePreview";
  if (rec.enhanceBusy) return "generating";
  if (rec.pendingMarks.length > 0) return "pendingReview";
  if (rec.enhancedAt) return "enhanced";
  if (rec.insertedAt) return "inserted";
  return "ready";
}

/** Whether a speaker was renamed after Enhance ran, so the enhanced notes'
 *  names (baked in at Enhance time) may no longer match the chips. */
function namesChangedSinceEnhance(rec: Pick<UseMeetingRecording, "speakersChangedAt" | "enhancedAt">): boolean {
  if (!rec.speakersChangedAt || !rec.enhancedAt) return false;
  return new Date(rec.speakersChangedAt).getTime() > new Date(rec.enhancedAt).getTime();
}

/** How many diarized speakers in this transcript have no name yet. */
function unassignedSpeakerCount(rec: Pick<UseMeetingRecording, "speakerKeys" | "speakers">): number {
  return rec.speakerKeys.filter((key) => !rec.speakers[key]).length;
}

/**
 * The Recording rail (specs/archive/meeting-recording-rail.md): one surface for
 * every state after Start. Wide canvas renders this sticky beside the
 * document; narrow canvas renders it inside ui/Drawer for every state except
 * the live ones. Purely presentational — `rec` carries all the state and
 * callbacks.
 */
export function RecordingRail({ rec }: { rec: UseMeetingRecording }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headerRef.current?.focus({ preventScroll: true });
  }, []);

  // The rail isn't a dialog (no focus trap), but Escape while focus is
  // inside it still closes it — e.g. after a citation chip moved focus to
  // the highlighted line (specs/archive/meeting-recording-rail.md "Accessibility").
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (!rootRef.current?.contains(document.activeElement)) return;
      rec.setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [rec]);

  const state = deriveRailState(rec);
  if (!state) return null;

  const following = Boolean(rec.remote && !rec.remote.ownerIsYou);
  const title = following ? `Recording · ${rec.remote!.ownerName}` : "Recording";
  const busyLabel = busyLabelFor(rec, state);

  return (
    <div ref={rootRef} role="complementary" aria-label="Recording" className="flex h-full min-h-0 flex-1 flex-col gap-3 p-4">
      <div className="flex flex-col gap-2">
        {/* The title, a pinging Live dot while it records, and Close. */}
        <div className="flex h-9 shrink-0 items-center justify-between gap-2">
          <h2
            id={RECORDING_RAIL_TITLE_ID}
            ref={headerRef}
            tabIndex={-1}
            className="flex items-center gap-2 text-sm font-bold text-foreground outline-none"
          >
            <Mic className="h-4 w-4 text-os-grey" aria-hidden />
            {title}
            {state === "recording" && (
              <span className="flex items-center gap-1.5 text-xs font-medium text-os-red">
                <span className="relative flex h-2 w-2" aria-hidden>
                  <span className="absolute inset-0 animate-ping rounded-full bg-os-red opacity-60 motion-reduce:animate-none" />
                  <span className="relative h-2 w-2 rounded-full bg-os-red" />
                </span>
                Live
              </span>
            )}
          </h2>
          <IconButton label="Close" icon={X} onClick={() => rec.setOpen(false)} />
        </div>
        <RailSteps state={state} />
        {/* "Kept N changes."/"Reverted N changes." — a dedicated live region
            so Keep all/Revert all announce that exact sentence (specs/
            meeting-recording-rail.md Step 2 Accessibility) separately from
            the status line's own recount. */}
        <p aria-live="polite" className="sr-only">
          {rec.reviewAnnouncement}
        </p>
        {!busyLabel && (
          <>
            {/* While this device records, the body carries the red label and
                the big clock; the status line would say the same thing twice. */}
            {!(state === "recording" && rec.drives) && (
              <p key={`status-${state}`} aria-live="polite" className="os-enter-rise text-sm text-muted-foreground">
                {statusLineFor(rec, state)}
              </p>
            )}
            {state !== "recording" && (
              <div key={`actions-${state}`} className="os-enter-rise">
                <RailActions rec={rec} state={state} />
              </div>
            )}
          </>
        )}
      </div>
      {busyLabel ? (
        // A wait is the whole panel: one large spinner where the content will
        // be, with only the way out (Cancel, Discard) under it.
        <div
          key={`busy-${state}`}
          className="os-enter-rise flex min-h-0 flex-1 flex-col items-center justify-center gap-5 pb-10 text-center"
        >
          <Spinner label={busyLabel} size="lg" />
          {state === "processing" && <ProcessingProgress rec={rec} />}
          {rec.remote && (
            <p className="text-xs text-os-muted">{rec.remote.ownerIsYou ? "Another device" : rec.remote.ownerName}</p>
          )}
          <RailActions rec={rec} state={state} />
        </div>
      ) : (
        <>
          <div key={`body-${state}`} className="os-enter-rise flex flex-col gap-3 empty:hidden">
            <RailBody rec={rec} state={state} />
            {state === "recording" && <RailActions rec={rec} state={state} />}
          </div>
          {rec.hasTranscript && <RecordingTranscript rec={rec} />}
        </>
      )}
    </div>
  );
}

/** Where transcribing actually is: the stage, how far through the audio, and
 *  a bar that only moves forward. */
function ProcessingProgress({ rec }: { rec: UseMeetingRecording }) {
  const d = describeProcessing(rec.processingStage ?? "starting", rec.progress);
  return (
    <div data-testid="processing-progress" className="flex w-full max-w-[16rem] flex-col items-center gap-2">
      <p className="text-sm font-medium text-foreground">{d.title}</p>
      <p className="text-xs tabular-nums text-muted-foreground">{d.detail}</p>
      <div className="h-1 w-full overflow-hidden rounded-full bg-os-container" aria-hidden>
        <div
          className="h-full rounded-full bg-[var(--area)] transition-[width] duration-500 ease-out"
          style={{ width: `${Math.round(d.fraction * 100)}%` }}
        />
      </div>
      <p className="text-xs text-os-muted">You can leave this page. It usually takes a few minutes.</p>
    </div>
  );
}

const RAIL_STEPS = ["Record", "Transcribe", "Notes"] as const;

/** Where in Record → Transcribe → Notes a rail state sits; the count of
 *  completed steps, so `enhanced` (3) means every beat is done. */
export function railStepAt(state: RailState): number {
  switch (state) {
    case "starting":
    case "recording":
    case "stopping":
    case "review":
      return 0;
    case "processing":
    case "failed":
    case "noSpeech":
      return 1;
    case "ready":
    case "generating":
    case "inserted":
    case "stalePreview":
      return 2;
    case "pendingReview":
    case "enhanced":
      return 3;
  }
}

/** The rail's three beats as a slim progress header, so the panel always says
 *  where the recording is in its lifecycle. */
function RailSteps({ state }: { state: RailState }) {
  const at = railStepAt(state);
  return (
    <ol data-testid="rail-steps" className="flex items-center gap-1.5">
      {RAIL_STEPS.map((s, i) => {
        const done = i < at;
        const now = i === at;
        return (
          <li key={s} className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span
              className={cn(
                "h-1 rounded-full transition-colors",
                done
                  ? "bg-[var(--area)]"
                  : now
                    ? state === "recording" && i === 0
                      ? "bg-os-red"
                      : "bg-[color-mix(in_srgb,var(--area)_45%,transparent)]"
                    : "bg-os-container",
              )}
            />
            <span
              className={cn(
                "flex items-center gap-1 text-[11px]",
                now ? "font-semibold text-foreground" : done ? "text-os-grey" : "text-os-muted",
              )}
            >
              {done && <Check strokeWidth={2.5} className="h-3 w-3 text-[var(--area)]" aria-hidden />}
              {s}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** "last audio 4 min ago" / "last audio just now" / "no audio yet" — a
 *  follower's cue for whether the owner's device is still actually
 *  uploading, not just that the row says Recording. */
function lastAudioLabel(lastChunkAt: string | null | undefined): string {
  if (!lastChunkAt) return "no audio yet";
  const seconds = Math.floor((Date.now() - new Date(lastChunkAt).getTime()) / 1000);
  if (seconds < 60) return "last audio just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `last audio ${minutes} min ago`;
  return `last audio ${Math.floor(minutes / 60)} hr ago`;
}

function nativeStartStuck(rec: UseMeetingRecording): boolean {
  return rec.useDesktopApp && rec.captureMode === "desktop" && rec.appUnreachable && rec.drives;
}

function appHandoffStuck(rec: UseMeetingRecording): boolean {
  return !rec.useDesktopApp && rec.captureMode === "desktop" && rec.appUnreachable;
}

function startingStatus(rec: UseMeetingRecording): string {
  if (nativeStartStuck(rec)) return "Recording didn't start.";
  if (appHandoffStuck(rec)) return "The DALI OS app didn't respond.";
  if (rec.captureMode === "desktop" && !rec.useDesktopApp) return "Opening the DALI OS app…";
  return "Starting…";
}

/** What a rail state is waiting for, or null when it is not a plain wait.
 *  Waits take over the whole panel as a spinner instead of a status line. */
export function busyLabelFor(rec: UseMeetingRecording, state: RailState): string | null {
  switch (state) {
    case "starting": {
      const text = startingStatus(rec);
      return text.endsWith("…") ? text.slice(0, -1) : null;
    }
    case "stopping":
      return rec.stopStuck ? null : "Stopping";
    case "processing":
      return "Transcribing";
    case "generating":
      return "Reading your notes and the transcript";
    default:
      return null;
  }
}

/** Exported for the top-bar narrow-canvas live Popover, which shows the same
 *  status line text beside its own meters + Stop. */
export function statusLineFor(rec: UseMeetingRecording, state: RailState): ReactNode {
  if (state === "recording") {
    const following = Boolean(rec.remote && !rec.remote.ownerIsYou);
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-destructive" />
        {formatClock(rec.elapsed)}
        {rec.remote && (
          <span className="text-muted-foreground">
            · {rec.remote.ownerIsYou ? "another device" : rec.remote.ownerName}
            {following && ` · ${lastAudioLabel(rec.lastChunkAt)}`}
          </span>
        )}
      </span>
    );
  }

  let text: string;
  switch (state) {
    case "starting":
      text = startingStatus(rec);
      break;
    case "stopping":
      text = rec.stopStuck ? "The DALI OS app hasn't confirmed the stop." : "Stopping…";
      break;
    case "review":
      text = `Paused at ${formatClock(rec.recordedSeconds)}.`;
      break;
    case "processing":
      text = "Transcribing and labeling speakers. Usually a few minutes.";
      break;
    case "failed":
      text = rec.error ?? "Recording failed.";
      break;
    case "noSpeech":
      text = "No speech was captured. Discard this recording and record again.";
      break;
    case "ready": {
      const n = rec.speakerKeys.length;
      text = n > 0 ? `Transcript ready. ${n} speaker${n === 1 ? "" : "s"}.` : "Transcript ready.";
      break;
    }
    case "generating":
      text = "Reading your notes and the transcript…";
      break;
    case "pendingReview": {
      const { changed, added, removed } = summarizeEnhanceMarks(rec.pendingMarks, rec.enhanceNotes?.priorBlocks);
      const parts: string[] = [];
      if (changed > 0) parts.push(`${changed} changed`);
      if (added > 0) parts.push(`${added} added`);
      if (removed > 0) parts.push(`${removed} removed`);
      const who = rec.enhancedByName ? `${rec.enhancedByName} enhanced` : "Enhanced";
      text = `${who} this note: ${parts.join(", ") || "no changes left"}.`;
      if (rec.enhanceSkipped > 0) {
        text += ` ${rec.enhanceSkipped} block${rec.enhanceSkipped === 1 ? "" : "s"} changed while this ran and were left as typed.`;
      }
      break;
    }
    case "enhanced":
      text = `Enhanced ${rec.enhancedAt ? formatDateTime(rec.enhancedAt) : ""}${rec.enhancedByName ? ` by ${rec.enhancedByName}` : ""}.`;
      if (rec.reviewedAt) text += " Reviewed.";
      if (namesChangedSinceEnhance(rec)) {
        text += " Names changed since these notes were written. Enhance again to update them.";
      }
      break;
    case "inserted":
      text = rec.aiEnabled
        ? "Transcript inserted. Enhance can still write notes from it. Discarding only removes the recording, not what was inserted."
        : "Transcript inserted. Discarding only removes the recording, not what was inserted.";
      break;
    case "stalePreview":
      text = "Someone enhanced this note after your preview.";
      break;
    default:
      text = "";
  }
  const where = rec.remote ? (rec.remote.ownerIsYou ? "another device" : rec.remote.ownerName) : null;
  // A wait is drawn as a spinner, not as a sentence ending in an ellipsis.
  if (text.endsWith("…")) {
    return (
      <span className="inline-flex items-center gap-2">
        <Spinner label={text.slice(0, -1)} />
        {where && <span>{where}</span>}
      </span>
    );
  }
  // Transcribing takes minutes, so its spinner keeps the sentence that says so.
  if (state === "processing") {
    return (
      <span className="inline-flex items-start gap-2">
        <Spinner label="Transcribing" />
        <span>{text}{where ? ` · ${where}` : ""}</span>
      </span>
    );
  }
  return where ? `${text} · ${where}` : text;
}

/** "starting"/"recording" for a follower (not the owner's own device): Stop
 *  for any editor, Discard for Core — the owner's buttons are plain Cancel/
 *  Stop above since they always drive their own recording. */
function FollowerLiveActions({ rec }: { rec: UseMeetingRecording }) {
  if (!rec.canStopOthers && !rec.canDiscard) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {rec.canStopOthers && (
        <button type="button" onClick={() => void rec.stop()} className={buttonClasses("secondary", "sm")}>
          <Square className="h-3 w-3 fill-current" /> Stop
        </button>
      )}
      {rec.canDiscard && (
        <IconButton label="Discard recording" icon={Trash2} tone="destructive" onClick={() => void rec.discard()} />
      )}
    </div>
  );
}

function RailActions({ rec, state }: { rec: UseMeetingRecording; state: RailState }) {
  switch (state) {
    case "starting":
      if (nativeStartStuck(rec)) {
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <IconButton label="Cancel" icon={Trash2} tone="destructive" onClick={rec.cancelStart} />
            <button type="button" onClick={() => void rec.retryDesktopStart()} className={buttonClasses("primary", "sm")}>
              Try again
            </button>
          </div>
        );
      }
      if (appHandoffStuck(rec)) {
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <IconButton label="Cancel" icon={Trash2} tone="destructive" onClick={rec.cancelStart} />
            <a href="/download" className={buttonClasses("secondary", "sm")}>
              <Download className="h-3.5 w-3.5" /> Get the app
            </a>
            <button type="button" onClick={rec.switchToBrowserAfterUnreachable} className={buttonClasses("primary", "sm")}>
              Record in this browser instead
            </button>
          </div>
        );
      }
      if (rec.drives) {
        return (
          <button type="button" onClick={rec.cancelStart} className={buttonClasses("secondary", "sm")}>
            Cancel
          </button>
        );
      }
      return <FollowerLiveActions rec={rec} />;

    case "recording":
      if (rec.drives) {
        return (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void rec.stop()} className={cn(buttonClasses("secondary", "md"), "h-9 shrink-0")}>
              <Pause className="h-3.5 w-3.5" aria-hidden /> Pause
            </button>
            <button
              type="button"
              onClick={() => void rec.stopAndTranscribe()}
              className="flex h-9 flex-1 items-center justify-center gap-2 rounded-lg border border-[color-mix(in_srgb,var(--color-os-red)_55%,transparent)] bg-[color-mix(in_srgb,var(--color-os-red)_14%,transparent)] text-sm font-semibold text-os-red transition-[background-color,transform] duration-100 ease-out hover:bg-[color-mix(in_srgb,var(--color-os-red)_22%,transparent)] motion-safe:active:scale-[0.98] motion-reduce:transition-none"
            >
              <Square className="h-3 w-3 fill-current" aria-hidden /> Stop
            </button>
          </div>
        );
      }
      return <FollowerLiveActions rec={rec} />;

    case "stopping":
      if (!rec.stopStuck) return null;
      if (rec.drives) {
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <IconButton label="Discard recording" icon={Trash2} tone="destructive" onClick={() => void rec.discard()} />
            <button type="button" onClick={() => void rec.finishAndTranscribe()} className={buttonClasses("primary", "sm")}>
              Transcribe anyway
            </button>
          </div>
        );
      }
      if (!rec.canStopOthers) return null;
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          {rec.canDiscard && (
            <IconButton label="Discard recording" icon={Trash2} tone="destructive" onClick={() => void rec.discard()} />
          )}
          <button type="button" onClick={() => void rec.finishAndTranscribe()} className={buttonClasses("primary", "sm")}>
            Transcribe anyway
          </button>
        </div>
      );

    case "review":
      if (!rec.canEdit || !rec.drives) return null;
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => void rec.resume()} className={buttonClasses("secondary", "sm")}>
            <Play className="h-3.5 w-3.5" aria-hidden /> Resume
          </button>
          <IconButton label="Discard recording" icon={Trash2} tone="destructive" onClick={() => void rec.discard()} />
          <button type="button" onClick={() => void rec.finishAndTranscribe()} className={buttonClasses("primary", "sm")}>
            Stop and transcribe
          </button>
        </div>
      );

    case "processing":
      return rec.canDiscard ? (
        <IconButton label="Discard recording" icon={Trash2} tone="destructive" onClick={() => void rec.discard()} />
      ) : null;

    case "noSpeech":
      return rec.canDiscard ? (
        <IconButton label="Discard recording" icon={Trash2} tone="destructive" onClick={() => void rec.discard()} />
      ) : null;

    case "failed":
      if (!rec.canEdit) return null;
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          {rec.canDiscard && <IconButton label="Discard recording" icon={Trash2} tone="destructive" onClick={() => void rec.discard()} />}
          {rec.drives && !rec.finalized && (
            <button type="button" onClick={() => void rec.retryProcessing()} className={buttonClasses("primary", "sm")}>
              Try again
            </button>
          )}
        </div>
      );

    case "ready": {
      if (!rec.canEdit) return null;
      const label = !rec.aiEnabled ? "Insert transcript" : rec.currentlyUntouched() ? "Write notes" : "Enhance notes";
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          {rec.canDiscard && (
            <IconButton label="Discard recording" icon={Trash2} tone="destructive" onClick={() => void rec.discard()} disabled={rec.busy} />
          )}
          {rec.aiEnabled && (
            <button
              type="button"
              onClick={() => rec.insert(null)}
              disabled={rec.busy}
              className={buttonClasses("secondary", "sm")}
            >
              Insert transcript
            </button>
          )}
          <button
            type="button"
            onClick={!rec.aiEnabled ? () => rec.insert(null) : () => void rec.enhanceNow()}
            disabled={!rec.hasTranscript || rec.busy}
            className={buttonClasses("primary", "sm")}
          >
            {label}
          </button>
        </div>
      );
    }

    case "generating":
      return (
        <button type="button" onClick={rec.cancelEnhanceGenerating} className={buttonClasses("secondary", "sm")}>
          Cancel
        </button>
      );

    case "enhanced":
      if (!rec.canEdit) return null;
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          {rec.canDiscard && <IconButton label="Discard recording" icon={Trash2} tone="destructive" onClick={() => void rec.discard()} />}
          <Tooltip content={ENHANCE_AGAIN_TIP} variant="rich">
            <button type="button" onClick={() => void rec.enhanceNow()} className={buttonClasses("primary", "sm")}>
              Enhance again
            </button>
          </Tooltip>
        </div>
      );

    case "inserted":
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          {rec.canDiscard && <IconButton label="Discard recording" icon={Trash2} tone="destructive" onClick={() => void rec.discard()} />}
          {rec.aiEnabled && rec.canEdit && (
            <button
              type="button"
              onClick={() => void rec.enhanceNow()}
              disabled={!rec.hasTranscript || rec.busy}
              className={buttonClasses("primary", "sm")}
            >
              Enhance notes
            </button>
          )}
        </div>
      );

    case "stalePreview":
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={rec.dismissStalePreview} className={buttonClasses("secondary", "sm")}>
            Cancel
          </button>
          <button type="button" onClick={rec.reloadStalePreview} className={buttonClasses("primary", "sm")}>
            Reload preview
          </button>
        </div>
      );

    default:
      return null;
  }
}

function RailBody({ rec, state }: { rec: UseMeetingRecording; state: RailState }) {
  return (
    <>
      {rec.enhanceError && state !== "generating" && (
        <p role="alert" className="text-sm text-destructive">
          {rec.enhanceError}
        </p>
      )}
      {railBodyFor(rec, state)}
    </>
  );
}

function railBodyFor(rec: UseMeetingRecording, state: RailState): ReactNode {
  switch (state) {
    case "starting":
      if (nativeStartStuck(rec)) {
        return (
          <p className="rounded-xl bg-os-raised px-3 py-3 text-sm text-foreground border border-os-container">
            If it keeps happening, quit and reopen the DALI OS app.
          </p>
        );
      }
      return appHandoffStuck(rec) ? (
        <p className="rounded-xl bg-os-raised px-3 py-3 text-sm text-foreground border border-os-container">
          Update the DALI OS app, or record in this browser.
        </p>
      ) : null;

    case "recording":
      return <RecordingBody rec={rec} />;

    case "stopping":
      return rec.stopStuck ? (
        <p className="rounded-xl bg-os-raised px-3 py-3 text-sm text-foreground border border-os-container">
          The app may have quit before it finished uploading.
        </p>
      ) : null;

    case "review":
      return rec.error ? <p className="rounded-xl bg-os-raised px-3 py-3 text-sm text-foreground border border-os-container">{rec.error}</p> : null;

    case "ready": {
      const unnamed = unassignedSpeakerCount(rec);
      return unnamed > 0 ? (
        <p className="rounded-lg bg-[color-mix(in_srgb,var(--color-os-amber)_12%,transparent)] px-3 py-2 text-xs leading-5 text-os-amber">
          {unnamed} speaker{unnamed === 1 ? "" : "s"} unnamed. Name them first so the notes use real names.
        </p>
      ) : null;
    }

    default:
      return null;
  }
}

const CHANNEL_META: Record<Channel, { label: string; icon: typeof Mic }> = {
  mic: { label: "Microphone", icon: Mic },
  call: { label: "Call audio", icon: MonitorSpeaker },
};

/** Exported for the top-bar narrow-canvas live Popover. */
export function RecordingBody({ rec }: { rec: UseMeetingRecording }) {
  return (
    <div className="flex flex-col gap-4 border-t border-os-container pt-4">
      <div>
        <p className="flex items-center gap-1.5 text-xs font-semibold text-os-red">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-os-red motion-reduce:animate-none" aria-hidden />
          Recording
        </p>
        <p className="mt-1 font-heading text-[34px] font-semibold leading-none tabular-nums text-foreground">
          {formatClock(rec.elapsed)}
        </p>
        {rec.remote && (
          <p className="mt-1.5 text-xs text-os-muted">
            {rec.remote.ownerIsYou ? "Another device" : rec.remote.ownerName}
          </p>
        )}
      </div>
      {rec.noSound && (
        <p className="text-sm text-destructive">
          {rec.micDevice ? micSilentDetail(rec.micDevice) : "No sound detected. Stop and record again."}
        </p>
      )}
      {!rec.noSound && rec.callAudioOff && <p className="text-sm text-muted-foreground">{CALL_AUDIO_OFF_DETAIL}</p>}
      {rec.captureMode === "browser" ? (
        rec.channelsActive.length > 0 && (
          <ul className="flex flex-col gap-2.5">
            {rec.channelsActive.map((ch) => {
              const meta = CHANNEL_META[ch];
              return (
                <li key={ch} className="flex items-center gap-2.5">
                  <meta.icon className="h-4 w-4 shrink-0 text-os-grey" aria-hidden />
                  <span className="w-[76px] shrink-0 text-xs text-os-grey">{meta.label}</span>
                  <LevelTrace level={rec.levels[ch] ?? 0} />
                  {rec.stalled[ch] && <span className="shrink-0 text-xs text-destructive">Upload stalled</span>}
                </li>
              );
            })}
          </ul>
        )
      ) : (
        <p className="text-sm text-foreground">Recording via the DALI OS app.</p>
      )}
    </div>
  );
}
