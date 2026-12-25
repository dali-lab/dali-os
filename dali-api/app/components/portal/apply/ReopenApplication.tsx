import { useEffect } from "react";
import { useFetcher } from "react-router";
import { PageTitle } from "~/components/PageTitle";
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
      <PageTitle>{`${cycleName} application`}</PageTitle>
      <div className="mt-6 rounded-os-card bg-card px-6 py-5 flex flex-col items-start gap-4 border border-border">
        <p className="text-sm text-foreground">You withdrew this application. Reopen it?</p>
        <Button type="button" onClick={() => void reopen()} pending={reopening}>
          {reopening && <Spinner label="Reopening" size="sm" className="text-current" />}
          Reopen application
        </Button>
      </div>
    </div>
  );
}
