import { useState } from "react";
import { useRevalidator } from "react-router";
import { FileSignature } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";

// Mirrors IssuablePreview in signing/lib/issue.server.ts, which is server-only.
type IssuePreviewItem = {
  documentId: string;
  documentName: string;
  recipientCount: number;
  recipientNames: string[];
  alreadyInForce: boolean;
};

/** Previews the term's recurring agreements, asks, then puts them in force and sends the requests. */
export function useIssueTermAgreements(termId: string) {
  const { confirm } = useDialog();
  const toast = useToast();
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState(false);

  async function issue() {
    setBusy(true);
    try {
      const res = await fetch(`/api/agreements/issue?termId=${encodeURIComponent(termId)}`, {
        credentials: "include",
      });
      const data = (await res.json().catch(() => ({}))) as {
        termCode?: string | null;
        items?: IssuePreviewItem[];
        error?: string;
      };
      if (!res.ok) {
        toast.error(data.error ?? "Couldn't load agreements.");
        return;
      }
      const items = data.items ?? [];
      const forTerm = data.termCode ? ` for ${data.termCode}` : "";
      if (items.length === 0) {
        toast.info(`No recurring agreements to issue${forTerm}.`);
        return;
      }
      const ok = await confirm({
        title: `Issue term agreements${forTerm}?`,
        description: (
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Finalize all project staffing{forTerm} first. Recipients are drawn from the staffed
              roster, so anyone not yet staffed won't be included. It is safe to run again
              afterward: re-issuing only notifies people who still haven't signed.
            </p>
            <p>Each agreement is put in force and sent a sign request:</p>
            <ul className="space-y-2">
              {items.map((i) => (
                <li key={i.documentId}>
                  <div>
                    <span className="font-medium">{i.documentName}</span> →{" "}
                    {i.recipientCount} {i.recipientCount === 1 ? "person" : "people"}
                    {i.alreadyInForce ? " (re-issue)" : ""}
                  </div>
                  {i.recipientNames.length > 0 ? (
                    <div className="mt-0.5 max-h-24 overflow-auto text-xs text-muted-foreground">
                      {i.recipientNames.join(", ")}
                    </div>
                  ) : (
                    <div className="mt-0.5 text-xs italic text-muted-foreground">
                      No one to notify yet.
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ),
        confirmLabel: "Send",
      });
      if (!ok) return;
      const post = await fetch("/api/agreements/issue", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentIds: items.map((i) => i.documentId), termId }),
      });
      const result = (await post.json().catch(() => ({}))) as { issued?: number; error?: string };
      if (!post.ok) {
        toast.error(result.error ?? "Couldn't issue agreements.");
        return;
      }
      const n = result.issued ?? 0;
      toast.success(`Issued ${n} agreement${n === 1 ? "" : "s"}.`);
      revalidator.revalidate();
    } finally {
      setBusy(false);
    }
  }

  return { issue, busy };
}

export function IssueTermAgreementsButton({
  termId,
  label = "Issue term agreements",
  variant = "secondary",
  className,
}: {
  termId: string;
  label?: string;
  variant?: "primary" | "secondary";
  className?: string;
}) {
  const { issue, busy } = useIssueTermAgreements(termId);
  return (
    <Button
      variant={variant}
      onClick={() => void issue()}
      pending={busy}
      className={className}
    >
      <FileSignature className="size-icon" /> {label}
    </Button>
  );
}
