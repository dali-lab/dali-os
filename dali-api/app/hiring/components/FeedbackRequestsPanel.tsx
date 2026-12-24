import { useEffect, useState } from "react";
import { Button } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { Spinner } from "~/components/ui/Spinner";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { useToast } from "~/components/ui/toast";
import { SetupCard } from "~/hiring/components/cycle-setup/SetupCard";
import type { FeedbackRequestRow } from "~/hiring/lib/feedback-requests";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { formatInTimeZone } from "~/lib/timezone";

export function FeedbackRequestsPanel({ cycleId, domainId }: { cycleId: string; domainId?: string }) {
  const toast = useToast();
  const timeZone = useUserTimeZone();
  const formatDay = (iso: string) => formatInTimeZone(iso, timeZone, { month: "short", day: "numeric", year: "numeric" });
  const [rows, setRows] = useState<FeedbackRequestRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [marking, setMarking] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setFailed(false);
    const query = domainId ? `?domainId=${encodeURIComponent(domainId)}` : "";
    fetch(`/api/hiring/cycles/${cycleId}/feedback-requests${query}`, { credentials: "include" })
      .then((r) => {
        if (!r.ok) throw new Error(`feedback-requests ${r.status}`);
        return r.json() as Promise<{ requests: FeedbackRequestRow[] }>;
      })
      .then((body) => {
        if (!cancelled) setRows(body.requests);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [cycleId, domainId]);

  async function markAnswered(id: string) {
    setMarking(id);
    try {
      const res = await fetch(`/api/hiring/feedback-requests/${id}/answer`, { method: "POST", credentials: "include" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body.error ?? "Couldn't mark it answered.");
        return;
      }
      setRows((prev) => prev?.map((r) => (r.id === id ? { ...r, answeredAt: body.answeredAt, answeredByName: body.answeredByName } : r)) ?? prev);
      toast.success("Marked answered");
    } catch {
      toast.error("Couldn't mark it answered.");
    } finally {
      setMarking(null);
    }
  }

  const open = rows?.filter((r) => !r.answeredAt).length ?? 0;

  return (
    <SetupCard
      title="Feedback requests"
      description="Applicants who weren't accepted and asked for feedback. Reply to them by email, then mark the request answered."
      action={open > 0 ? <Pill dot="waiting">{open} open</Pill> : undefined}
    >
      {failed ? (
        <p className="text-sm text-destructive">Couldn't load feedback requests. Refresh to try again.</p>
      ) : rows === null ? (
        <Spinner label="Loading feedback requests" />
      ) : rows.length === 0 ? (
        <EmptyState art="inbox-tray" title="No feedback requests">
          Requests from applicants who weren't accepted show up here.
        </EmptyState>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-medium text-foreground">
                  {r.applicantName}
                  {!domainId && <span className="text-muted-foreground"> · {r.domainName}</span>}
                </span>
                <span className="text-sm text-muted-foreground">
                  {r.applicantEmail ? (
                    <a href={`mailto:${r.applicantEmail}`} className="hover:underline">
                      {r.applicantEmail}
                    </a>
                  ) : (
                    "No email on file"
                  )}
                  {" · "}Requested {formatDay(r.requestedAt)}
                </span>
              </div>
              {r.answeredAt ? (
                <span className="text-sm text-muted-foreground">
                  Answered {formatDay(r.answeredAt)}
                  {r.answeredByName ? ` by ${r.answeredByName}` : ""}
                </span>
              ) : (
                <Button variant="secondary" onClick={() => markAnswered(r.id)} disabled={marking === r.id}>
                  {marking === r.id ? "Saving…" : "Mark answered"}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </SetupCard>
  );
}
