import { useEffect } from "react";
import { useFetcher } from "react-router";
import { Button } from "~/components/ui/Button";
import { Spinner } from "~/components/ui/Spinner";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";

export function ReopenApplication({ cycleName, applicationId }: { cycleName: string; applicationId: string }) {
  const fetcher = useFetcher<{ error?: string }>();
  const dialog = useDialog();
  const toast = useToast();
  const reopening = fetcher.state !== "idle";

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.error) toast.error(fetcher.data.error);
  }, [fetcher.state, fetcher.data]);

  async function reopen() {
    const ok = await dialog.confirm({
      title: "Reopen your application?",
      description: "It goes back to a draft. Submit it again to send it for review.",
      confirmLabel: "Reopen",
    });
    if (ok) fetcher.submit({ intent: "reopen", applicationId }, { method: "post", action: "/portal/apply" });
  }

  return (
    <div className="px-6 py-10">
      <h2 className="font-heading text-4xl font-medium text-foreground mb-2">{cycleName} application</h2>
      <div className="mt-6 rounded-os-card bg-os-card px-6 py-5 flex flex-col items-start gap-4 border border-os-container">
        <p className="text-sm text-foreground">You withdrew this application. Reopen it?</p>
        <Button type="button" onClick={() => void reopen()} disabled={reopening}>
          {reopening && <Spinner label="Reopening" size="sm" className="text-current" />}
          {reopening ? "Reopening..." : "Reopen application"}
        </Button>
      </div>
    </div>
  );
}
