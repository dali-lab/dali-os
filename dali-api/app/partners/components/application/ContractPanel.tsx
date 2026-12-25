// Contract state + send action for one partner application. Posts intent
// "contract-send" to the application detail route's action (core.partners.
// applications.$id.tsx) via the same fetch-based helper PropertyRail/
// StageActions use, so this mounts cleanly from either the full page or the
// modal. See app/partners/lib/partner-contract.server.ts for the server side
// (handleContractIntent, partnerContractStatus, listPartnerContractDocuments).

import { formatDateShort } from "~/lib/display";
import type { StatusMeaning } from "~/lib/status-meaning";
import { useState } from "react";
import { FileSignature, FileCheck2, Download } from "lucide-react";
import { Select } from "~/components/ui/floating";
import { Button } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { useDialog } from "~/components/ui/dialog";
import { postPartnerApplicationIntent } from "../../lib/partner-detail-fetch";
import type { PartnerContractStatus } from "../../lib/partner-contract.server";
import { RAIL_CONTROL, RAIL_LINK } from "./rail";

const STATE_LABEL: Record<PartnerContractStatus["state"], string> = {
  NotSent: "Not sent",
  Sent: "Waiting for signature",
  Signed: "Signed",
};

const STATE_TONE: Record<PartnerContractStatus["state"], StatusMeaning> = {
  NotSent: "unset",
  Sent: "waiting",
  Signed: "done",
};

export function ContractPanel({
  applicationId,
  status,
  documents,
  canSend,
  onChanged,
  compact = false,
}: {
  applicationId: string;
  status: PartnerContractStatus;
  /** PartnerContract-kind SigningDocuments with a published version — see listPartnerContractDocuments(). */
  documents: { id: string; title: string }[];
  canSend: boolean;
  onChanged?: () => void;
  /** Chip + a document Select/Send or signed date/PDF link, no header — for the property rail. */
  compact?: boolean;
}) {
  const [documentId, setDocumentId] = useState(documents[0]?.id ?? "");
  const [sending, setSending] = useState(false);
  const dialog = useDialog();
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!documentId) {
      setError("Choose a contract template to send.");
      return;
    }
    setSending(true);
    setError(null);
    const res = await postPartnerApplicationIntent(applicationId, "contract-send", { documentId });
    setSending(false);
    if (!res.ok) {
      setError(res.error ?? "Couldn't send the contract.");
      return;
    }
    onChanged?.();
  }

  async function withdraw() {
    const ok = await dialog.confirm({
      title: "Withdraw this contract?",
      description:
        "The partner can no longer sign it and is emailed that it was withdrawn. You can then send a corrected contract.",
      tone: "destructive",
      confirmLabel: "Withdraw",
    });
    if (!ok) return;
    setSending(true);
    setError(null);
    const res = await postPartnerApplicationIntent(applicationId, "contract-withdraw", {});
    setSending(false);
    if (!res.ok) {
      setError(res.error ?? "Couldn't withdraw the contract.");
      return;
    }
    onChanged?.();
  }

  const withdrawButton = status.state === "Sent" && canSend && (
    <Button variant="secondary" size="sm" onClick={() => void withdraw()} disabled={sending} className="self-start">
      Withdraw contract
    </Button>
  );

  if (compact) {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Pill dot={STATE_TONE[status.state]}>{STATE_LABEL[status.state]}</Pill>
          {status.state === "Signed" && status.pdfUrl && (
            <a href={status.pdfUrl} className={`inline-flex items-center gap-1 ${RAIL_LINK}`}>
              <Download className="size-icon-sm" aria-hidden /> PDF
            </a>
          )}
        </div>
        {status.state === "Signed" && status.signedAt && (
          <span className="text-xs text-muted-foreground">
            Signed {formatDateShort(status.signedAt)}
          </span>
        )}
        {status.state === "Sent" && (
          <span className="text-xs text-muted-foreground">Waiting on the partner's signature.</span>
        )}
        {withdrawButton}
        {status.state === "NotSent" && canSend && (
          documents.length === 0 ? (
            <p className="text-sm text-muted-foreground">No contract templates yet.</p>
          ) : (
            <div className="flex flex-col gap-2">
              <Select
                value={documentId}
                onChange={setDocumentId}
                options={documents.map((d) => ({ value: d.id, label: d.title }))}
                placeholder="Choose a template"
                ariaLabel="Contract template"
                buttonClassName={RAIL_CONTROL} bare
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void send()}
                pending={sending}
                className="self-start"
              >
                Send
              </Button>
            </div>
          )
        )}
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
    );
  }

  return (
    <section className="bg-card border border-border rounded-lg p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
          {status.state === "Signed" ? (
            <FileCheck2 className="size-icon text-os-green" />
          ) : (
            <FileSignature className="size-icon text-muted-foreground" />
          )}
          Contract
        </h2>
        <Pill dot={STATE_TONE[status.state]}>{STATE_LABEL[status.state]}</Pill>
      </div>

      {status.state === "Signed" && (
        <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>
            Signed {status.signedAt ? formatDateShort(status.signedAt) : ""}
          </span>
          {status.pdfUrl && (
            <a
              href={status.pdfUrl}
              className={`inline-flex items-center gap-1 ${RAIL_LINK}`}
            >
              <Download className="size-icon-sm" /> Download PDF
            </a>
          )}
        </div>
      )}

      {status.state === "Sent" && (
        <p className="text-sm text-muted-foreground">
          Waiting on the partner's signature.
        </p>
      )}
      {withdrawButton}

      {status.state === "NotSent" && canSend && (
        <div className="flex flex-col gap-2">
          {documents.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No partner contract templates yet. Open an agreement in Drive
              and set its type to "Partner contract template".
            </p>
          ) : (
            <>
              <Select
                value={documentId}
                onChange={setDocumentId}
                options={documents.map((d) => ({ value: d.id, label: d.title }))}
                placeholder="Choose a contract template…"
                buttonClassName="w-full"
              />
              <Button
                variant="primary"
                onClick={() => void send()}
                pending={sending}
                className="self-start"
              >
                Send contract
              </Button>
            </>
          )}
        </div>
      )}

      {status.state === "NotSent" && !canSend && (
        <p className="text-sm text-muted-foreground">No contract sent yet.</p>
      )}

      {error && <p className="text-xs text-destructive">{error}</p>}
    </section>
  );
}
