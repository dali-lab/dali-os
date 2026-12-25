import { Notice } from "~/components/ui/Notice";
import { useState } from "react";
import { Mic } from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";
import { Select } from "~/components/ui/floating";
import { Toggle } from "~/components/ui/Toggle";
import { Checkbox } from "~/components/ui/Checkbox";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import type { UseMeetingRecording } from "./use-meeting-recording";

/**
 * The start sheet: a real decision (mic, consent) — the one modal
 * the Recording rail keeps (specs/archive/meeting-recording-rail.md). Shown only
 * while `rec.phase === "idle"`; Start hands off to the rail (the sheet
 * closes, the rail opens) without this component doing anything special —
 * `rec.open` stays true and `rec.phase` simply stops being "idle".
 */
/** Asks the recorder to get someone's permission first; Start waits until
 *  they confirm it. */
export type RecordConsent = { title: string; ask: string; confirm: string };

export function RecordStartSheet({ rec, consent }: { rec: UseMeetingRecording; consent?: RecordConsent }) {
  const open = rec.open && rec.phase === "idle" && rec.canEdit;
  const [agreed, setAgreed] = useState(false);
  const blocked = Boolean(consent) && !agreed;

  return (
    <Modal
      open={open}
      onClose={rec.cancelStart}
      labelledBy="record-start-sheet-title"
      containerClassName={modalCardClass("medium")}
    >
      <ModalHeader
        titleId="record-start-sheet-title"
        title={consent?.title ?? "Record this meeting"}
        onClose={rec.cancelStart}
       
      />

      <div className="flex flex-col gap-4">
        {consent && (
          <Notice tone="warning">
            <div className="flex flex-col gap-2">
              <p className="text-sm text-foreground">{consent.ask}</p>
              <Checkbox checked={agreed} onChange={(e) => setAgreed(e.target.checked)} label={consent.confirm} />
            </div>
          </Notice>
        )}
        {rec.useDesktopApp && (
          <p className="text-sm text-foreground">Records system audio (everyone on the call) and your mic.</p>
        )}

        {!rec.useDesktopApp && (
          <div className="flex flex-col gap-3 rounded-xl bg-popover p-3 border border-border">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Microphone</span>
              {rec.micPreviewError ? (
                <p className="text-xs text-destructive">{rec.micPreviewError}</p>
              ) : (
                <div className="flex items-center gap-2">
                  <Select
                    value={rec.micDeviceId}
                    onChange={rec.setMicDeviceId}
                    options={rec.micOptions}
                    placeholder="Default microphone"
                    ariaLabel="Microphone"
                  />
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-os-accent transition-[width]"
                      style={{ width: `${Math.round(rec.micLevel * 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
            {rec.desktopVer == null &&
              (rec.callAudioUnsupported ? (
                <p className="text-xs text-muted-foreground">
                  This browser can't capture call audio; the recording will use your microphone only.
                </p>
              ) : (
                <Toggle
                  checked={rec.callAudioWanted}
                  onChange={(e) => rec.setCallAudioWanted(e.target.checked)}
                  label="Include call audio from a browser tab"
                  description="Shares a tab, window, or screen; only the audio is kept."
                />
              ))}
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          Everyone in the meeting should know it's being recorded. A recording badge shows on this note while it
          runs. Don't record meetings where patient, student record, or other protected information will be
          discussed.
        </p>
        <p className="text-xs text-muted-foreground">
          Enhance sends your typed notes and the transcript to the AI provider.
        </p>

        {rec.error && <p className="text-xs text-destructive">{rec.error}</p>}
      </div>

      <div className="mt-5 flex items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={() => void (rec.useDesktopApp ? rec.startDesktop() : rec.startBrowser())}
          disabled={blocked}
          className={buttonClasses("primary")}
        >
          <Mic className="size-icon-sm" /> Start recording
        </button>
      </div>
    </Modal>
  );
}
