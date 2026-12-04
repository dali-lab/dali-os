import { RecordStartSheet } from "~/components/meeting-recorder/RecordStartSheet";
import type { UseMeetingRecording } from "~/components/meeting-recorder/use-meeting-recording";
import type { AttendanceRow } from "~/components/AttendanceChecklist";
import { MeetingStrip, type StripRecorder } from "./MeetingStrip";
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

export function NoteMeetingStrip({
  title,
  source,
  attendance,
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
  return (
    <MeetingStrip
      title={title}
      subtitle={meetingSubtitle({ startIso: source.startIso, place: meetingPlaceLabel(source), recordedMinutes })}
      attendance={{ label: attendanceLabel(rows), onClick: onToggleRoster, active: rosterOpen }}
      recorder={recorder}
    >
      {rec && <RecordStartSheet rec={rec} />}
    </MeetingStrip>
  );
}
