import { Link } from "react-router";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useOsChrome } from "~/components/os-chrome";
import { NoteFaces } from "~/calendar/components/NoteFaces";
import { AddMeetingNoteButton, OpenMeetingNoteButton } from "~/calendar/components/AddMeetingNoteModal";
import { APPLICATION_TZ, formatInTimeZone } from "~/lib/timezone";
import { cn } from "~/lib/cn";
import type { NotesStream, StreamRow } from "~/calendar/lib/notes-stream";

const startClass = buttonClasses("ghost", "xs", "font-semibold text-os-accent");

export function rowDate(startIso: string): string {
  return formatInTimeZone(startIso, APPLICATION_TZ, { month: "short", day: "numeric" });
}

export function rowCaption(row: StreamRow): string {
  if (row.kind === "cancelled") {
    if (!row.noteId) return "Cancelled, no notes";
    return row.preview ? `Cancelled. ${row.preview}` : "Cancelled, notes kept";
  }
  if (row.noteId) return row.preview ?? "Notes started";
  if (row.kind === "upcoming") return row.soon ? "This week, not started" : "Coming up, not started";
  return "No notes";
}

function RowAction({
  row,
  meetingId,
  meetingTitle,
  keepsNotes,
  canStart,
}: {
  row: StreamRow;
  meetingId: string;
  meetingTitle: string;
  keepsNotes: boolean;
  canStart: boolean;
}) {
  if (row.noteId) {
    return (
      <Link to={`/documents/${row.noteId}`} className={startClass}>
        Open
      </Link>
    );
  }
  if (row.kind === "cancelled" || !canStart) return null;
  if (keepsNotes) {
    return (
      <OpenMeetingNoteButton
        meetingId={meetingId}
        occurrenceStart={row.originalStart}
        actionPath="/calendar"
        className={startClass}
        label="Start notes"
      />
    );
  }
  return (
    <AddMeetingNoteButton
      meetingId={meetingId}
      meetingTitle={meetingTitle}
      occurrenceStart={row.originalStart}
      actionPath="/calendar"
      className={startClass}
      label="Start notes"
    />
  );
}

export function MeetingNotesCard({
  stream,
  meetingId,
  meetingTitle,
  canChange,
  onChange,
  keepsNotes,
  canStart,
  earlierHref,
}: {
  stream: NotesStream;
  meetingId: string;
  meetingTitle: string;
  canChange: boolean;
  onChange: () => void;
  keepsNotes: boolean;
  canStart: boolean;
  earlierHref: string | null;
}) {
  const { card, sectionTitle } = useOsChrome();
  const { notebook, audience, rows } = stream;
  return (
    <section aria-label="Notes" className={cn(card, "flex flex-col gap-3 p-5")}>
      <div className="flex items-center justify-between gap-3">
        <h2 className={sectionTitle}>Notes</h2>
        {canChange && (
          <Button variant="ghost" size="xs" onClick={onChange} className="font-semibold text-os-accent">
            Change
          </Button>
        )}
      </div>
      {audience && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {audience.showFaces && <NoteFaces people={audience.people} total={audience.total} />}
          <p className="text-sm text-os-grey">{audience.sentence}</p>
        </div>
      )}
      {notebook && (
        <Link to={`/documents/${notebook.id}`} className="w-fit text-sm text-os-accent hover:underline">
          {notebook.path}
        </Link>
      )}
      {rows.length > 0 && (
        <ul className="flex flex-col divide-y divide-os-container overflow-hidden rounded-os-item bg-os-raised">
          {rows.map((row) => (
            <li key={row.originalStart} className="flex items-center gap-4 px-4 py-2.5">
              <span
                className={cn(
                  "w-14 shrink-0 text-sm font-semibold tabular-nums",
                  row.kind === "cancelled" ? "text-os-muted line-through" : "text-foreground",
                )}
              >
                {rowDate(row.startIso)}
              </span>
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-sm",
                  row.kind === "cancelled" || (!row.noteId && row.kind !== "upcoming") ? "text-os-muted" : "text-os-grey",
                )}
              >
                {rowCaption(row)}
              </span>
              <RowAction
                row={row}
                meetingId={meetingId}
                meetingTitle={meetingTitle}
                keepsNotes={keepsNotes}
                canStart={canStart}
              />
            </li>
          ))}
        </ul>
      )}
      {earlierHref && stream.earlierCount > 0 && (
        <Link to={earlierHref} preventScrollReset className="w-fit text-sm font-medium text-os-accent hover:underline">
          Show earlier
        </Link>
      )}
    </section>
  );
}
