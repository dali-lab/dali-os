import { useFetcher } from "react-router";
import { Button } from "~/components/ui/Button";
import { Tooltip } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { SOW_APPROVE_DIALOG, SOW_APPROVE_TOOLTIP } from "~/partners/lib/partner-sow";

export function SowApproveButton({ label }: { label: "Approve" | "Approve changes" }) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const { confirm } = useDialog();
  const busy = fetcher.state !== "idle";
  const error = fetcher.data && "error" in fetcher.data ? fetcher.data.error : null;

  async function onClick() {
    const copy = SOW_APPROVE_DIALOG(label);
    const ok = await confirm({
      title: copy.title,
      description: (
        <div className="flex flex-col gap-2">
          {copy.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      ),
      confirmLabel: "Approve",
      cancelLabel: "Cancel",
    });
    if (ok) fetcher.submit({ intent: "sow-accept" }, { method: "post" });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Tooltip content={SOW_APPROVE_TOOLTIP} variant="rich">
        <Button size="md" onClick={onClick} disabled={busy}>
          {label}
        </Button>
      </Tooltip>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
