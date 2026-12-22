import { useCallback, useEffect, useRef, useState } from "react";
import { HuntSpot } from "~/components/activities/HuntSpot";
import { Download, Maximize2, Minimize2, X } from "lucide-react";
import { buttonClasses, Button } from "~/components/ui/Button";
import { Z } from "~/components/ui/z";
import { checkInOpensLine, checkInPhase, type CheckInWindow } from "~/components/check-in-phase";

// Rendered above AttendanceChecklist on a meeting-note page whose
// ScheduledMeeting.attendanceMode is "SelfCheckIn" — an alternative to
// checking a big roster off by hand. Two independent pieces, each gated by
// who's viewing:
//   - The check-in button: shown to any invited viewer (they got here either
//     by scanning the QR/link below, or just by opening the note directly).
//     POSTs to the check-in route, which resolves the userId from their own
//     session — never from anything in this component's props.
//   - The QR/link card: shown only to the organizer/Core (canMark upstream),
//     for them to display or share so attendees can scan it at the event.
export function CheckInPanel({
  meetingId,
  meetingLabel,
  viewerInvited,
  initialPresent,
  checkInUrl,
  checkInQrSvg,
  checkInEndpoint,
  qrPdfHref,
  window: checkInWindow,
  now = Date.now,
}: {
  meetingId: string;
  meetingLabel: string;
  viewerInvited: boolean;
  initialPresent: boolean;
  checkInUrl: string | null;
  checkInQrSvg: string | null;
  /** Where the check-in button POSTs. Defaults to the meeting's own route. */
  checkInEndpoint?: string;
  /** PDF download link for the QR card. Defaults to the meeting's own PDF
   *  route; `null` hides the PDF buttons entirely (a caller with no PDF route). */
  qrPdfHref?: string | null;
  /** The sitting's start and end. Omit to treat check-in as open. */
  window?: CheckInWindow | null;
  now?: () => number;
}) {
  const [present, setPresent] = useState(initialPresent);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const nowMs = now();
  const phase = checkInPhase(checkInWindow, nowMs);
  const resolvedCheckInEndpoint = checkInEndpoint ?? `/api/scheduled-meetings/${meetingId}/check-in`;
  const resolvedQrPdfHref =
    qrPdfHref !== undefined ? qrPdfHref : `/api/scheduled-meetings/${meetingId}/check-in-qr.pdf`;

  async function checkIn() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(resolvedCheckInEndpoint, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        setError(j?.error ?? "Check-in failed");
        return;
      }
      setPresent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {viewerInvited && (
        <section className="rounded-os-card bg-os-container/40 p-5 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-heading text-lg font-semibold text-foreground">{meetingLabel}</h2>
            <p className="text-sm text-os-grey mt-1">
              {present
                ? "You’re checked in."
                : phase === "before" && checkInWindow
                  ? `${checkInOpensLine(checkInWindow, nowMs)}.`
                  : phase === "closed"
                    ? "Check-in closed."
                    : "Check in to mark yourself present."}
            </p>
            {error && <p className="text-xs text-destructive mt-1">{error}</p>}
            <HuntSpot spot="calendar-checkin" recheck={present} className="mt-2" />
          </div>
          {(present || phase === "open") && (
            <Button
              variant="primary"
              size="md"
              onClick={checkIn}
              disabled={present || submitting}
              className="shrink-0"
            >
              {present ? "Checked in" : submitting ? "Checking in…" : "Check in"}
            </Button>
          )}
        </section>
      )}
      {checkInUrl && checkInQrSvg && (
        <section className="rounded-os-card bg-os-container/40 p-5 flex flex-col gap-5 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={() => setQrOpen(true)}
            className="w-36 h-36 flex-shrink-0 overflow-hidden [&_svg]:w-full [&_svg]:h-full rounded-os-item bg-white p-2 hover:ring-2 hover:ring-os-accent/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-os-focus"
            aria-label="Open QR code fullscreen"
            title="Open fullscreen"
            dangerouslySetInnerHTML={{ __html: checkInQrSvg }}
          />
          <div className="min-w-0 flex-1">
            <h3 className="font-heading text-lg font-semibold text-foreground">Self check-in</h3>
            <p className="text-sm text-os-grey mt-1">
              {phase === "closed"
                ? "Check-in closed."
                : "Show this code at the event. Attendees scan it to check themselves in."}
            </p>
            {phase !== "closed" && (
              <a
                href={checkInUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-block text-sm text-os-accent hover:underline break-all"
              >
                {checkInUrl}
              </a>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setQrOpen(true)}
                className={buttonClasses("secondary", "sm")}
              >
                <Maximize2 className="w-3.5 h-3.5" aria-hidden />
                Fullscreen
              </button>
              {resolvedQrPdfHref && (
                <a href={resolvedQrPdfHref} className={buttonClasses("secondary", "sm")}>
                  <Download className="w-3.5 h-3.5" aria-hidden />
                  Download PDF
                </a>
              )}
            </div>
          </div>
        </section>
      )}
      {qrOpen && checkInUrl && checkInQrSvg && (
        <QrFullscreenOverlay
          meetingLabel={meetingLabel}
          checkInUrl={checkInUrl}
          checkInQrSvg={checkInQrSvg}
          qrPdfHref={resolvedQrPdfHref}
          onClose={() => setQrOpen(false)}
        />
      )}
    </div>
  );
}

function QrFullscreenOverlay({
  meetingLabel,
  checkInUrl,
  checkInQrSvg,
  qrPdfHref,
  onClose,
}: {
  meetingLabel: string;
  checkInUrl: string;
  checkInQrSvg: string;
  qrPdfHref: string | null;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);

  const exitNativeFullscreen = useCallback(async () => {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // ignore — some browsers reject if not currently fullscreen
      }
    }
  }, []);

  const close = useCallback(async () => {
    await exitNativeFullscreen();
    onClose();
  }, [exitNativeFullscreen, onClose]);

  const toggleNativeFullscreen = useCallback(async () => {
    const el = rootRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // Fullscreen API unavailable or denied — overlay is still usable.
    }
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        void close();
      }
    };
    const onFullscreenChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, [close]);

  // Enter browser fullscreen on open so the QR fills the projector/display.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || !el.requestFullscreen) return;
    void el.requestFullscreen().catch(() => {
      // Permission denied or unsupported — stay in the page overlay.
    });
    return () => {
      if (document.fullscreenElement === el) {
        void document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className={`fixed inset-0 ${Z.modal} flex flex-col bg-white text-foreground`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="check-in-qr-fullscreen-title"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border">
        <div className="min-w-0">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Self check-in
          </p>
          <h2
            id="check-in-qr-fullscreen-title"
            className="font-heading text-lg font-bold truncate"
          >
            {meetingLabel}
          </h2>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {qrPdfHref && (
            <a href={qrPdfHref} className={buttonClasses("secondary", "sm")}>
              <Download className="w-3.5 h-3.5" aria-hidden />
              PDF
            </a>
          )}
          <button
            type="button"
            onClick={() => void toggleNativeFullscreen()}
            className={buttonClasses("secondary", "sm")}
            aria-label={isNativeFullscreen ? "Exit display fullscreen" : "Enter display fullscreen"}
          >
            {isNativeFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" aria-hidden />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" aria-hidden />
            )}
            {isNativeFullscreen ? "Exit" : "Fullscreen"}
          </button>
          <button
            type="button"
            onClick={() => void close()}
            aria-label="Close"
            className="text-muted-foreground hover:text-foreground rounded p-1.5 hover:bg-muted"
          >
            <X className="w-5 h-5" aria-hidden />
          </button>
        </div>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center gap-6 p-6 overflow-auto">
        <div
          className="w-[min(72vmin,560px)] h-[min(72vmin,560px)] [&_svg]:w-full [&_svg]:h-full"
          dangerouslySetInnerHTML={{ __html: checkInQrSvg }}
        />
        <p className="text-sm text-muted-foreground text-center max-w-md">
          Scan while signed in to mark yourself present.
        </p>
        <p className="text-xs text-muted-foreground/80 break-all text-center max-w-lg">
          {checkInUrl}
        </p>
      </div>
    </div>
  );
}
