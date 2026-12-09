import { useMemo, useState } from "react";
import { QrCode, ScanLine, X } from "lucide-react";
import { AttendeeScanner } from "~/components/AttendeeScanner";
import { Avatar } from "~/components/ui/Avatar";
import { IconButton } from "~/components/ui/IconButton";
import { Checkbox } from "~/components/ui/Checkbox";
import { cn } from "~/lib/cn";
import { sortAttendees } from "~/lib/attendee-sort";
import { useBump } from "./use-bump";
import { RECORDING_RAIL_TITLE_ID } from "~/components/meeting-recorder/RecordingRail";
import type { AttendanceRow } from "~/components/AttendanceChecklist";

/** Attendance beside the note, so people are marked without leaving it.
 *  Renders in the document's side rail, where the recording panel also lives. */
export function AttendanceDrawer({
  rows,
  canMark,
  canScan = false,
  meetingId,
  occurrenceStart,
  pendingIds,
  checkInQrSvg,
  onToggle,
  onMarkScanned,
  onClose,
}: {
  rows: AttendanceRow[];
  canMark: boolean;
  /** Offer the wallet-pass scanner (wallet configured and viewer may mark). */
  canScan?: boolean;
  meetingId: string;
  occurrenceStart?: string;
  pendingIds?: Set<string>;
  /** The meeting's check-in QR, when the viewer may show it at the event. */
  checkInQrSvg?: string | null;
  onToggle: (userId: string, next: boolean) => void;
  onMarkScanned: (userId: string) => void;
  onClose: () => void;
}) {
  const [scanning, setScanning] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const here = rows.filter((r) => r.present).length;
  const bump = useBump(here);
  const ordered = useMemo(() => sortAttendees(rows, "name-asc"), [rows]);

  return (
    <aside aria-label="Attendance" className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 pl-4 pr-2">
        <h2 id={RECORDING_RAIL_TITLE_ID} className="text-sm font-bold text-foreground">
          Attendance
        </h2>
        <span className="flex items-center gap-0.5">
          {checkInQrSvg && (
            <IconButton
              label={qrOpen ? "Hide check-in QR" : "Show check-in QR"}
              icon={QrCode}
              aria-pressed={qrOpen}
              onClick={() => setQrOpen((v) => !v)}
            />
          )}
          {canMark && canScan && (
            <IconButton
              label={scanning ? "Stop scanning" : "Scan passes"}
              icon={ScanLine}
              aria-pressed={scanning}
              onClick={() => setScanning((v) => !v)}
            />
          )}
          <IconButton label="Close attendance" icon={X} onClick={onClose} />
        </span>
      </div>

      <div className="shrink-0 px-4 pb-3">
        <p className="font-heading text-2xl font-semibold tabular-nums text-foreground">
          <span key={bump} className={cn("inline-block", bump > 0 && "os-pop")}>
            {here}
          </span>
          <span className="text-os-muted"> / {rows.length} here</span>
        </p>
        <div className="mt-2.5 flex h-1.5 gap-[3px] overflow-hidden rounded-full" aria-hidden>
          {rows.map((r) => (
            <span
              key={r.userId}
              className={cn("flex-1 transition-colors duration-300", r.present ? "bg-[var(--area)]" : "bg-os-container")}
            />
          ))}
        </div>
      </div>

      {qrOpen && checkInQrSvg && (
        <div
          className="mx-4 mb-3 shrink-0 self-start rounded-os-item bg-white p-2 [&_svg]:h-36 [&_svg]:w-36"
          role="img"
          aria-label="Check-in QR code"
          dangerouslySetInnerHTML={{ __html: checkInQrSvg }}
        />
      )}
      {scanning && (
        <div className="shrink-0 border-t border-os-container px-4 py-3">
          <AttendeeScanner meetingId={meetingId} occurrenceStart={occurrenceStart} onMarked={onMarkScanned} />
        </div>
      )}

      <ul className="os-scroll flex min-h-0 flex-1 flex-col overflow-y-auto border-t border-os-container px-2 py-2">
        {ordered.map((r, i) => (
          <li key={r.userId} className="os-enter-rise" style={{ animationDelay: `${Math.min(i, 10) * 30}ms` }}>
            <Checkbox
              checked={r.present}
              disabled={!canMark || pendingIds?.has(r.userId)}
              onChange={(e) => onToggle(r.userId, e.target.checked)}
              tone="os"
              className="h-10 w-full !items-center rounded-os-item px-2 transition-colors hover:bg-os-hover"
              label={
                <span className="flex min-w-0 items-center gap-2.5">
                  <Avatar photoUrl={r.photoUrl} name={r.name} size="compact" />
                  <span className={cn("min-w-0 flex-1 truncate text-sm", r.present ? "text-foreground" : "text-os-grey")}>
                    {r.name}
                  </span>
                </span>
              }
            />
          </li>
        ))}
      </ul>
      {!canMark && (
        <p className="shrink-0 border-t border-os-container px-4 py-2 text-xs text-os-muted">
          Only the organizer or a project editor can mark attendance.
        </p>
      )}
    </aside>
  );
}
