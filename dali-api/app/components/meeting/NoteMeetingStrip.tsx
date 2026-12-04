import { Loader2, Mic, Sparkles, UserCheck } from "lucide-react";
import { RecordStartSheet } from "~/components/meeting-recorder/RecordStartSheet";
import type { UseMeetingRecording } from "~/components/meeting-recorder/use-meeting-recording";
import type { AttendanceRow } from "~/components/AttendanceChecklist";
import { cn } from "~/lib/cn";
import { formatClock } from "~/components/meeting-recorder/transcript";
import type { StripRecorder } from "./MeetingStrip";
import { attendanceLabel, meetingPlaceLabel, meetingSubtitle, type MeetingStripSource } from "./meeting-strip-model";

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

const BTN =
  "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition-[background-color,border-color,color,transform] duration-100 ease-out motion-safe:active:scale-[0.97] motion-reduce:transition-none";
const SECONDARY = cn(BTN, "border border-os-container text-os-grey hover:border-os-container-hi hover:bg-os-hover hover:text-foreground");
const PRIMARY = cn(BTN, "bg-os-accent font-semibold text-os-bg hover:bg-os-accent-hover");

/** The meeting's identity and actions as a row inside the note's article —
 *  what the meeting strip used to be, without the page-wide band. */
export function NoteMeetingStrip({
  title,
  source,
  rows,
  rosterOpen,
  onToggleRoster,
  rec,
}: {
  title: string;
  source: MeetingStripSource;
  attendance: NoteStripAttendance;
  /** The live roster — shared with the here strip and the attendance panel. */
  rows: AttendanceRow[];
  rosterOpen: boolean;
  onToggleRoster: () => void;
  rec: UseMeetingRecording | null;
}) {
  const recorder = stripRecorderFor(rec);
  const recordedMinutes =
    recorder?.phase === "after" && rec ? Math.max(1, Math.round(rec.recordedSeconds / 60)) : null;
  const subtitle = meetingSubtitle({ startIso: source.startIso, place: meetingPlaceLabel(source), recordedMinutes });

  return (
    <div data-testid="meeting-strip" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p data-testid="meeting-strip-subtitle" className="min-w-0 truncate text-[13px] text-os-grey">
        <span className="font-medium text-foreground">{title}</span>
        <span aria-hidden> · </span>
        {subtitle}
      </p>
      <span className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onToggleRoster}
          aria-pressed={rosterOpen}
          className={cn(
            SECONDARY,
            rosterOpen && "border-[var(--area)] bg-[color-mix(in_srgb,var(--area)_12%,var(--color-os-card))] text-foreground",
          )}
        >
          <UserCheck className="h-3.5 w-3.5" aria-hidden />
          <span>Attendance</span>
          <span className="tabular-nums text-os-grey">{attendanceLabel(rows)}</span>
        </button>
        {recorder?.phase === "before" && (
          <button type="button" onClick={recorder.onRecord} className={PRIMARY}>
            <span aria-hidden className="h-2 w-2 rounded-full bg-os-red" />
            <span>Record</span>
          </button>
        )}
        {recorder?.phase === "recording" && (
          <button
            type="button"
            onClick={recorder.onToggleRail ?? recorder.onStop}
            aria-pressed={recorder.railOpen}
            className={cn(
              BTN,
              "border border-[color-mix(in_srgb,var(--color-os-red)_55%,transparent)] bg-[color-mix(in_srgb,var(--color-os-red)_14%,transparent)] font-semibold text-os-red hover:bg-[color-mix(in_srgb,var(--color-os-red)_22%,transparent)]",
            )}
          >
            <span className="h-2 w-2 animate-pulse rounded-full bg-os-red motion-reduce:animate-none" aria-hidden />
            <span className="sr-only">Recording</span>
            <span data-testid="meeting-strip-timer" className="tabular-nums">
              {formatClock(recorder.elapsedSeconds)}
            </span>
          </button>
        )}
        {recorder?.phase === "processing" && (
          <button type="button" onClick={recorder.onOpen} disabled={!recorder.onOpen} className={SECONDARY}>
            <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
            <span>Transcribing</span>
          </button>
        )}
        {recorder?.phase === "after" && (
          <>
            {recorder.onTranscript && (
              <button type="button" onClick={recorder.onTranscript} className={SECONDARY}>
                <Mic className="h-3.5 w-3.5" aria-hidden />
                <span>Transcript</span>
              </button>
            )}
            {recorder.onEnhance && (
              <button type="button" onClick={recorder.onEnhance} className={PRIMARY}>
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                <span>Enhance notes</span>
              </button>
            )}
          </>
        )}
      </span>
      {rec && <RecordStartSheet rec={rec} />}
    </div>
  );
}
