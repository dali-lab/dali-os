import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { QuestionList } from "~/hiring/components/ApplicationAnswers";
import { getDomainColor, getPickedQuestions, visibleGeneralParts, type DomainLock, type DomainShape } from "~/hiring/lib/apply-sections";
import { returnsLine } from "~/hiring/lib/apply-check";
import { joinNames } from "~/hiring/lib/tracker-stage";
import { termCodeLabel } from "~/lib/display";
import type { Question } from "~/types";

type ContinuedInterest = { description: any; questions: Question[] } | null;

export type ApplyReviewModalProps = {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  submitting: boolean;
  /** Domains that stay behind because they are not finished. */
  leftOut?: string[];
  isAlreadySubmitted: boolean;
  startTermOptions: { id: string; code: string }[];
  startTermId: string | null;
  selectedDomainIds: string[];
  domains: DomainShape[];
  lockedDomains: Record<string, DomainLock>;
  formQuestions: Question[];
  answers: Record<string, string>;
  domainAnswers: Record<string, Record<string, string>>;
  pickedChallengeByDomain: Record<string, string>;
  continuedFrom: Record<string, string>;
  continuedInterest: ContinuedInterest;
  continuedAnswers: Record<string, Record<string, string>>;
};

export function ApplyReviewModal({
  open,
  onClose,
  onConfirm,
  submitting,
  leftOut = [],
  isAlreadySubmitted,
  startTermOptions,
  startTermId,
  selectedDomainIds: allSelectedDomainIds,
  domains,
  lockedDomains,
  formQuestions,
  answers,
  domainAnswers,
  pickedChallengeByDomain,
  continuedFrom,
  continuedInterest,
  continuedAnswers,
}: ApplyReviewModalProps) {
  const lockedAs = (...locks: DomainLock[]) => allSelectedDomainIds.filter(id => locks.includes(lockedDomains[id]));
  const namesOf = (ids: string[]) =>
    ids.map(id => domains.find(d => d.id === id)?.name).filter((name): name is string => !!name);
  const selectedDomainIds = allSelectedDomainIds.filter(
    id => !lockedDomains[id] || ["inReview", "returning"].includes(lockedDomains[id]),
  );
  const returningNames = namesOf(lockedAs("returning"));
  const unsentNames = namesOf(lockedAs("unsent"));
  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="review-modal-title"
      disableEscape={submitting}
      containerClassName={modalCardClass("large")}
    >
      <ModalHeader
        titleId="review-modal-title"
        title={isAlreadySubmitted ? "Review your changes" : "Review your application"}
        subtitle={`Read your answers once more before you ${isAlreadySubmitted ? "send the changes" : "submit"}. You can still go back and edit.`}
        onClose={onClose}
      />

      <div className="space-y-5">
        {startTermOptions.length > 0 && (
          <div className="rounded-os-card bg-card px-5 py-4 border border-border">
            <h3 className="text-sm font-semibold text-foreground mb-1">
              Start term
            </h3>
            <p className="text-sm text-foreground">
              {(() => {
                const picked = startTermOptions.find(t => t.id === startTermId);
                return picked ? termCodeLabel(picked.code) : "Not selected";
              })()}
            </p>
          </div>
        )}

        <div className="rounded-os-card bg-card px-5 py-4 border border-border">
          <h3 className="text-sm font-semibold text-foreground mb-1">
            Domains
          </h3>
          <p className="text-sm text-foreground">
            {selectedDomainIds
              .map(id => domains.find(d => d.id === id)?.name)
              .filter(Boolean)
              .join(", ") || "None selected"}
          </p>
          {leftOut.length > 0 && (
            <p className="mt-2 text-sm text-muted-foreground">
              {joinNames(leftOut)} {leftOut.length === 1 ? "isn't finished, so it stays" : "aren't finished, so they stay"} a draft.
            </p>
          )}
          {(() => {
            const closedSelected = lockedAs("inReview");
            if (closedSelected.length === 0) return null;
            const openNames = selectedDomainIds
              .filter(id => !lockedDomains[id])
              .map(id => domains.find(d => d.id === id)?.name)
              .filter(Boolean);
            const closedNames = closedSelected
              .map(id => domains.find(d => d.id === id)?.name)
              .filter(Boolean);
            return (
              <p className="text-xs text-muted-foreground mt-2">
                Submitting now: {openNames.join(", ") || "none"}. {closedNames.join(", ")}{" "}
                {closedNames.length === 1 ? "is" : "are"} closed and under review, not resubmitted.
              </p>
            );
          })()}
          {returningNames.length > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">{returnsLine(returningNames)}</p>
          )}
          {unsentNames.length > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              {joinNames(unsentNames)} closed before you submitted {unsentNames.length === 1 ? "it, so it" : "them, so they"} won't be reviewed.
            </p>
          )}
        </div>

        {(() => {
          const { before: beforeQuestions } = visibleGeneralParts(formQuestions as Question[], answers);
          return beforeQuestions.length > 0 ? (
            <div className="rounded-os-card bg-card px-5 py-4 border border-border">
              <h3 className="text-sm font-semibold text-foreground mb-4">
                General
              </h3>
              <QuestionList questions={beforeQuestions} answers={answers} presigned={false} />
            </div>
          ) : null;
        })()}

        {selectedDomainIds.map(domainId => {
          const domainIndex = domains.findIndex((d: DomainShape) => d.id === domainId);
          const domain = domains[domainIndex];
          if (!domain) return null;
          const pickedCvId = pickedChallengeByDomain[domainId] ?? null;
          const pickedQuestions = getPickedQuestions(domain, pickedCvId);
          const continuedQuestions = continuedFrom[domainId] ? (continuedInterest?.questions ?? []) : [];
          if (pickedQuestions.length === 0 && continuedQuestions.length === 0) return null;
          const pickedName = domain.challenges.find(c => c.challengeVersionId === pickedCvId)?.challengeName;
          const color = getDomainColor(domainIndex);
          return (
            <div key={domainId} className="rounded-os-card border border-border px-5 py-4">
              <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-foreground">
                <span aria-hidden className={`size-2 shrink-0 rounded-full ${color.bg}`} />
                {domain.name}
              </h3>
              {pickedName && domain.challenges.length > 1 && (
                <p className="text-xs text-muted-foreground mb-3">Challenge: {pickedName}</p>
              )}
              {pickedQuestions.length > 0 && (
                <QuestionList
                  questions={pickedQuestions}
                  answers={domainAnswers[domainId] ?? {}}
                  presigned={false}
                />
              )}
              {continuedQuestions.length > 0 && (
                <div className={pickedQuestions.length > 0 ? "mt-5 border-t border-border pt-4" : undefined}>
                  <p className="text-xs font-semibold text-foreground mb-3">
                    Continued interest
                  </p>
                  <QuestionList
                    questions={continuedQuestions}
                    answers={continuedAnswers[domainId] ?? {}}
                    presigned={false}
                  />
                </div>
              )}
            </div>
          );
        })}

        {(() => {
          const { after: afterQuestions } = visibleGeneralParts(formQuestions as Question[], answers);
          return afterQuestions.length > 0 ? (
            <div className="rounded-os-card bg-card px-5 py-4 border border-border">
              <h3 className="text-sm font-semibold text-foreground mb-4">
                Anything else
              </h3>
              <QuestionList questions={afterQuestions} answers={answers} presigned={false} />
            </div>
          ) : null;
        })()}
      </div>

      <ModalFooter keepsWork cancelLabel="Go back and edit" onCancel={onClose} cancelDisabled={submitting}>
        <Button type="button" onClick={onConfirm} pending={submitting}>
          Confirm submission
        </Button>
      </ModalFooter>
    </Modal>
  );
}
