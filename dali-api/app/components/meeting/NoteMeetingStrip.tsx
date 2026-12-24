import { Mic, UserCheck } from "lucide-react";
import { RecordStartSheet } from "~/components/meeting-recorder/RecordStartSheet";
import type { UseMeetingRecording } from "~/components/meeting-recorder/use-meeting-recording";
import type { AttendanceRow } from "~/components/AttendanceChecklist";
import { Tooltip } from "~/components/ui/floating";
import { PAGE_BAR_BUTTON } from "~/components/shell/PageBar";
import { cn } from "~/lib/cn";
import { formatClock } from "~/components/meeting-recorder/transcript";
import type { StripRecorder } from "./MeetingStrip";
import type { HereCount } from "./attendance/panel-rows";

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

/** The recorder's way back into the page bar. The recording controls live in
 *  the floating dock (RecordingDock); once it is put away this is how it comes
 *  back: a microphone, or the live timer while a recording runs. It always
 *  carries the start sheet, which the dock's Start opens too. */
export function NoteRecordButton({
  rec,
  dockHidden,
  onShowDock,
}: {
  rec: UseMeetingRecording | null;
  dockHidden: boolean;
  onShowDock: () => void;
}) {
  const recorder = stripRecorderFor(rec);
  return (
    <>
      {dockHidden && recorder?.phase === "recording" && (
        <Tooltip content="Show recorder">
          <button
            type="button"
            onClick={onShowDock}
            aria-label="Show recorder"
            className="os-enter-rise inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--color-os-red)_55%,transparent)] bg-[color-mix(in_srgb,var(--color-os-red)_14%,transparent)] px-2.5 text-sm font-semibold text-destructive transition-colors hover:bg-[color-mix(in_srgb,var(--color-os-red)_22%,transparent)]"
          >
            <span className="h-2 w-2 animate-pulse rounded-full bg-destructive motion-reduce:animate-none" aria-hidden />
            <span data-testid="meeting-strip-timer" className="tabular-nums">
              {formatClock(recorder.elapsedSeconds)}
            </span>
          </button>
        </Tooltip>
      )}
      {dockHidden && recorder && recorder.phase !== "recording" && (
        <Tooltip content="Show recorder">
          <button type="button" onClick={onShowDock} aria-label="Show recorder" className={PAGE_BAR_BUTTON}>
            <Mic className="h-[18px] w-[18px]" aria-hidden />
          </button>
        </Tooltip>
      )}
      {rec && <RecordStartSheet rec={rec} />}
    </>
  );
}

/** Attendance as a page-bar button: the icon, the live count, pressed while
 *  the roster panel is open. */
export function NoteAttendanceButton({
  count,
  rosterOpen,
  onToggleRoster,
}: {
  count: HereCount;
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
          "flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors",
          rosterOpen
            ? "bg-[color-mix(in_srgb,var(--area)_12%,var(--color-os-card))] text-foreground"
            : "text-muted-foreground hover:bg-os-hover hover:text-foreground",
        )}
      >
        <UserCheck className="h-[18px] w-[18px]" aria-hidden />
        <span className="tabular-nums">{count.here} of {count.of}</span>
      </button>
    </Tooltip>
  );
}
