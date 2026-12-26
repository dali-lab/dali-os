import { RecommendationPill } from "~/hiring/components/RecommendationPill";
import type { ReactNode } from "react";
import { PANEL_CARD } from "~/components/ApplicantPanel";
import { SectionHeading } from "~/components/SectionHeading";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { StatusTag } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import { formatDateShort } from "~/lib/display";

export type ReviewsCardReview = {
  id: string;
  reviewerName: string;
  reviewerPhotoUrl?: string | null;
  overallRecommendation?: string | null;
  scores?: Record<string, number> | null;
  feedback?: string | null;
  rejectionRationale?: string | null;
  submittedAt?: string | Date | null;
  /** How many passages this reviewer marked in the answers. */
  highlights?: number;
};

function scoresLine(
  scores: Record<string, number>,
  criteria: Record<string, { label: string; maxScore?: number }>,
) {
  return Object.entries(scores)
    .filter(([, value]) => value != null)
    .map(([key, value]) => {
      const criterion = criteria[key];
      return `${criterion?.label ?? key} ${value}${criterion?.maxScore != null ? `/${criterion.maxScore}` : ""}`;
    })
    .join(", ");
}

/** Every review of one application, on each page that shows them. */
export function ReviewsCard({
  reviews,
  expected,
  criteria,
  highlightsFrom = null,
  onShowHighlights,
  renderRejectionRationale,
}: {
  reviews: ReviewsCardReview[];
  /** How many were assigned, when the page knows. */
  expected?: number;
  criteria: Record<string, { label: string; maxScore?: number }>;
  /** Whose highlights are drawn in the answers right now. */
  highlightsFrom?: string | null;
  onShowHighlights?: (reviewId: string) => void;
  /** Replaces the read-only reason for a no, as with an editor. */
  renderRejectionRationale?: (review: ReviewsCardReview) => ReactNode;
}) {
  const submitted = reviews.filter((r) => r.submittedAt).length;
  return (
    <section className="flex flex-col gap-2">
      <SectionHeading title="Reviews" hint={expected ? `${submitted} of ${expected} in` : submitted > 0 ? `${submitted} in` : undefined} />
      <div className={cn(PANEL_CARD, "divide-y divide-border px-5")}>
        {reviews.length === 0 && <p className="py-4 text-sm text-muted-foreground">No reviews yet.</p>}
        {reviews.map((review) => {
          const scores = scoresLine(review.scores ?? {}, criteria);
          const rationale =
            renderRejectionRationale?.(review) ??
            (review.rejectionRationale?.trim() ? (
              <p className="whitespace-pre-wrap text-sm text-foreground">{review.rejectionRationale}</p>
            ) : null);
          return (
            <article key={review.id} aria-label={`Review by ${review.reviewerName}`} className="flex flex-col gap-1.5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground">
                  <Avatar photoUrl={review.reviewerPhotoUrl} name={review.reviewerName} size="sm" className="shrink-0" />
                  {review.reviewerName}
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  {!review.submittedAt && <StatusTag word="In progress" />}
                  {review.overallRecommendation && <RecommendationPill value={review.overallRecommendation} />}
                </div>
              </div>
              {scores && <p className="text-xs text-muted-foreground">{scores}</p>}
              {review.feedback?.trim() && (
                <p className="whitespace-pre-wrap text-sm text-foreground">{review.feedback}</p>
              )}
              {rationale && (
                <div className="mt-1 flex flex-col gap-1">
                  <h4 className="text-xs font-normal text-muted-foreground">Reason, if we say no</h4>
                  {rationale}
                </div>
              )}
              {(review.submittedAt || (onShowHighlights && review.highlights)) && (
                <div className="flex min-h-[28px] items-center justify-between gap-2 text-xs text-muted-foreground">
                  {review.submittedAt && <span>Submitted {formatDateShort(review.submittedAt)}</span>}
                  {onShowHighlights && !!review.highlights && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="ml-auto"
                      aria-pressed={highlightsFrom === review.id}
                      onClick={() => onShowHighlights(review.id)}
                    >
                      {highlightsFrom === review.id ? "Highlights shown" : "Show highlights"}
                    </Button>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
