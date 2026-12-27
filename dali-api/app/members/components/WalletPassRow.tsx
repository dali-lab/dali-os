import { useFetcher } from "react-router";
import { Wallet } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { useConfirmSubmit } from "~/components/ui/dialog";

/** Core's way to stop a lost or shared check-in pass. Members reset their own in settings. */
export function WalletPassRow() {
  const revokeFetcher = useFetcher<{ error?: string } | null>();
  const confirmSubmit = useConfirmSubmit();
  const revoking = revokeFetcher.state !== "idle";
  return (
    <div className="flex flex-col gap-1 text-sm">
      <div className="flex items-center gap-3">
        <Wallet className="size-icon-lg shrink-0" aria-hidden />
        <span className="flex-1">Check-in pass</span>
        <revokeFetcher.Form
          method="post"
          onSubmit={confirmSubmit({
            title: "Revoke this member's wallet pass?",
            description: "Their current pass stops working immediately. They can add a new one from their own settings.",
            confirmLabel: "Revoke",
            tone: "destructive",
          })}
        >
          <input type="hidden" name="intent" value="revoke-wallet-pass" />
          <Button type="submit" variant="secondary" size="sm" pending={revoking}>
            Revoke
          </Button>
        </revokeFetcher.Form>
      </div>
      {revokeFetcher.data?.error && <p role="alert">{revokeFetcher.data.error}</p>}
    </div>
  );
}
