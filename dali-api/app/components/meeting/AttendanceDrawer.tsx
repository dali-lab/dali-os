import { useState, type ReactNode } from "react";
import { QrCode, ScanLine, X } from "lucide-react";
import { AttendeeScanner } from "~/components/AttendeeScanner";
import { IconButton } from "~/components/ui/IconButton";
import { RECORDING_RAIL_TITLE_ID } from "~/components/meeting-recorder/RecordingRail";
import { AttendancePanel } from "./attendance/AttendancePanel";
import type { MeetingAttendance } from "./attendance/useMeetingAttendance";
import type { AttendancePanelData, PanelRequest } from "./attendance/types";

/** Attendance beside the note, so people are marked without leaving it.
 *  Renders in the document's side rail, where the recording panel also lives. */
export function AttendanceDrawer({
  data,
  att,
  canScan = false,
  checkInQrSvg,
  renderRequest,
  onClose,
}: {
  data: AttendancePanelData;
  att: MeetingAttendance;
  /** Offer the wallet-pass scanner (wallet configured and viewer may mark). */
  canScan?: boolean;
  /** The meeting's check-in QR, when the viewer may show it at the event. */
  checkInQrSvg?: string | null;
  renderRequest?: (request: PanelRequest) => ReactNode;
  onClose: () => void;
}) {
  const [scanning, setScanning] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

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
          {data.canChangeNow && canScan && (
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
          <AttendeeScanner meetingId={data.meetingId} occurrenceStart={data.occurrenceStart} onMarked={att.markScanned} />
        </div>
      )}

      <div className="os-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-3 pt-1">
        <AttendancePanel data={data} att={att} renderRequest={renderRequest} />
      </div>
    </aside>
  );
}
