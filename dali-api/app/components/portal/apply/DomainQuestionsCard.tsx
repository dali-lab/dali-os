import { DocEditor } from "~/components/doc";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { X } from "lucide-react";
import { Radio } from "~/components/ui/Radio";
import type { UrlCheckState } from "~/components/form-builder/QuestionField";
import { FormField } from "~/forms/components/FormField";
import { QuestionList } from "~/hiring/components/ApplicationAnswers";
import { domainLockNote, getDomainColor, getPickedQuestions, type DomainLock, type DomainShape } from "~/hiring/lib/apply-sections";
import type { ApplySegment } from "~/hiring/lib/apply-pages";
import { challengeKey } from "~/hiring/lib/apply-check";
import { FormPageHeading } from "~/forms/components/FormPager";
import { isEmptyBlocks } from "~/lib/blocks";
import type { WordCountViolation } from "~/lib/word-count";
import type { Question } from "~/types";

export type DomainQuestionsCardProps = {
  domainId: string;
  /** The questions this page shows of the domain. */
  segment: ApplySegment;
  domains: DomainShape[];
  hasChallenges: boolean;
  continuedFrom: Record<string, string>;
  continuedInterest: { description: any; questions: Question[] } | null;
  continuedAnswers: Record<string, Record<string, string>>;
  domainAnswers: Record<string, Record<string, string>>;
  pickedChallengeByDomain: Record<string, string>;
  lock: DomainLock | null;
  urlChecks: Record<string, UrlCheckState>;
  urlWarnings: Record<string, string>;
  wordCountErrors: Record<string, WordCountViolation>;
  reusing: boolean;
  stopReusing: (domainId: string, domainName: string) => void;
  toggleDomain: (domainId: string) => void;
  canRemove: boolean;
  handleChallengePick: (domainId: string, challengeVersionId: string) => void;
  setDomainAnswer: (domainId: string, key: string, value: string) => void;
  setContinuedAnswer: (domainId: string, key: string, value: string) => void;
  checkUrlField: (key: string, url: string, type: "github_url" | "figma_url" | "drive_url") => void;
};

export function DomainQuestionsCard({
  domainId,
  segment,
  domains,
  hasChallenges,
  continuedFrom,
  continuedInterest,
  continuedAnswers,
  domainAnswers,
  pickedChallengeByDomain,
  lock,
  urlChecks,
  urlWarnings,
  wordCountErrors,
  reusing,
  stopReusing,
  toggleDomain,
  canRemove,
  handleChallengePick,
  setDomainAnswer,
  setContinuedAnswer,
  checkUrlField,
}: DomainQuestionsCardProps) {
  const domainIndex = domains.findIndex((d: DomainShape) => d.id === domainId);
  const domain = domains[domainIndex];
  const waitlistedCycle = continuedFrom[domainId];
  // No challenges, no per-domain questions: the domain pick is enough.
  if (!domain || (!hasChallenges && !waitlistedCycle)) return null;
  const color = getDomainColor(domainIndex);
  const pickedCvId = pickedChallengeByDomain[domainId] ?? null;
  const pickedQuestions = getPickedQuestions(domain, pickedCvId);
  const showPicker = domain.challenges.length > 1;
  const anchor = segment.first ? `section-domain-${domainId}` : undefined;
  const heading = (
    <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${color.bg}`} />
      {domain.name}
    </h2>
  );
  const pageHeading = <FormPageHeading page={segment} />;

  // Reusing a waitlisted application: its answers read-only, then the
  // continued interest form.
  if (waitlistedCycle) {
    return (
      <div id={anchor} data-apply-part={`domain-${domainId}`} className="scroll-mt-24 space-y-6 rounded-os-card border border-border bg-card px-5 py-5 max-md:scroll-mt-32">
        <div className="flex items-center justify-between gap-3">
          {heading}
          {segment.first && !lock && <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => stopReusing(domainId, domain.name)}
            disabled={reusing}
          >
            Start a new application
          </Button>}
        </div>
        {segment.first && <p className="text-sm text-muted-foreground">
          {lock && `${domainLockNote(domain, lock)} `}Your waitlisted application from {waitlistedCycle}. These answers can't be edited.
        </p>}
        {segment.first && pickedQuestions.length > 0 && (
          <QuestionList
            questions={pickedQuestions}
            answers={domainAnswers[domainId] ?? {}}
            presigned={false}
          />
        )}
        <div className={segment.first ? "border-t border-border pt-6 space-y-6" : "space-y-6"}>
          <h3 className="text-sm font-semibold text-foreground">
            Continued interest
          </h3>
          {pageHeading}
          {segment.first && !isEmptyBlocks(continuedInterest?.description) && (
            <div className="text-foreground">
              <DocEditor
                features="notes"
                density="compact"
                editable={false}
                initialContent={continuedInterest!.description}
              />
            </div>
          )}
          {lock ? (
            <QuestionList questions={segment.questions} answers={continuedAnswers[domainId] ?? {}} presigned={false} />
          ) : segment.questions.map(q => (
            <FormField
              key={q.key}
              id={`question-${q.key}`}
              question={q}
              labelClassName="font-semibold"
              value={continuedAnswers[domainId]?.[q.key] ?? ""}
              onChange={v => setContinuedAnswer(domainId, q.key, v)}
              urlCheckState={urlChecks[q.key]}
              onUrlBlur={() => checkUrlField(q.key, continuedAnswers[domainId]?.[q.key] ?? "", q.type as "github_url" | "figma_url" | "drive_url")}
              belowField={
                <>
                  {urlWarnings[q.key] && (
                    <p className="text-xs text-os-amber mt-1">{urlWarnings[q.key]}</p>
                  )}
                  {wordCountErrors[q.key] && (
                    <p className="text-xs text-destructive mt-1">
                      Over the {wordCountErrors[q.key].maxWords}-word limit ({wordCountErrors[q.key].wordCount} words).
                    </p>
                  )}
                </>
              }
            />
          ))}
        </div>
      </div>
    );
  }

  if (lock) {
    return (
      <div id={anchor} data-apply-part={`domain-${domainId}`} className="scroll-mt-24 space-y-6 rounded-os-card border border-border bg-card px-5 py-5 max-md:scroll-mt-32">
        {heading}
        <p className="text-sm text-muted-foreground">
          {domainLockNote(domain, lock)}
        </p>
        {pickedQuestions.length > 0 && (
          <QuestionList
            questions={pickedQuestions}
            answers={domainAnswers[domainId] ?? {}}
            presigned={false}
          />
        )}
      </div>
    );
  }

  return (
    <div id={anchor} data-apply-part={`domain-${domainId}`} className="scroll-mt-24 space-y-6 rounded-os-card border border-border bg-card px-5 py-5 max-md:scroll-mt-32">
      <div className="flex items-center justify-between">
        {heading}
        {segment.first && canRemove && (
          <IconButton
            label={`Remove ${domain.name}`}
            icon={X}
            tone="destructive"
            onClick={() => toggleDomain(domainId)}
          />
        )}
      </div>

      {segment.first && showPicker && (
        <div id={`question-${challengeKey(domainId)}`} className="scroll-mt-24">
          <p className="text-sm font-semibold text-foreground mb-2">
            Choose your {domain.name} challenge <span className="os-required-mark">*</span>
          </p>
          <div className="space-y-2">
            {domain.challenges.map(c => (
              <Radio
                key={c.challengeVersionId}
                name={`challenge-${domainId}`}
                value={c.challengeVersionId}
                checked={pickedCvId === c.challengeVersionId}
                onChange={() => handleChallengePick(domainId, c.challengeVersionId)}
                label={<span className="text-foreground">{c.challengeName}</span>}
                className="text-sm"
              />
            ))}
          </div>
          {pickedCvId && (
            <p className="text-xs text-muted-foreground mt-2">
              Switching to a different challenge will clear your answers for this domain.
            </p>
          )}
        </div>
      )}

      {pickedCvId ? (
        <>
          {(() => {
            const pickedChallenge = domain.challenges.find(c => c.challengeVersionId === pickedCvId);
            return segment.first && !isEmptyBlocks(pickedChallenge?.description) ? (
              <div className="text-foreground">
                {/* Keyed per picked challenge: DocEditor reads
                    initialContent once, so switching must remount. */}
                <DocEditor
                  key={pickedCvId}
                  features="notes"
                  density="compact"
                  editable={false}
                  initialContent={pickedChallenge!.description}
                />
              </div>
            ) : null;
          })()}
          {pageHeading}
          {segment.questions.map((q) => (
            <FormField
              key={q.key}
              id={`question-${q.key}`}
              question={q}
              labelClassName="font-semibold"
              value={domainAnswers[domainId]?.[q.key] ?? ""}
              onChange={v => setDomainAnswer(domainId, q.key, v)}
              urlCheckState={urlChecks[q.key]}
              onUrlBlur={() => checkUrlField(q.key, domainAnswers[domainId]?.[q.key] ?? "", q.type as "github_url" | "figma_url" | "drive_url")}
              belowField={
                <>
                  {urlWarnings[q.key] && (
                    <p className="text-xs text-os-amber mt-1">{urlWarnings[q.key]}</p>
                  )}
                  {wordCountErrors[q.key] && (
                    <p className="text-xs text-destructive mt-1">
                      Over the {wordCountErrors[q.key].maxWords}-word limit ({wordCountErrors[q.key].wordCount} words).
                    </p>
                  )}
                </>
              }
            />
          ))}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Pick a challenge above to see this domain's questions.
        </p>
      )}
    </div>
  );
}
