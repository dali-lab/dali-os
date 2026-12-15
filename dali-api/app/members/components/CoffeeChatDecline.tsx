import { useId, useState } from "react";
import { Modal, ModalHeader } from "~/components/Modal";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { DECLINE_REASON_MAX } from "~/members/lib/coffee-chat";

export function declineTitle(firstName: string | null): string {
  return firstName ? `Decline ${firstName}'s request` : "Decline this request";
}

export function declineExplainer(firstName: string | null): string {
  return `${firstName ?? "The sender"} is told the request was declined. A reason is optional and goes with it.`;
}

/** The reason box with Back and Decline, for the step inside a modal. */
export function DeclineStep({
  firstName,
  busy,
  error,
  onBack,
  onDecline,
}: {
  firstName: string | null;
  busy: boolean;
  error?: string | null;
  onBack: () => void;
  onDecline: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{declineExplainer(firstName)}</p>
      <FormField
        label="Reason (optional)"
        multiline
        rows={3}
        value={reason}
        onChange={setReason}
        maxLength={DECLINE_REASON_MAX}
        disabled={busy}
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onBack} disabled={busy}>
          Back
        </Button>
        <Button variant="primary" onClick={() => onDecline(reason)} disabled={busy}>
          Decline
        </Button>
      </div>
    </div>
  );
}

export function DeclineReasonModal({
  open,
  firstName,
  busy,
  error,
  onClose,
  onDecline,
}: {
  open: boolean;
  firstName: string | null;
  busy: boolean;
  error?: string | null;
  onClose: () => void;
  onDecline: (reason: string) => void;
}) {
  const titleId = useId();
  return (
    <Modal open={open} onClose={onClose} labelledBy={titleId}>
      <div>
        <ModalHeader titleId={titleId} title={declineTitle(firstName)} onClose={onClose} />
        <DeclineStep firstName={firstName} busy={busy} error={error} onBack={onClose} onDecline={onDecline} />
      </div>
    </Modal>
  );
}
