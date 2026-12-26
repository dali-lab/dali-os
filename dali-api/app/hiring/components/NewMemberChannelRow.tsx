import { termChoices } from "~/lib/terms.shared";
import { useState } from "react";
import { useFetcher } from "react-router";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { Select } from "~/components/ui/floating";
import { newMemberChannelName } from "~/slack/lib/channel-name";

export function NewMemberChannelRow({
  terms,
  defaultTermId,
}: {
  terms: { id: string; code: string }[];
  defaultTermId: string;
}) {
  const fetcher = useFetcher<{ message?: string; error?: string }>();
  const dialog = useDialog();
  const [termId, setTermId] = useState(defaultTermId);
  const termCode = terms.find((t) => t.id === termId)?.code ?? "";
  const channel = newMemberChannelName(termCode);
  const busy = fetcher.state !== "idle";

  async function run() {
    const confirmed = await dialog.confirm({
      title: `Set up #${channel}?`,
      description: `This creates #${channel} on Slack if it doesn't exist, then invites every new member starting in ${termCode}, all ${termCode} Core members and all Admins.`,
      confirmLabel: "Create + invite",
    });
    if (!confirmed) return;
    fetcher.submit(
      { intent: "new-member-channel", termId },
      { method: "post", action: "/hiring/onboarding" },
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">New member Slack channel</p>
          <p className="text-sm text-muted-foreground">
            Creates #{channel} and invites new members starting in {termCode}, Core and Admins.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Select
            ariaLabel="Channel term"
            value={termId}
            disabled={busy}
            onChange={setTermId}
            options={termChoices(terms, { includeAll: false })}
            buttonClassName="w-24"
          />
          <Button variant="secondary" pending={busy} onClick={() => void run()}>
            Create + invite
          </Button>
        </div>
      </div>
      {!busy && fetcher.data?.message && (
        <p role="status" className="text-sm text-os-green">{fetcher.data.message}</p>
      )}
      {!busy && fetcher.data?.error && (
        <p role="alert" className="text-sm text-destructive">{fetcher.data.error}</p>
      )}
    </div>
  );
}
