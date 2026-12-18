import { useState } from "react";
import { useRevalidator } from "react-router";
import { Button } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { StatusPill } from "~/components/meeting/attendance/StatusPill";
import {
  CANT_MAKE_IT_DESCRIPTION,
  EXCUSE_REASON_MAX,
  postExcuse,
  type OwnExcuseRequest,
} from "~/components/meeting/attendance/excuse-requests";

export type CantMakeItButtonProps = {
  meetingId: string;
  /** ISO original start of the sitting. */
  occurrenceStart: string;
  meetingTitle: string;
  /** The viewer's latest request for this sitting, if any. */
  request: OwnExcuseRequest | null;
  onChanged?: (request: OwnExcuseRequest | null) => void;
};

export function CantMakeItButton({ meetingId, occurrenceStart, meetingTitle, request, onChanged }: CantMakeItButtonProps) {
  const dialog = useDialog();
  const toast = useToast();
  const revalidator = useRevalidator();
  const [current, setCurrent] = useState<OwnExcuseRequest | null>(request);
  const [busy, setBusy] = useState(false);
  const url = `/api/scheduled-meetings/${meetingId}/requests`;

  const settle = (next: OwnExcuseRequest | null) => {
    setCurrent(next);
    onChanged?.(next);
    revalidator.revalidate();
  };

  async function ask() {
    const reason = await dialog.prompt({
      title: `Can’t make it to ${meetingTitle}?`,
      description: CANT_MAKE_IT_DESCRIPTION,
      label: "Reason",
      multiline: true,
      confirmLabel: "Send",
      validate: (v) =>
        !v.trim()
          ? "Add a reason."
          : v.trim().length > EXCUSE_REASON_MAX
            ? `Keep it under ${EXCUSE_REASON_MAX} characters.`
            : null,
    });
    if (reason === null) return;
    setBusy(true);
    const res = await postExcuse(url, { intent: "create", occurrenceStart, reason: reason.trim() });
    setBusy(false);
    if (!res.ok) return toast.error(res.message);
    toast.success("Sent to the organizer.");
    settle({ id: res.request.id, reason: res.request.reason, state: res.request.state });
  }

  async function withdraw() {
    if (!current) return;
    setBusy(true);
    const res = await postExcuse(url, { intent: "withdraw", requestId: current.id });
    setBusy(false);
    if (!res.ok) return toast.error(res.message);
    settle(null);
  }

  if (current?.state === "Pending") {
    return (
      <div className="flex flex-wrap items-center gap-2" data-testid="cant-make-it-pending">
        <Pill size="sm" dot="warning">
          Can’t make it · pending
        </Pill>
        <span className="min-w-0 truncate text-sm text-muted-foreground">“{current.reason}”</span>
        <Button variant="ghost" size="xs" onClick={withdraw} disabled={busy}>
          Withdraw
        </Button>
      </div>
    );
  }

  if (current?.state === "Approved") return <StatusPill status="Excused" />;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="secondary" size="sm" onClick={ask} disabled={busy}>
        Can’t make it
      </Button>
      {current?.state === "Declined" && (
        <span className="text-sm text-muted-foreground">The organizer declined your last request.</span>
      )}
    </div>
  );
}
