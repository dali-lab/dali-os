import { useEffect, useId, useState } from "react";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { Toggle } from "~/components/ui/Toggle";
import { useToast } from "~/components/ui/toast";
import {
  chunkIds,
  plural,
  postRosterAction,
  sumChunks,
  type InviteChunkResponse,
  type InvitePreviewResponse,
} from "~/alumni/lib/roster-client";

export function defaultBatchName(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7);
}

export function inviteSummary(total: InviteChunkResponse): string {
  const skipped = total.noAddress + total.dartmouthOnlySkipped + total.alreadyInvited + total.notInvitable;
  const sent = `Queued ${plural(total.queued, "invite", "invites")}.`;
  return skipped > 0 ? `${sent} ${skipped} skipped.` : sent;
}

export function SendInvitesDialog({
  userIds,
  onClose,
  onDone,
}: {
  userIds: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const titleId = useId();
  const toast = useToast();
  const [batch, setBatch] = useState(() => defaultBatchName());
  const [includeDartmouthOnly, setIncludeDartmouthOnly] = useState(false);
  const [preview, setPreview] = useState<InvitePreviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const sending = progress !== null;

  useEffect(() => {
    const name = batch.trim();
    if (!name) {
      setPreview(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      postRosterAction<InvitePreviewResponse>({ intent: "preview", userIds, batch: name, includeDartmouthOnly })
        .then((p) => live && (setPreview(p), setError(null)))
        .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "Could not load the counts."));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [batch, includeDartmouthOnly, userIds]);

  async function send() {
    if (!preview || preview.toSend === 0 || sending) return;
    const chunks = chunkIds(userIds);
    const results: InviteChunkResponse[] = [];
    setError(null);
    let handled = 0;
    setProgress({ done: 0, total: userIds.length });
    try {
      for (const ids of chunks) {
        results.push(
          await postRosterAction<InviteChunkResponse>({
            intent: "send",
            userIds: ids,
            batch: batch.trim(),
            includeDartmouthOnly,
          }),
        );
        handled += ids.length;
        setProgress({ done: handled, total: userIds.length });
      }
      toast.success(inviteSummary(sumChunks(results)));
      onDone();
      onClose();
    } catch (e) {
      const sent = sumChunks(results).queued;
      setError(`${e instanceof Error ? e.message : "Could not send."}${sent > 0 ? ` ${plural(sent, "invite was", "invites were")} queued before it stopped.` : ""}`);
      setProgress(null);
      if (sent > 0) onDone();
    }
  }

  return (
    <Modal open onClose={onClose} labelledBy={titleId} disableEscape={sending} containerClassName={modalCardClass("max-w-[560px]")}>
      <ModalHeader titleId={titleId} title="Send invites" subtitle={plural(userIds.length, "alum", "alumni") + " in view"} onClose={onClose} />
      <div className="os-form flex flex-col gap-4">
        <FormField label="Batch name" value={batch} onChange={setBatch} maxLength={80} disabled={sending} />

        <div className="flex flex-col gap-1.5 rounded-os-item bg-popover p-3 text-sm border border-border" aria-live="polite">
          <Row label="Personal addresses" value={preview?.personal} />
          <Row label="Dartmouth addresses only" value={preview?.dartmouthOnly} />
          <Row label="No address" value={preview?.noAddress} />
          <Row label="Already invited in this batch" value={preview?.alreadyInvited} />
        </div>

        <Toggle
          tone="os"
          label="Include alumni with only a Dartmouth address"
          checked={includeDartmouthOnly}
          disabled={sending}
          onChange={(e) => setIncludeDartmouthOnly(e.target.checked)}
        />

        {preview?.subject && (
          <div className="flex flex-col gap-1 rounded-os-item border border-border p-3">
            <span className="text-xs font-medium text-muted-foreground">Email preview</span>
            <span className="text-sm font-semibold text-foreground">{preview.subject}</span>
            <p className="max-h-40 overflow-y-auto whitespace-pre-line text-sm text-muted-foreground">{preview.bodyText}</p>
          </div>
        )}

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>

      <div className="mt-6 flex items-center gap-2">
        {progress && <span className="text-sm text-muted-foreground">Sending {progress.done} of {progress.total}</span>}
        <Button variant="ghost" className="ml-auto" onClick={onClose} disabled={sending}>
          Cancel
        </Button>
        <Button onClick={send} disabled={!preview || preview.toSend === 0 || sending}>
          {preview ? `Send ${plural(preview.toSend, "invite", "invites")}` : "Send invites"}
        </Button>
      </div>
    </Modal>
  );
}

function Row({ label, value }: { label: string; value: number | undefined }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-semibold tabular-nums text-foreground">{value ?? ""}</span>
    </div>
  );
}
