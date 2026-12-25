import type { ReactNode } from "react";
import { Link } from "react-router";
import { CalendarDays, FileText, Loader2, Mic, Square, UserCheck } from "lucide-react";
import { AreaTile } from "~/components/shell/AreaTile";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { formatClock } from "~/components/meeting-recorder/transcript";
import { buttonClasses } from "~/components/ui/Button";

export type StripRecorder =
  | { phase: "before"; onRecord: () => void }
  | {
      phase: "recording";
      elapsedSeconds: number;
      onStop?: () => void;
      /** When set, the live chip opens the recording panel instead of stopping;
       *  Stop lives in the panel. */
      onToggleRail?: () => void;
      railOpen?: boolean;
    }
  | { phase: "processing"; onOpen?: () => void }
  | { phase: "after"; onTranscript?: () => void; onEnhance?: () => void };

export type StripAttendance = { label: string; onClick?: () => void; to?: string; active?: boolean };

const BTN = "h-[38px] rounded-lg px-3.5";

export function MeetingStrip({
  title,
  subtitle,
  attendance,
  recorder,
  noteHref,
  children,
}: {
  title: string;
  subtitle: string;
  attendance: StripAttendance | null;
  recorder: StripRecorder | null;
  noteHref?: string | null;
  children?: ReactNode;
}) {
  const { actionIcon } = useOsChrome();
  const secondary = cn(buttonClasses("secondary"), BTN);
  const primary = buttonClasses("primary", "md", BTN);

  const attendanceContent = (
    <>
      <UserCheck className={actionIcon} />
      <span>Attendance</span>
      {attendance?.label && <span className="tabular-nums text-muted-foreground">{attendance.label}</span>}
    </>
  );

  return (
    <div
      data-testid="meeting-strip"
      className="flex min-h-[60px] shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border bg-card px-4 py-2 md:h-[60px] md:flex-nowrap md:px-5 md:py-0"
    >
      <div className="flex min-w-0 items-center gap-3">
        <AreaTile areaKey="calendar" size={32} icon={CalendarDays} />
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-semibold text-foreground">{title}</span>
          <span data-testid="meeting-strip-subtitle" className="truncate text-xs text-muted-foreground">
            {subtitle}
          </span>
        </div>
      </div>
      <div data-testid="meeting-strip-actions" className="flex w-full flex-wrap items-center gap-2 md:w-auto md:shrink-0">
        {noteHref && (
          <Link to={noteHref} className={secondary}>
            <FileText className={actionIcon} />
            <span>Meeting note</span>
          </Link>
        )}
        {attendance &&
          (attendance.to ? (
            <Link to={attendance.to} className={secondary}>
              {attendanceContent}
            </Link>
          ) : (
            <button
              type="button"
              onClick={attendance.onClick}
              aria-pressed={attendance.active}
              className={cn(
                secondary,
                attendance.active &&
                  "border-[var(--area)] bg-[color-mix(in_srgb,var(--area)_12%,var(--color-os-card))]",
              )}
            >
              {attendanceContent}
            </button>
          ))}
        {recorder?.phase === "before" && (
          <button type="button" onClick={recorder.onRecord} className={primary}>
            <span aria-hidden className="h-2 w-2 rounded-full bg-destructive" />
            <span>Record</span>
          </button>
        )}
        {recorder?.phase === "recording" &&
          (recorder.onToggleRail ? (
            <button
              type="button"
              onClick={recorder.onToggleRail}
              aria-pressed={recorder.railOpen}
              className={cn(
                "inline-flex items-center justify-center gap-2 border border-[color-mix(in_srgb,var(--color-os-red)_55%,transparent)] bg-[color-mix(in_srgb,var(--color-os-red)_14%,transparent)] text-sm font-semibold text-destructive transition-colors hover:bg-[color-mix(in_srgb,var(--color-os-red)_22%,transparent)]",
                BTN,
              )}
            >
              <span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-destructive motion-reduce:animate-none" />
              <span className="sr-only">Recording</span>
              <span data-testid="meeting-strip-timer" className="tabular-nums">
                {formatClock(recorder.elapsedSeconds)}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={recorder.onStop}
              disabled={!recorder.onStop}
              className={cn(
                "inline-flex items-center justify-center gap-2 border border-destructive bg-destructive text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-70",
                BTN,
              )}
            >
              <Square aria-hidden className="size-icon-sm fill-current" />
              <span>Stop recording</span>
              <span data-testid="meeting-strip-timer" className="tabular-nums">
                {formatClock(recorder.elapsedSeconds)}
              </span>
            </button>
          ))}
        {recorder?.phase === "processing" && (
          <button type="button" onClick={recorder.onOpen} disabled={!recorder.onOpen} className={secondary}>
            <Loader2 aria-hidden className="size-icon animate-spin text-muted-foreground motion-reduce:animate-none" />
            <span>Transcribing</span>
          </button>
        )}
        {recorder?.phase === "after" && (
          <>
            {recorder.onTranscript && (
              <button type="button" onClick={recorder.onTranscript} className={secondary}>
                <Mic className={actionIcon} />
                <span>Transcript</span>
              </button>
            )}
            {recorder.onEnhance && (
              <button type="button" onClick={recorder.onEnhance} className={primary}>
                <span>Enhance notes</span>
              </button>
            )}
          </>
        )}
        {children}
      </div>
    </div>
  );
}
