import { FileSignature, Hash } from "lucide-react";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { useIssueTermAgreements } from "~/signing/components/IssueTermAgreementsButton";
import { sanitizeChannelName } from "~/slack/lib/channel-name";

/** The two steps after placement, in the page's own menu. */
export function TermSetup({ termId, termCode }: { termId: string; termCode: string }) {
  const dialog = useDialog();
  const toast = useToast();
  const { issue, busy } = useIssueTermAgreements(termId);

  async function createChannel() {
    const entered = await dialog.prompt({
      title: termCode ? `Create the Slack channel for ${termCode}?` : "Create the term's Slack channel?",
      description: "Core, Admins and everyone staffed on a project this term are invited. You can't undo it from here.",
      label: "Channel name",
      defaultValue: sanitizeChannelName(termCode),
      confirmLabel: "Create",
      validate: (v) => (v.trim() ? null : "Enter a channel name."),
    });
    const name = entered?.trim();
    if (!name) return;
    try {
      const res = await fetch("/api/staffing/term-channel", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ termId, channel: name }),
      });
      const json = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (res.ok) toast.success(json.message ?? `#${name} created.`);
      else toast.error(json.error ?? `Couldn't create #${name}. Try again.`);
    } catch {
      toast.error(`Couldn't create #${name}. Check your connection and try again.`);
    }
  }

  return (
    <PageBarMenuItems
      items={[
        { group: "contents", key: "term-channel", label: "Create term Slack channel", icon: Hash, onSelect: () => void createChannel() },
        { group: "contents", key: "term-agreements", label: "Issue term agreements", icon: FileSignature, disabled: busy, onSelect: () => void issue() },
      ]}
    />
  );
}
