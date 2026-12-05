import { Loader2, Mic, Sparkles, UserCheck } from "lucide-react";
import { RecordStartSheet } from "~/components/meeting-recorder/RecordStartSheet";
import type { UseMeetingRecording } from "~/components/meeting-recorder/use-meeting-recording";
import type { AttendanceRow } from "~/components/AttendanceChecklist";
import { Tooltip } from "~/components/ui/floating";
import { PAGE_BAR_BUTTON } from "~/components/shell/PageBar";
import { cn } from "~/lib/cn";
import { formatClock } from "~/components/meeting-recorder/transcript";
import type { StripRecorder } from "./MeetingStrip";
import { attendanceLabel } from "./meeting-strip-model";

export type NoteStripAttendance = {
  meetingId: string;
  occurrenceStart: string;
  meetingLabel: string;
  canMark: boolean;
  walletConfigured: boolean;
  rows: AttendanceRow[];
};

export function stripRecorderFor(rec: UseMeetingRecording | null): StripRecorder | null {
  if (!rec || !rec.canShowRecorder) return null;
  const live = rec.phase === "starting" || rec.phase === "recording" || rec.phase === "stopping";
  if (live) {
    return {
      phase: "recording",
      elapsedSeconds: rec.elapsed,
      onToggleRail: () => rec.setOpen(!rec.open),
      railOpen: rec.open,
      onStop: rec.drives && rec.phase === "recording" ? () => void rec.stop() : undefined,
    };
  }
  if (rec.phase === "idle") return rec.canEdit ? { phase: "before", onRecord: () => rec.setOpen(true) } : null;
  if (rec.phase === "processing") return { phase: "processing", onOpen: () => rec.setOpen(true) };
  return {
    phase: "after",
    onTranscript: () => rec.setOpen(true),
    onEnhance:
      rec.canEdit && rec.hasTranscript && rec.aiEnabled && !rec.enhancedAt ? () => void rec.enhanceNow() : undefined,
  };
}

/** The recorder as page-bar icon buttons: Record, the live timer chip,
 *  Transcribing, then Transcript and Enhance. Carries the start sheet. */
export function NoteRecordButton({ rec }: { rec: UseMeetingRecording | null }) {
  const recorder = stripRecorderFor(rec);
  if (!recorder) return null;
  return (
    <>
      {recorder.phase === "before" && (
        <Tooltip content="Record">
          <button type="button" onClick={recorder.onRecord} aria-label="Record" className={PAGE_BAR_BUTTON}>
            <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-os-red" />
          </button>
        </Tooltip>
      )}
      {recorder.phase === "recording" && (
        <Tooltip content="Recording — open the panel">
          <button
            type="button"
            onClick={recorder.onToggleRail ?? recorder.onStop}
            aria-pressed={recorder.railOpen}
            aria-label="Recording"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--color-os-red)_55%,transparent)] bg-[color-mix(in_srgb,var(--color-os-red)_14%,transparent)] px-2.5 text-[13px] font-semibold text-os-red transition-colors hover:bg-[color-mix(in_srgb,var(--color-os-red)_22%,transparent)]"
          >
            <span className="h-2 w-2 animate-pulse rounded-full bg-os-red motion-reduce:animate-none" aria-hidden />
            <span data-testid="meeting-strip-timer" className="tabular-nums">
              {formatClock(recorder.elapsedSeconds)}
            </span>
          </button>
        </Tooltip>
      )}
      {recorder.phase === "processing" && (
        <Tooltip content="Transcribing">
          <button
            type="button"
            onClick={recorder.onOpen}
            disabled={!recorder.onOpen}
            aria-label="Transcribing"
            className={PAGE_BAR_BUTTON}
          >
            <Loader2 aria-hidden className="h-[18px] w-[18px] animate-spin motion-reduce:animate-none" />
          </button>
        </Tooltip>
      )}
      {recorder.phase === "after" && (
        <>
          {recorder.onTranscript && (
            <Tooltip content="Transcript">
              <button type="button" onClick={recorder.onTranscript} aria-label="Transcript" className={PAGE_BAR_BUTTON}>
                <Mic className="h-[18px] w-[18px]" />
              </button>
            </Tooltip>
          )}
          {recorder.onEnhance && (
            <Tooltip content="Enhance notes">
              <button
                type="button"
                onClick={recorder.onEnhance}
                aria-label="Enhance notes"
                className={cn(PAGE_BAR_BUTTON, "text-os-accent hover:text-os-accent")}
              >
                <Sparkles className="h-[18px] w-[18px]" />
              </button>
            </Tooltip>
          )}
        </>
      )}
      {rec && <RecordStartSheet rec={rec} />}
    </>
  );
}

/** Attendance as a page-bar button: the icon, the live count, pressed while
 *  the roster panel is open. */
export function NoteAttendanceButton({
  rows,
  rosterOpen,
  onToggleRoster,
}: {
  rows: AttendanceRow[];
  rosterOpen: boolean;
  onToggleRoster: () => void;
}) {
  return (
    <Tooltip content="Attendance">
      <button
        type="button"
        onClick={onToggleRoster}
        aria-pressed={rosterOpen}
        aria-label="Attendance"
        className={cn(
          "flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors",
          rosterOpen
            ? "bg-[color-mix(in_srgb,var(--area)_12%,var(--color-os-card))] text-foreground"
            : "text-os-grey hover:bg-os-hover hover:text-foreground",
        )}
      >
        <UserCheck className="h-[18px] w-[18px]" aria-hidden />
        <span className="tabular-nums">{attendanceLabel(rows)}</span>
      </button>
    </Tooltip>
  );
}
