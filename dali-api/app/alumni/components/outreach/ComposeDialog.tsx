import { useEffect, useId, useRef, useState } from "react";
import { useRevalidator } from "react-router";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { FormField } from "~/components/ui/FormField";
import { useToast } from "~/components/ui/toast";
import {
  newComposeId,
  postOutreachAction,
  type EmailDraft,
  type EmailSendResponse,
} from "~/alumni/lib/outreach-client";
import { plural } from "~/alumni/lib/roster-client";
import { useOutreach } from "./outreach-context";

export type ComposeCard = { taskId: string; alumId: string | null };

export function sendSummary(r: Pick<EmailSendResponse, "sent" | "failed">): string {
  const sent = `Queued ${plural(r.sent, "email", "emails")}.`;
  return r.failed > 0 ? `${sent} ${r.failed} could not be sent.` : sent;
}

export function ComposeDialog({
  cards,
  onClose,
  onSent,
}: {
  cards: ComposeCard[];
  onClose: () => void;
  onSent?: () => void;
}) {
  const titleId = useId();
  const toast = useToast();
  const { revalidate } = useRevalidator();
  const { alumni } = useOutreach();
  const composeId = useRef(newComposeId());
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bulk = cards.length > 1;
  const dartmouthOnly = cards.filter((c) => c.alumId && alumni.get(c.alumId)?.dartmouthOnly).length;
  const noAddress = cards.filter((c) => !c.alumId || !alumni.get(c.alumId)?.contactEmail).length;

  useEffect(() => {
    let live = true;
    postOutreachAction<EmailDraft>({ intent: "emailDraft", taskId: cards[0]!.taskId, raw: bulk })
      .then((d) => {
        if (!live) return;
        setSubject(d.subject);
        setBody(d.body);
        setLoaded(true);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "Could not load the email."));
    return () => {
      live = false;
    };
  }, [cards, bulk]);

  async function send() {
    if (busy || !subject.trim() || !body.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const result = await postOutreachAction<EmailSendResponse>({
        intent: "emailSend",
        taskIds: cards.map((c) => c.taskId),
        composeId: composeId.current,
        subject,
        body,
      });
      if (result.sent === 0 && result.failed > 0) {
        setError(result.results.find((r) => !r.ok)?.error ?? "Could not send the email.");
        return;
      }
      toast.success(sendSummary(result));
      revalidate();
      onSent?.();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send the email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} labelledBy={titleId} disableEscape={busy} containerClassName={modalCardClass("max-w-[600px]")}>
      <ModalHeader
        titleId={titleId}
        title={bulk ? "Send follow-up" : "Email alum"}
        subtitle={bulk ? plural(cards.length, "alum", "alumni") : (alumni.get(cards[0]!.alumId ?? "")?.name ?? undefined)}
        onClose={onClose}
      />
      <div className="os-form flex flex-col gap-4">
        {dartmouthOnly > 0 && (
          <p role="status" className="rounded-os-item bg-os-amber/10 p-2.5 text-sm text-os-amber">
            {bulk
              ? `${plural(dartmouthOnly, "alum has", "alumni have")} only a Dartmouth address, which may stop working after graduation.`
              : "This alum has only a Dartmouth address, which may stop working after graduation."}
          </p>
        )}
        {noAddress > 0 && (
          <p role="status" className="text-sm text-muted-foreground">
            {plural(noAddress, "alum has", "alumni have")} no address on file and will be skipped.
          </p>
        )}
        <FormField label="Subject" value={subject} onChange={setSubject} maxLength={200} disabled={!loaded || busy} />
        <FormField label="Message" multiline rows={9} value={body} onChange={setBody} maxLength={10_000} disabled={!loaded || busy} />
        {bulk && <p className="text-xs text-muted-foreground">Tokens such as {"{{firstName}}"} are filled in for each alum.</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      <div className="mt-6 flex items-center gap-2">
        <Button variant="ghost" className="ml-auto" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button onClick={() => void send()} disabled={!loaded || busy || !subject.trim() || !body.trim()}>
          {bulk ? `Send ${plural(cards.length, "email", "emails")}` : "Send email"}
        </Button>
      </div>
    </Modal>
  );
}
