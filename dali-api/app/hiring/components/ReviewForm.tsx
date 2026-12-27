import { EMPTY_VALUE } from "~/components/ui/EmptyValue";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Check, ChevronRight, HelpCircle } from "lucide-react";
import type { RubricCriterion } from "~/types";
import type { NextReview } from "~/hiring/lib/next-review.server";
import { DocEditor } from "~/components/doc";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Popover } from "~/components/ui/floating";
import { SaveStatus, type SaveState } from "~/components/ui/SaveStatus";
import { Segmented } from "~/components/ui/Segmented";
import { TextArea } from "~/components/ui/TextArea";
import { Z } from "~/components/ui/z";
import { PANEL_TITLE } from "~/components/ApplicantPanel";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { formatDateTime } from "~/lib/display";
import { cn } from "~/lib/cn";
import { reviewHref } from "~/hiring/lib/review-href";
import { recommendationLabel, RECOMMENDATIONS } from "~/hiring/lib/labels";

export type RubricSection = { label: string; criteria: RubricCriterion[] };

export function scoredCount(sections: RubricSection[], scores: Record<string, number>) {
  const criteria = sections.flatMap((s) => s.criteria);
  return { scored: criteria.filter((c) => scores[c.key] != null).length, total: criteria.length };
}

export function RecommendationPicker({
  value,
  onChange,
  label = "Recommendation",
  disabled,
}: {
  value: string | null;
  onChange: (next: string) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <Segmented<string>
      look="tiles"
      ariaLabel={label}
      value={value ?? ""}
      onChange={onChange}
      disabled={disabled}
      options={RECOMMENDATIONS.map((r) => ({ value: r, label: recommendationLabel(r) }))}
      className="flex-wrap gap-1.5"
    />
  );
}

function ScoringGuide({ criteria }: { criteria: RubricCriterion[] }) {
  return (
    <Popover
      align="right"
      ariaLabel="Scoring guide"
      trigger={
        <Button variant="ghost">
          <HelpCircle className="size-icon-sm" aria-hidden />
          Scoring guide
        </Button>
      }
    >
      <ul className="w-72 max-w-[calc(100vw-3rem)] divide-y divide-border px-2">
        {criteria.map((c) => (
          <li key={c.key} className="py-2.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-semibold text-foreground">{c.label}</span>
              <span className="shrink-0 text-xs text-muted-foreground">0 to {c.maxScore}</span>
            </div>
            {c.description && <p className="mt-0.5 text-xs text-muted-foreground">{c.description}</p>}
          </li>
        ))}
      </ul>
    </Popover>
  );
}

function Labelled({ label, optional, children }: { label: string; optional?: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-sm font-semibold text-foreground">
        {label}
        {optional && <span className="ml-1.5 text-xs font-normal text-muted-foreground">Optional</span>}
      </h3>
      {children}
    </div>
  );
}

export function ReviewForm({
  domainName,
  reviewId,
  submittedAt,
  sections,
  scores,
  onScore,
  recommendation,
  onRecommend,
  save,
  submission,
  upNext,
  collab,
  className,
}: {
  domainName: string | null;
  /** Null for someone looking at an application they aren't assigned to. */
  reviewId: string | null;
  submittedAt: string | Date | null;
  sections: RubricSection[];
  scores: Record<string, number>;
  onScore: (key: string, score: number) => void;
  recommendation: string | null;
  onRecommend: (next: string) => void;
  save: { state: SaveState; title?: string; onRetry: () => void };
  submission: { pending: boolean; submit: () => void; unsubmit: () => void };
  upNext: NextReview;
  collab: { token: string | null; userName: string; userId: string };
  className?: string;
}) {
  const tz = useUserTimeZone();
  const submitted = submittedAt != null;
  const criteria = sections.flatMap((s) => s.criteria);
  const { scored, total } = scoredCount(sections, scores);

  const notes = (field: "feedback" | "rejectionRationale", placeholder: string) =>
    reviewId && collab.token ? (
      <DocEditor
        features="notes"
        density="compact"
        editable={!submitted}
        placeholder={placeholder}
        className={cn("rounded-lg border border-os-field-edge bg-os-field", submitted ? "opacity-75" : "focus-within:ring-2 focus-within:ring-ring")}
        collab={{
          documentName: `review:${reviewId}:${field}`,
          token: collab.token,
          userName: collab.userName,
          userId: collab.userId,
        }}
      />
    ) : (
      <TextArea
        rows={3}
        disabled
        aria-label={field === "feedback" ? "Feedback for the team" : "Reason, if we say no"}
        placeholder={reviewId ? "Session expired. Refresh to keep editing." : placeholder}
      />
    );

  return (
    <section
      aria-label="Your review"
      className={cn(
        "flex flex-col rounded-os-card border border-border bg-card lg:sticky lg:top-6 lg:max-h-[calc(100dvh-7rem)] lg:self-start",
        className,
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border py-3 pl-5 pr-3">
        <h2 className={PANEL_TITLE}>{domainName ? `Your review for ${domainName}` : "Your review"}</h2>
        {submitted ? (
          <Button variant="secondary" onClick={submission.unsubmit} pending={submission.pending}>
            Unsubmit and edit
          </Button>
        ) : (
          criteria.length > 0 && <ScoringGuide criteria={criteria} />
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-5 p-5 lg:overflow-y-auto">
        {!reviewId && (
          <p className="text-sm text-muted-foreground">Only assigned reviewers can save a review.</p>
        )}
        {submitted && (
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Check className="size-icon-sm shrink-0 text-os-green" aria-hidden />
            Submitted {formatDateTime(submittedAt, tz)}
          </p>
        )}

        {criteria.length === 0 && (
          <p className="text-sm text-muted-foreground">No rubric attached to this application.</p>
        )}
        {submitted ? (
          <dl className="flex flex-col gap-2 text-sm">
            {criteria.map((c) => (
              <div key={c.key} className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{c.label}</dt>
                <dd className="font-semibold tabular-nums text-foreground">{scores[c.key] ?? EMPTY_VALUE}</dd>
              </div>
            ))}
            <div className={cn("flex justify-between gap-4", criteria.length > 0 && "border-t border-border pt-3")}>
              <dt className="text-muted-foreground">Recommendation</dt>
              <dd className="font-semibold text-foreground">
                {recommendation ? recommendationLabel(recommendation) : EMPTY_VALUE}
              </dd>
            </div>
          </dl>
        ) : (
          sections.map((section) => (
            <div key={section.label} className="flex flex-col gap-4">
              {sections.length > 1 && <p className="text-xs font-medium text-muted-foreground">{section.label}</p>}
              {section.criteria.map((c) => (
                <div key={c.key} className="flex flex-col gap-1.5">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">{c.label}</h3>
                    {c.description && <p className="text-xs text-muted-foreground">{c.description}</p>}
                  </div>
                  <Segmented<string>
                    look="tiles"
                    ariaLabel={c.label}
                    disabled={!reviewId || submission.pending}
                    value={scores[c.key] == null ? "" : String(scores[c.key])}
                    onChange={(v) => onScore(c.key, Number(v))}
                    options={Array.from({ length: c.maxScore + 1 }, (_, n) => ({ value: String(n), label: String(n) }))}
                    className="flex-wrap gap-1.5"
                  />
                </div>
              ))}
            </div>
          ))
        )}

        <Labelled label="Feedback for the team">
          {notes("feedback", "What stood out, good or bad")}
          {!submitted && <p className="text-xs text-muted-foreground">The applicant never sees this.</p>}
        </Labelled>
        <Labelled label="Reason, if we say no" optional={!submitted}>
          {notes("rejectionRationale", "What could we tell them")}
        </Labelled>
        {!submitted && (
          <Labelled label="Recommendation">
            <RecommendationPicker value={recommendation} onChange={onRecommend} disabled={!reviewId || submission.pending} />
          </Labelled>
        )}
      </div>

      {reviewId && (
        <div
          className={cn(
            "sticky bottom-0 flex min-h-[56px] shrink-0 items-center justify-between gap-3 rounded-b-os-card border-t border-border bg-card py-3 pl-5 pr-3",
            Z.sticky,
          )}
        >
          {submitted ? (
            <>
              <p className="text-sm text-muted-foreground">
                {upNext.left === 0 ? "That was your last review." : `${upNext.left} ${upNext.left === 1 ? "review" : "reviews"} left`}
              </p>
              {upNext.next ? (
                <Link
                  to={reviewHref(upNext.next.applicationId, upNext.next.domainId)}
                  className={buttonClasses("primary", "md", "min-w-0")}
                >
                  <span className="truncate">Next: {[upNext.next.name, upNext.next.domainName].filter(Boolean).join(", ")}</span>
                  <ChevronRight className="size-icon-sm shrink-0" aria-hidden />
                </Link>
              ) : (
                <Link to="/hiring" className={buttonClasses("secondary")}>
                  Back to My work
                </Link>
              )}
            </>
          ) : (
            <>
              <div className="flex flex-col">
                {total > 0 && (
                  <span className="text-sm font-semibold tabular-nums text-foreground">
                    {scored} of {total} scored
                  </span>
                )}
                <SaveStatus state={save.state} onRetry={save.onRetry} title={save.title} />
              </div>
              <Button onClick={submission.submit} pending={submission.pending}>
                Submit review
              </Button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
