import { useFetcher } from "react-router";
import { CalendarPlus, Check } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import type { OfferingInviteStatus } from "~/education/lib/session-invite-sync.server";

const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

export function SessionInvites({ status }: { status: OfferingInviteStatus | null }) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const { confirm } = useDialog();
  if (!status || status.upcoming === 0 || status.people === 0) return null;

  const error = fetcher.state === "idle" ? fetcher.data?.error : undefined;

  if (status.notInvited === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
        <Check className="size-icon-sm" aria-hidden />
        Calendar invites sent
      </span>
    );
  }

  const send = async () => {
    const ok = await confirm({
      title: `Send calendar invites to ${people(status.notInvited)}?`,
      description:
        "Approved students and instructors get an invite for each upcoming session from the Education calendar. People who already have the invites aren't sent them again.",
      confirmLabel: "Send",
    });
    if (ok) fetcher.submit({ intent: "send-session-invites" }, { method: "post" });
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {error && (
        <span role="alert" className="text-sm text-destructive">
          {error}
        </span>
      )}
      <Button variant="secondary" pending={fetcher.state !== "idle"} onClick={send}>
        <CalendarPlus className="size-icon" aria-hidden />
        Send calendar invites
      </Button>
    </span>
  );
}
