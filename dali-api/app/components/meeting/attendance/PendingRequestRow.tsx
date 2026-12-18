import { useState } from "react";
import { useRevalidator } from "react-router";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { postExcuse } from "~/components/meeting/attendance/excuse-requests";

export type PendingRequestRowProps = {
  meetingId: string;
  request: { id: string; name: string; reason: string; photoUrl?: string | null };
  /** True once the sitting has started: declining then marks the person absent. */
  started?: boolean;
  onDecided?: (requestId: string, decision: "approve" | "decline") => void;
};

export function PendingRequestRow({ meetingId, request, started = false, onDecided }: PendingRequestRowProps) {
  const dialog = useDialog();
  const toast = useToast();
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState(false);

  async function decide(decision: "approve" | "decline") {
    if (decision === "decline" && started) {
      const ok = await dialog.confirm({
        title: `Decline ${request.name}’s request?`,
        description: "The meeting has started, so they’ll be marked absent.",
        confirmLabel: "Decline",
        tone: "destructive",
      });
      if (!ok) return;
    }
    setBusy(true);
    const res = await postExcuse(`/api/scheduled-meetings/${meetingId}/requests/${request.id}/decision`, { decision });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.message);
      revalidator.revalidate();
      return;
    }
    onDecided?.(request.id, decision);
    revalidator.revalidate();
  }

  return (
    <div className="flex items-start gap-3 py-2" data-testid="pending-request-row">
      <Avatar name={request.name} photoUrl={request.photoUrl} size="compact" />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-foreground">
          <span className="font-semibold">{request.name}</span> can’t make it
        </p>
        <p className="text-sm text-muted-foreground">“{request.reason}”</p>
        <div className="mt-1.5 flex gap-2">
          <Button variant="secondary" size="xs" onClick={() => decide("approve")} disabled={busy}>
            Excuse
          </Button>
          <Button variant="ghost" size="xs" onClick={() => decide("decline")} disabled={busy}>
            Decline
          </Button>
        </div>
      </div>
    </div>
  );
}
