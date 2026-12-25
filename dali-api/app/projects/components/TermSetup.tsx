import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { TextInput } from "~/components/ui/TextInput";
import { useDialog } from "~/components/ui/dialog";
import { Popover } from "~/components/ui/floating";
import { OS_PANEL_CLASS } from "~/components/ui/floating/styles";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { IssueTermAgreementsButton } from "~/signing/components/IssueTermAgreementsButton";
import { sanitizeChannelName } from "~/slack/lib/channel-name";

export function TermSetup({ termId, termCode }: { termId: string; termCode: string }) {
  const dialog = useDialog();
  const toast = useToast();
  const [channel, setChannel] = useState(sanitizeChannelName(termCode));
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    setChannel(sanitizeChannelName(termCode));
    setResult(null);
  }, [termId, termCode]);

  async function createChannel() {
    const entered = await dialog.prompt({
      title: termCode ? `Create the Slack channel for ${termCode}?` : "Create the term's Slack channel?",
      description: "Core, Admins and everyone staffed on a project this term are invited. You can't undo it from here.",
      label: "Channel name",
      defaultValue: sanitizeChannelName(termCode),
      confirmLabel: "Create",
    });
    if (!confirmed) return;
    setRunning(true);
    setResult(null);
    // The confirm closes the popover, so the outcome also shows as a toast.
    const finish = (ok: boolean, message: string) => {
      setResult({ ok, message });
      if (ok) toast.success(message);
      else toast.error(message);
    };
    try {
      const res = await fetch("/api/staffing/term-channel", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ termId, channel: name }),
      });
      const json = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (res.ok) finish(true, json.message ?? `#${name} created.`);
      else finish(false, json.error ?? `Couldn't create #${name}. Try again.`);
    } catch {
      finish(false, `Couldn't create #${name}. Check your connection and try again.`);
    } finally {
      setRunning(false);
    }
  }

  const forTerm = termCode ? ` for ${termCode}` : "";
  return (
    <Popover
      align="right"
      ariaLabel={`Term setup${forTerm}`}
      panelClassName={cn(OS_PANEL_CLASS, "w-[22rem] max-w-[calc(100vw-1rem)]")}
      trigger={
        <Button variant="secondary">
          Term setup
          <ChevronDown className="size-icon-sm" aria-hidden />
        </Button>
      }
    >
      <div className="flex flex-col gap-3 p-2.5">
        <section className="flex flex-col gap-2">
          <div>
            <h3 className="text-sm font-medium text-foreground">Slack channel{forTerm}</h3>
            <p className="text-xs text-muted-foreground">Invites Core, Admins and everyone staffed</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground" aria-hidden>
              #
            </span>
            <TextInput
              size="sm"
              value={channel}
              disabled={running}
              onChange={(e) => setChannel(e.target.value)}
              aria-label="Term channel name"
              className="min-w-0 flex-1"
            />
            <Button pending={running}
              variant="secondary"
              disabled={running || !channel.trim()}
              onClick={() => void createChannel()}
            >
              Create
            </Button>
          </div>
          {result && (
            <p role="status" className={cn("text-xs", result.ok ? "text-os-green" : "text-destructive")}>
              {result.message}
            </p>
          )}
        </section>
        <hr className="border-border" />
        <section className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-medium text-foreground">Agreements{forTerm}</h3>
            <p className="text-xs text-muted-foreground">Sent to everyone on a finalized project</p>
          </div>
          <IssueTermAgreementsButton termId={termId} label="Issue" />
        </section>
      </div>
    </Popover>
  );
}
