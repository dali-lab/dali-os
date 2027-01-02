import { personOption } from "~/components/ui/PersonPicker";
import type { StatusMeaning } from "~/lib/status-meaning";
import { useState, useEffect } from "react";
import { useRevalidator } from "react-router";
import { Plus, Trash2 } from "lucide-react";
import { getReviewStatus } from "~/hiring/lib/review-status";
import { useToast } from "~/components/ui/toast";
import { Select, Tooltip } from "~/components/ui/floating";
import { buttonClasses, Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { Pill } from "~/components/ui/Pill";
import { ReviewModal } from "~/hiring/components/domain-lead/ReviewModal";
import type { DomainAppReview, CycleReviewerRow, RubricCriterionRow } from "~/hiring/components/domain-lead/table-shared";

export function ReviewerAssignmentCell({ domainApplicationId, reviews, cycleReviewers, editable = true, rubricCriteria = [] }: {
  domainApplicationId: string | undefined;
  reviews: DomainAppReview[];
  cycleReviewers: CycleReviewerRow[];
  editable?: boolean;
  rubricCriteria?: RubricCriterionRow[];
}) {
  const toast = useToast();
  const dialog = useDialog();
  const revalidator = useRevalidator();
  const [localReviews, setLocalReviews] = useState(reviews);
  const [adding, setAdding] = useState(false);
  const [selectedReviewerId, setSelectedReviewerId] = useState("");
  const [openReview, setOpenReview] = useState<DomainAppReview | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  // Resync from props after the loader revalidates (e.g. when bulk auto-assign
  // adds reviewers to this row). Without this, the pills shown here would lag
  // behind server state until a hard reload.
  useEffect(() => { setLocalReviews(reviews); }, [reviews]);

  const assignedReviewerIds = new Set(localReviews.map((r) => r.cycleReviewerId));
  const available = cycleReviewers.filter((cr) => !assignedReviewerIds.has(cr.id));

  async function addReviewer() {
    if (!domainApplicationId || !selectedReviewerId) return;
    try {
      const res = await fetch(`/api/hiring/domain-applications/${domainApplicationId}/reviews`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleReviewerId: selectedReviewerId }),
      });
      if (res.ok) {
        const review = await res.json();
        const reviewer = cycleReviewers.find((cr) => cr.id === selectedReviewerId);
        setLocalReviews(prev => [...prev, { ...review, cycleReviewer: reviewer }]);
        setSelectedReviewerId("");
        setAdding(false);
        revalidator.revalidate();
      } else {
        const err = await res.json().catch(() => ({}));
        console.error("Failed to add reviewer:", res.status, err);
        toast.error(`Failed to add reviewer: ${err.error ?? res.statusText}`);
      }
    } catch (e) {
      console.error("Failed to add reviewer:", e);
      toast.error("Couldn't reach the server.");
    }
  }

  async function performRemoveReview(reviewId: string) {
    setRemoving(reviewId);
    try {
      const res = await fetch(`/api/hiring/reviews/${reviewId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        setLocalReviews(prev => prev.filter(r => r.id !== reviewId));
        revalidator.revalidate();
      } else {
        const err = await res.json().catch(() => ({}));
        console.error("Failed to remove review:", res.status, err);
        toast.error(`Failed to remove reviewer: ${err.error ?? res.statusText}`);
      }
    } catch (e) {
      console.error("Failed to remove review:", e);
      toast.error(`Failed to remove reviewer: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setRemoving(null);
    }
  }

  async function requestRemoveReview(review: DomainAppReview) {
    const submitted = getReviewStatus(review) === "submitted";
    const m = review?.cycleReviewer?.user;
    const who =
      m?.firstName && m?.lastName
        ? `${m.firstName} ${m.lastName}`
        : (m?.daliEmail ?? "This reviewer");
    const ok = await dialog.confirm({
      title: submitted
        ? "Remove this reviewer's submitted review?"
        : "Remove this reviewer's in-progress review?",
      description: submitted
        ? `${who} has already submitted. Removing them permanently deletes their scores and feedback.`
        : `${who} has a review in progress. Removing them discards it.`,
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (!ok) return;
    await performRemoveReview(review.id);
  }

  const cellClass = editable && adding
    ? "flex flex-wrap items-center gap-1 rounded-os-item bg-popover p-1.5 border border-border"
    : "flex flex-wrap items-center gap-1";
  return (
    <div className={cellClass}>
      {localReviews.map((r) => {
        const m = r.cycleReviewer?.user;
        const name = m?.firstName && m?.lastName
          ? `${m.firstName} ${m.lastName[0]}.`
          : m?.daliEmail ?? "?";
        const fullName = m?.firstName && m?.lastName
          ? `${m.firstName} ${m.lastName}`
          : m?.daliEmail ?? "Reviewer";
        const status = getReviewStatus(r);
        const dot: StatusMeaning =
          status === "submitted" ? "done" : status === "inProgress" ? "active" : "unset";
        const recommendation = r.overallRecommendation ? `, recommends ${r.overallRecommendation.toLowerCase()}` : "";
        const tooltip =
          status === "submitted"
            ? `${fullName}. Review done${recommendation}. Opens the scores and feedback.`
            : status === "inProgress"
              ? `${fullName}. Review in progress. Opens the scores so far.`
              : `${fullName}. Review not started.`;
        return (
          <Tooltip key={r.id} content={tooltip} variant="rich">
          <span
            role="button"
            tabIndex={0}
            onClick={() => setOpenReview(r)}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setOpenReview(r);
              }
            }}
            aria-label={tooltip}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full transition-opacity hover:opacity-80"
          >
            <Pill dot={dot}>
            {name}
            {editable && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  void requestRemoveReview(r);
                }}
                disabled={removing === r.id}
                className="ml-0.5 text-muted-foreground hover:text-destructive transition-colors"
                aria-label={status === "submitted" ? "Remove reviewer (deletes submitted review)" : "Remove reviewer"}
              >
                <Trash2 className="size-icon-sm" />
              </button>
            )}
            </Pill>
          </span>
          </Tooltip>
        );
      })}
      {editable && adding ? (
        <div className="inline-flex items-center gap-1">
          <span className="text-xs font-semibold text-os-accent-ink">
            Adding reviewer
          </span>
          <Select
            value={selectedReviewerId}
            placeholder="Select..."
            emptyLabel="Every reviewer is already assigned"
            onChange={(v) => setSelectedReviewerId(v)}
            options={available.map((cr) => {
              const m = cr.user;
              return personOption({
                id: cr.id,
                name: m?.firstName && m?.lastName ? `${m.firstName} ${m.lastName}` : m?.daliEmail ?? cr.id,
                photoUrl: m?.photoUrl ?? null,
              });
            })}
            buttonClassName="rounded-full border border-border bg-card px-2.5 py-1 text-xs text-foreground inline-flex items-center justify-between gap-1 transition-colors hover:border-os-container-hi" bare
          />
          <button
            onClick={addReviewer}
            disabled={!selectedReviewerId}
            className={buttonClasses("primary", "sm")}
          >
            Add
          </button>
          <button
            type="button"
            onClick={() => { setAdding(false); setSelectedReviewerId(""); }}
            className={buttonClasses("ghost", "sm")}
          >
            Cancel
          </button>
        </div>
      ) : editable ? (
        <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
          <Plus className="size-icon-sm" /> Add reviewer
        </Button>
      ) : localReviews.length === 0 ? (
        <span className="text-sm text-muted-foreground">No reviewers</span>
      ) : null}
      {openReview && (
        <ReviewModal
          review={openReview}
          rubricCriteria={rubricCriteria}
          onClose={() => setOpenReview(null)}
        />
      )}
    </div>
  );
}
