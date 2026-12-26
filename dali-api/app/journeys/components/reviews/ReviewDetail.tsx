import type { StatusWord } from "~/lib/status-meaning";
import { useMemo, useState } from "react";
import { Link, useFetcher } from "react-router";
import { Check, FlaskConical, X } from "lucide-react";
import { DocEditor } from "~/components/doc";
import { Avatar } from "~/components/ui/Avatar";
import { Button, buttonClasses } from "~/components/ui/Button";
import { StatusTag } from "~/components/ui/Pill";
import { relativeTime } from "~/lib/relative-time";
import { CanvasBoard } from "~/journeys/components/studio/canvas/CanvasBoard";
import { StudioChecklist } from "~/journeys/components/studio/StudioChecklist";
import { LESSON_FEATURES } from "~/journeys/lib/doc-features";
import { evaluateCriteria } from "~/journeys/lib/studio";
import type { ReviewEntry } from "~/journeys/lib/studio.server";
import type { SubmissionStatus } from "~/journeys/lib/studio-types";
import { TextArea } from "~/components/ui/TextArea";

const STATUS_WORD: Partial<Record<SubmissionStatus, StatusWord>> = {
  submitted: "In review",
  approved: "Approved",
  "changes-requested": "Needs changes",
};

/** One submission: see the work, leave feedback, decide. */
export function ReviewDetail({ entry }: { entry: ReviewEntry }) {
  const { submission, studio, learner } = entry;
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const [note, setNote] = useState(submission.mentorNote ?? "");
  const pending = submission.status === "submitted";
  const mentorIds = studio.criteria.filter((c) => c.mode === "mentor").map((c) => c.id);
  const results = useMemo(
    () => evaluateCriteria(studio, submission.work, submission.selfChecks, submission.mentorChecks, submission.status),
    [studio, submission],
  );
  const busy = fetcher.state !== "idle";
  const word = STATUS_WORD[submission.status];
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
              {learner.name}, {entry.moduleTitle}, {entry.journeyTitle}
              {submission.submittedAt && `. Submitted ${relativeTime(submission.submittedAt)}`}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {word && <StatusTag word={word} />}
          <Link to={entry.labHref} title="Opens the lab with your own work, not theirs" className={buttonClasses("secondary")}>
            <FlaskConical className="size-icon-sm" aria-hidden />
            Try it yourself
          </Link>
        </div>
      </header>

      <section aria-label={`Work by ${firstName}`} className="border-b border-border">
        {studio.kind === "canvas" ? (
          <div className="relative h-[50vh]">
            <CanvasBoard mode="learner" readOnly items={submission.work.items ?? []} />
          </div>
        ) : (
          <div className="px-5 py-5">
            <DocEditor key={submission.id} editable={false} features={LESSON_FEATURES} initialContent={submission.work.doc ?? []} />
          </div>
        )}
      </section>
      <div className="border-b border-border px-5 py-5">
        <StudioChecklist results={results} canTick={false} onToggleSelf={() => undefined} />
      </div>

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
            <Button
              variant="ghost"
              disabled={busy}
              disabledReason={!note.trim() && "Say what to change in the feedback."}
              onClick={() => decide("changes-requested")}
            >
              <X className="size-icon" aria-hidden />
              Request changes
            </Button>
            <Button disabled={busy} onClick={() => decide("approved")}>
              <Check className="size-icon" aria-hidden />
              Approve
            </Button>
          </div>
        ) : (
          <p className="flex flex-wrap items-center gap-1.5 text-sm">
            <StatusTag word={submission.status === "approved" ? "Approved" : "Needs changes"} />
            {submission.reviewerName && <span className="text-muted-foreground"> by {submission.reviewerName}</span>}
            {submission.reviewedAt && <span className="text-muted-foreground"> {relativeTime(submission.reviewedAt)}</span>}
          </p>
        )}
      </div>
    </div>
  );
}
