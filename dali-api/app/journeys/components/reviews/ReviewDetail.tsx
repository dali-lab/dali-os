import type { StatusMeaning } from "~/lib/status-meaning";
import { useState } from "react";
import { Link, useFetcher } from "react-router";
import { Check, FlaskConical, X } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { buttonClasses } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import { relativeTime } from "~/lib/relative-time";
import type { ReviewEntry } from "~/journeys/lib/studio.server";
import type { SubmissionStatus } from "~/journeys/lib/studio-types";
import { TextArea } from "~/components/ui/TextArea";

const STATUS_PILLS: Partial<Record<SubmissionStatus, { label: string; dot: StatusMeaning }>> = {
  submitted: { label: "Waiting for review", dot: "waiting" },
  approved: { label: "Approved", dot: "done" },
  "changes-requested": { label: "Changes requested", dot: "stopped" },
};

/** One submission: open the lab to see the work, leave feedback, decide. */
export function ReviewDetail({ entry }: { entry: ReviewEntry }) {
  const { submission, studio, learner } = entry;
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const [note, setNote] = useState(submission.mentorNote ?? "");
  const pending = submission.status === "submitted";
  const mentorIds = studio.criteria.filter((c) => c.mode === "mentor").map((c) => c.id);
  const busy = fetcher.state !== "idle";
  const pill = STATUS_PILLS[submission.status];
  const firstName = learner.name.split(" ")[0] || "the learner";

  const decide = (decision: "approved" | "changes-requested") => {
    const mentorChecks =
      decision === "approved" ? Object.fromEntries(mentorIds.map((id) => [id, true])) : submission.mentorChecks;
    fetcher.submit(
      { submissionId: submission.id, decision, note, mentorChecks: JSON.stringify(mentorChecks) },
      { method: "post" },
    );
  };

  return (
    <div className="flex flex-col overflow-hidden border border-border bg-card rounded-os-card">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4 border-b border-border px-4 py-3">
        <div className="flex min-w-0 max-w-full items-center max-sm:basis-full gap-3">
          <Avatar photoUrl={learner.photoUrl} name={learner.name} size="sm" />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold">{studio.title}</h2>
            <p className="truncate text-xs text-os-muted">
              {learner.name} · {entry.moduleTitle} · {entry.journeyTitle}
              {submission.submittedAt && <> · Submitted {relativeTime(submission.submittedAt)}</>}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {pill && <Pill dot={pill.dot}>{pill.label}</Pill>}
          <Link to={entry.labHref} className={buttonClasses("primary")}>
            <FlaskConical className="size-icon-sm" aria-hidden />
            Try the lab
          </Link>
        </div>
      </header>

      <div className="os-form px-5 py-5">
        <label className="flex flex-col gap-1.5 text-sm text-muted-foreground">
          <span>Feedback for {firstName}</span>
          <TextArea
            rows={4}
            value={note}
            disabled={!pending}
            placeholder="What's working, and what to change"
            onChange={(e) => setNote(e.target.value)}
            className="leading-6"
          />
        </label>
        {fetcher.data && !fetcher.data.ok && <p className="mt-2 text-sm text-destructive">{fetcher.data.error}</p>}
      </div>

      <div className="shrink-0 border-t border-border px-4 py-3">
        {pending ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={!note.trim() || busy}
              title={note.trim() ? undefined : "Say what to change in the feedback"}
              onClick={() => decide("changes-requested")}
              className={buttonClasses("ghost")}
            >
              <X className="size-icon" aria-hidden />
              Request changes
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => decide("approved")}
              className={buttonClasses("primary")}
            >
              <Check className="size-icon" aria-hidden />
              Approve
            </button>
          </div>
        ) : (
          <p className={cn("text-sm", submission.status === "approved" ? "text-os-green" : "text-destructive")}>
            {submission.status === "approved" ? "Approved" : "Changes requested"}
            {submission.reviewerName && <span className="text-muted-foreground"> by {submission.reviewerName}</span>}
            {submission.reviewedAt && <span className="text-os-muted"> · {relativeTime(submission.reviewedAt)}</span>}
          </p>
        )}
      </div>
    </div>
  );
}
