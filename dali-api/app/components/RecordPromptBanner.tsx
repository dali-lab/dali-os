import { Notice } from "~/components/ui/Notice";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { MoreHorizontal, Radio as RadioIcon } from "lucide-react";
import { Menu } from "~/components/ui/floating";
import { flagCodec, usePersistedState } from "~/hooks/usePersistedState";
import { desktopVersion } from "~/lib/desktop";
import { isRecordPromptWindow } from "./meeting-recorder/record-prompt-window";
import { Button, buttonClasses } from "~/components/ui/Button";

const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";
const dismissKey = (meetingId: string, occurrenceStart: string) =>
  `dali:record-prompt-not-now:${meetingId}:${occurrenceStart}`;

/**
 * "This meeting is starting. Record it?" — shown above a meeting note or on
 * the meeting page while the occurrence is live (5 minutes before start
 * until end). All the gating (window math, the per-occurrence "Not now"
 * dismissal, and the props the caller's loader already resolved) lives here
 * so documents.$pageId.tsx and calendar.meeting.$id.tsx don't duplicate it.
 */
export function RecordPromptBanner({
  meetingId,
  occurrenceStart,
  windowEndIso,
  canEdit,
  recordPromptEnabled,
  hasActiveRecording,
  canDontSuggest,
  recordHref,
  onRecord,
  onDontSuggest,
}: {
  meetingId: string;
  /** ISO timestamp — the occurrence's original start (the window opens 5
   *  minutes before this). */
  occurrenceStart: string;
  /** ISO timestamp — when the window closes (start + durationMinutes). */
  windowEndIso: string;
  canEdit: boolean;
  recordPromptEnabled: boolean;
  hasActiveRecording: boolean;
  /** Organizer or Core — shows the overflow's "Don't suggest" item. */
  canDontSuggest: boolean;
  /** Link target when Record navigates elsewhere (calendar page → the note). */
  recordHref?: string;
  /** Called instead of navigating when Record opens a sheet in place (the note page). */
  onRecord?: () => void;
  onDontSuggest?: () => void;
}) {
  const [dismissed, setDismissed] = usePersistedState(dismissKey(meetingId, occurrenceStart), false, isBoolean, flagCodec);
  const [live, setLive] = useState(false);
  // Inside the desktop shell the app raises its own floating prompt, so the
  // page stays quiet there. Resolved in an effect: the shell marker only
  // exists on the client and reading it during render would mismatch SSR.
  const [inDesktopShell, setInDesktopShell] = useState(false);

  useEffect(() => {
    setInDesktopShell(desktopVersion() != null);
  }, []);

  useEffect(() => {
    const start = new Date(occurrenceStart).getTime();
    const end = new Date(windowEndIso).getTime();
    const check = () => setLive(isRecordPromptWindow(Date.now(), start, end));
    check();
    const id = setInterval(check, 30_000);
    return () => clearInterval(id);
  }, [occurrenceStart, windowEndIso]);

  if (
    inDesktopShell ||
    !live ||
    !canEdit ||
    !recordPromptEnabled ||
    hasActiveRecording ||
    dismissed
  ) {
    return null;
  }

  function notNow() {
    setDismissed(true);
  }

  return (
    <Notice
      icon={RadioIcon}
      className="flex-wrap"
      action={
      <>
        {recordHref ? (
          <Link to={recordHref} className={buttonClasses("primary", "md")}>
            Record
          </Link>
        ) : (
          <Button variant="primary" type="button" onClick={onRecord}>
            Record
          </Button>
        )}
        <Button variant="ghost" onClick={notNow}>
          Not now
        </Button>
        {canDontSuggest && (
          <Menu
            align="right"
            ariaLabel="More options"
            trigger={
              <button
                type="button"
                aria-label="More options"
                className="os-icon-btn"
              >
                <MoreHorizontal className="size-icon" />
              </button>
            }
          >
            <Menu.Item
              onSelect={() => {
                setDismissed(true);
                onDontSuggest?.();
              }}
            >Don't suggest recording this meeting</Menu.Item>
          </Menu>
        )}
      </>
      }
    >
      This meeting is starting. Record it?
    </Notice>
  );
}
