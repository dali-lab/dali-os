import type { ReactNode } from "react";
import { Mic, Pause, Play, ScrollText, Sparkles, Square, X } from "lucide-react";
import { Tooltip } from "~/components/ui/floating";
import { HuntSpot } from "~/components/activities/HuntSpot";
import { Spinner } from "~/components/ui/Spinner";
import { cn } from "~/lib/cn";
import { useLevelHistory } from "./LevelTrace";
import { busyLabelFor, deriveRailState } from "./RecordingRail";
import { formatClock } from "./transcript";
import type { UseMeetingRecording } from "./use-meeting-recording";

/** Whether the dock has anything to offer this viewer: the recorder for those
 *  who can record, and the transcript for anyone once there is one. */
export function dockHasContent(rec: UseMeetingRecording | null): rec is UseMeetingRecording {
  return Boolean(rec && rec.canShowRecorder && (rec.canEdit || rec.hasTranscript));
}

const PILL =
  "flex h-9 items-center justify-center rounded-full transition-[background-color,color,transform] duration-100 ease-out motion-safe:active:scale-[0.96] motion-reduce:transition-none";

function PillButton({
  label,
  onClick,
  pressed,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          PILL,
          "w-9 disabled:opacity-40",
          pressed ? "bg-os-hover-strong text-foreground" : "text-muted-foreground hover:bg-os-hover hover:text-foreground",
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

/** Five bars that rise and fall with what the input is actually hearing: each
 *  is one of the last five readings, so silence rests flat and speech moves them. */
function LevelBars({ level, active }: { level: number; active: boolean }) {
  const history = useLevelHistory(level, 5, 140);
  return (
    <span data-testid="dock-bars" className="flex h-4 items-center gap-[3px]" aria-hidden>
      {history.map((v, i) => (
        <span
          key={i}
          data-level={v.toFixed(2)}
          className={cn(
            "h-4 w-[3px] origin-center rounded-full transition-[transform,background-color] duration-150 ease-out",
            active ? "bg-destructive" : "bg-os-container-hi",
          )}
          style={{ transform: `scaleY(${active ? Math.max(0.2, v) : 0.2})` }}
        />
      ))}
    </span>
  );
}

/**
 * The recording toolbar: one floating pill at the foot of the note. Start
 * recording, then the live timer with its level bars, Pause and Stop, a toggle
 * for the recording panel, and Enhance once there is a transcript. Close puts it
 * away; the page bar's microphone brings it back.
 */
export function RecordingDock({ rec, onDismiss }: { rec: UseMeetingRecording; onDismiss: () => void }) {
  const state = deriveRailState(rec);
  const busyLabel = state ? busyLabelFor(rec, state) : null;
  const level = Math.max(rec.levels.mic ?? 0, rec.levels.call ?? 0);
  const canEnhance =
    rec.canEdit && rec.aiEnabled && rec.hasTranscript && !busyLabel && state !== "recording" && state !== "failed";
  const panelLabel = rec.hasTranscript ? "transcript" : "recording";

  return (
    <div
      role="toolbar"
      aria-label="Recording"
      className="os-enter-rise pointer-events-auto flex max-w-full items-center gap-1 rounded-full border border-border bg-popover p-1 shadow-[0_12px_32px_var(--color-os-shadow)]"
    >
      {state === null && rec.canEdit && (
        <button
          type="button"
          onClick={() => rec.setOpen(true)}
          className={cn(PILL, "gap-2 px-3.5 text-sm font-semibold text-foreground hover:bg-os-hover")}
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-white">
            <Mic className="h-[11px] w-[11px]" strokeWidth={2.5} aria-hidden />
          </span>
          Start recording
        </button>
      )}

      {busyLabel && (
        <span className="flex h-9 items-center px-3">
          <Spinner label={busyLabel} />
        </span>
      )}

      {/* Recording: the live bars and timer, then Pause (a stop you can resume)
          and Stop (the end: it goes straight to transcribing). */}
      {state === "recording" && (
        <span className="flex items-center gap-2 pl-3 pr-2">
          <LevelBars level={level} active />
          <span data-testid="dock-timer" className="text-sm font-medium tabular-nums text-muted-foreground">
            {formatClock(rec.elapsed)}
          </span>
        </span>
      )}
      {state === "recording" && rec.drives && (
        <PillButton label="Pause recording" onClick={() => void rec.stop()}>
          <Pause className="h-[15px] w-[15px]" aria-hidden />
        </PillButton>
      )}
      {state === "recording" && (rec.drives || rec.canStopOthers) && (
        <PillButton label="Stop recording" onClick={() => void rec.stopAndTranscribe()}>
          <Square className="h-[13px] w-[13px]" fill="currentColor" aria-hidden />
        </PillButton>
      )}

      {/* Paused: the bars rest, Resume picks the recording back up, Stop ends it. */}
      {state === "review" && (
        <span className="flex items-center gap-2 pl-3 pr-2">
          <LevelBars level={0} active={false} />
          <span data-testid="dock-timer" className="text-sm font-medium tabular-nums text-muted-foreground">
            {formatClock(rec.recordedSeconds)}
          </span>
        </span>
      )}
      {state === "review" && rec.canEdit && rec.drives && (
        <>
          <PillButton label="Resume recording" onClick={() => void rec.resume()}>
            <Play className="h-[15px] w-[15px]" aria-hidden />
          </PillButton>
          <PillButton label="Stop recording" onClick={() => void rec.finishAndTranscribe()}>
            <Square className="h-[13px] w-[13px]" fill="currentColor" aria-hidden />
          </PillButton>
        </>
      )}

      {state !== null && (
        <PillButton
          label={rec.open ? `Hide ${panelLabel}` : `Show ${panelLabel}`}
          onClick={() => rec.setOpen(!rec.open)}
          pressed={rec.open}
        >
          <ScrollText className="h-[15px] w-[15px]" aria-hidden />
        </PillButton>
      )}

      {/* Enhance opens out of the pill once there is something to enhance. */}
      <span
        inert={!canEnhance}
        className={cn(
          "grid transition-[grid-template-columns,opacity] duration-200 ease-out motion-reduce:transition-none",
          canEnhance ? "grid-cols-[1fr] opacity-100" : "grid-cols-[0fr] opacity-0",
        )}
      >
        <span className="overflow-hidden">
          <button
            type="button"
            onClick={() => void rec.enhanceNow()}
            disabled={rec.busy || rec.enhanceBusy}
            className={cn(
              PILL,
              "gap-1.5 whitespace-nowrap bg-os-accent px-3.5 text-sm font-semibold text-os-on-accent hover:bg-os-accent-hover disabled:opacity-60",
            )}
          >
            {rec.enhanceBusy ? <Spinner label="Enhancing" className="text-current" /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />}
            {rec.enhancedAt ? "Enhance again" : "Enhance notes"}
          </button>
        </span>
      </span>

      <HuntSpot spot="recording-start" recheck={state} />

      <span className="mx-0.5 h-5 w-px bg-muted" aria-hidden />
      <PillButton label="Hide recorder" onClick={onDismiss}>
        <X className="h-[15px] w-[15px]" aria-hidden />
      </PillButton>
    </div>
  );
}
