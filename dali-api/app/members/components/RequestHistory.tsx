import { useEffect, useRef, useState } from "react";
import { Coffee, FileText } from "lucide-react";
import { useFetcher } from "react-router";
import { Button } from "~/components/ui/Button";
import { notifyTasksChanged } from "~/components/RsvpButtons";
import {
  historyStatus,
  historyTitle,
  type CoffeeChatKind,
  type RequestHistoryEntry,
} from "~/members/lib/coffee-chat";
import { DeclineReasonModal } from "./CoffeeChatDecline";

const KIND_ICON: Record<CoffeeChatKind, typeof Coffee> = { CoffeeChat: Coffee, ResumeReview: FileText };

type AnswerResult = { error?: string; email?: string | null } | null;

function WaitingActions({ id, firstName }: { id: string; firstName: string }) {
  const fetcher = useFetcher<AnswerResult>();
  const [declining, setDeclining] = useState(false);
  const busy = fetcher.state !== "idle";
  const submitted = useRef(false);

  useEffect(() => {
    if (busy) submitted.current = true;
    else if (submitted.current) {
      submitted.current = false;
      if (!fetcher.data?.error) {
        setDeclining(false);
        notifyTasksChanged();
      }
    }
  }, [busy, fetcher.data]);

  const answer = (value: "accept" | "decline", reason?: string) =>
    fetcher.submit(reason ? { answer: value, reason } : { answer: value }, { method: "post", action: `/coffee-chats/${id}` });

  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <Button size="sm" onClick={() => answer("accept")} disabled={busy}>
        Accept
      </Button>
      <Button size="sm" variant="secondary" onClick={() => setDeclining(true)} disabled={busy}>
        Decline
      </Button>
      {!declining && fetcher.data?.error && <p className="text-xs text-destructive">{fetcher.data.error}</p>}
      <DeclineReasonModal
        open={declining}
        firstName={firstName}
        busy={busy}
        error={fetcher.data?.error}
        onClose={() => setDeclining(false)}
        onDecline={(reason) => answer("decline", reason)}
      />
    </div>
  );
}

export function RequestHistory({ entries, firstName }: { entries: RequestHistoryEntry[]; firstName: string }) {
  if (entries.length === 0) return null;
  return (
    <section aria-label="Requests between you" className="flex w-full flex-col gap-2 sm:w-72">
      <h2 className="text-xs font-semibold text-muted-foreground sm:text-right">Requests between you</h2>
      <ul className="flex flex-col gap-2">
        {entries.map((entry) => {
          const Icon = KIND_ICON[entry.kind];
          return (
            <li key={entry.id} className="flex items-start gap-2 rounded-os-card bg-card px-3 py-2 border border-border">
              <Icon className="mt-0.5 size-icon-sm shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{historyTitle(entry, firstName)}</p>
                <p className="text-xs text-muted-foreground">{historyStatus(entry)}</p>
                {entry.declineReason && (
                  <p className="mt-1 break-words text-xs italic text-muted-foreground">&ldquo;{entry.declineReason}&rdquo;</p>
                )}
                {entry.direction === "received" && entry.status === "Pending" && (
                  <WaitingActions id={entry.id} firstName={firstName} />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
