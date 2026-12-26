import { useState } from "react";
import type { DomainRoundSummary } from "~/hiring/lib/domain-lead-types";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";
import { sendJson } from "~/hiring/lib/lead-cycle-fetch";
import type { DelibsSession } from "~/hiring/components/domain-lead/table-shared";

// One row per delib round, in timeline order.
export function roundPurpose(r: DomainRoundSummary): string {
  if (r.isFinal) return "Accept, waitlist, or reject";
  if (r.leadsToInterviews) return "Decide who interviews";
  return "Decide who moves on";
}

export function DelibsSection({ cycleId, domainId, sessions, rounds }: {
  cycleId: string;
  domainId: string;
  sessions: DelibsSession[];
  rounds: DomainRoundSummary[];
}) {
  const toast = useToast();
  const [loading, setLoading] = useState<string | null>(null);

  async function openDelibs(roundId: string) {
    setLoading(roundId);
    const sent = await sendJson<{ id: string }>(
      `/api/hiring/cycles/${cycleId}/delibs`,
      "Couldn't open delibs. Try again.",
      { json: { domainId, roundId } },
    );
    if (sent.ok) window.location.href = `/hiring/domain-lead/delibs/${sent.body.id}`;
    else toast.error(sent.error);
    setLoading(null);
  }

  function renderButton(round: DomainRoundSummary, session: DelibsSession | undefined) {
    const count = round.count;
    const countLabel = ` (${count})`;
    if (session?.status === "Active") {
      return (
        <a href={`/hiring/domain-lead/delibs/${session.id}`} className={buttonClasses("secondary")}>
          Continue{countLabel}
        </a>
      );
    }
    const reopen = session?.status === "Closed";
    return (
      <Button
        variant="secondary"
        onClick={() => openDelibs(round.id)}
        pending={loading === round.id}
        disabled={count === 0}
      >
        {`${reopen ? "Reopen" : "Start"}${countLabel}`}
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {rounds.map((round) => (
        <div key={round.id} className="flex flex-wrap items-center justify-between gap-3 rounded-os-item bg-popover px-4 py-3 border border-border">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-semibold text-foreground">{round.label}</span>
            <span className="text-sm text-muted-foreground">{roundPurpose(round)}</span>
          </div>
          {renderButton(round, sessions.find((s) => s.roundId === round.id))}
        </div>
      ))}
    </div>
  );
}
