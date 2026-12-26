import type { Question } from "~/types";
import { visibleQuestions } from "~/forms/lib/form-logic";
import { findMissingRequired } from "~/forms/lib/form-answers";
import { validateWordLimits, type WordCountViolation } from "~/lib/word-count";
import { getPickedQuestions, type DomainShape } from "~/hiring/lib/apply-sections";
import { joinNames } from "~/hiring/lib/tracker-stage";

export type ApplyIssue = {
  key: string;
  /** The part of the application it is in, as named on the page. */
  part: string;
  partId: string;
  label: string;
  kind: "missing" | "too-long";
};

export type ApplyCheck = {
  /** Holds up every domain. */
  shared: ApplyIssue[];
  byDomain: Record<string, ApplyIssue[]>;
  wordCountErrors: Record<string, WordCountViolation>;
};

export const START_TERM_KEY = "start-term";
export const challengeKey = (domainId: string) => `challenge-${domainId}`;

export function checkApplication(input: {
  formQuestions: Question[];
  answers: Record<string, string>;
  generalFrozen: boolean;
  startTermMissing: boolean;
  /** Selected domains that still take answers. */
  openDomainIds: string[];
  domains: DomainShape[];
  hasChallenges: boolean;
  pickedChallengeByDomain: Record<string, string>;
  domainAnswers: Record<string, Record<string, string>>;
  continuedFrom: Record<string, string>;
  continuedQuestions: Question[];
  continuedAnswers: Record<string, Record<string, string>>;
}): ApplyCheck {
  const wordCountErrors: Record<string, WordCountViolation> = {};
  const issuesIn = (all: Question[], answers: Record<string, string>, part: string, partIdOf: (q: Question) => string) => {
    const questions = visibleQuestions(all, answers);
    const long = validateWordLimits(questions, answers);
    Object.assign(wordCountErrors, long);
    const missing = new Set(findMissingRequired(questions, (q) => answers[q.key]).map((q) => q.key));
    return questions.flatMap((q): ApplyIssue[] =>
      missing.has(q.key) || long[q.key]
        ? [{
            key: q.key,
            part,
            partId: partIdOf(q),
            label: q.data.label || "Question",
            kind: missing.has(q.key) ? "missing" : "too-long",
          }]
        : [],
    );
  };

  const shared: ApplyIssue[] = [];
  if (input.startTermMissing) {
    shared.push({ key: START_TERM_KEY, part: "Start term", partId: "setup", label: "Pick the term you would begin in", kind: "missing" });
  }
  if (!input.generalFrozen) {
    shared.push(
      ...issuesIn(input.formQuestions, input.answers, "General", (q) =>
        q.data.afterDomains ? "general-after" : "general-before",
      ).map((issue) => (issue.partId === "general-after" ? { ...issue, part: "Anything else" } : issue)),
    );
  }

  const byDomain: Record<string, ApplyIssue[]> = {};
  for (const domainId of input.openDomainIds) {
    const domain = input.domains.find((d) => d.id === domainId);
    if (!domain) continue;
    const partId = `domain-${domainId}`;
    if (input.continuedFrom[domainId]) {
      byDomain[domainId] = issuesIn(input.continuedQuestions, input.continuedAnswers[domainId] ?? {}, domain.name, () => partId);
    } else if (input.hasChallenges && !input.pickedChallengeByDomain[domainId]) {
      byDomain[domainId] = [{ key: challengeKey(domainId), part: domain.name, partId, label: "Choose a challenge", kind: "missing" }];
    } else {
      byDomain[domainId] = issuesIn(
        getPickedQuestions(domain, input.pickedChallengeByDomain[domainId]),
        input.domainAnswers[domainId] ?? {},
        domain.name,
        () => partId,
      );
    }
  }
  return { shared, byDomain, wordCountErrors };
}

export type SubmitPlan = {
  sendIds: string[];
  leftOut: string[];
  label: string;
  summary: string;
  /** Why nothing can be sent yet. */
  blocked: string | null;
};

function countLine(issues: ApplyIssue[]): string {
  const missing = issues.filter((i) => i.kind === "missing").length;
  const long = issues.length - missing;
  const parts = [
    missing > 0 && `${missing} answer${missing === 1 ? " is" : "s are"} missing`,
    long > 0 && `${long} answer${long === 1 ? " is" : "s are"} over the word limit`,
  ].filter(Boolean);
  return `${parts.join(" and ")}.`;
}

/** What a reopened application brings back without being asked again. */
export function returnsLine(names: string[]): string {
  return `${joinNames(names)} ${names.length === 1 ? "goes back into review as you sent it" : "go back into review as you sent them"}.`;
}

/** What Submit would send right now, and what its button says. A finished domain can go without the others. */
export function submitPlan(
  check: ApplyCheck,
  openDomains: { id: string; name: string; submitted: boolean }[],
  /** Closed domains a reopened application brings back as they were sent. */
  returningNames: string[] = [],
): SubmitPlan {
  const finished = openDomains.filter((d) => (check.byDomain[d.id] ?? []).length === 0);
  const unfinished = openDomains.filter((d) => !finished.includes(d));
  const nowIncomplete = unfinished.filter((d) => d.submitted);
  const ready = check.shared.length === 0 && nowIncomplete.length === 0 ? finished : [];
  const issues = [...check.shared, ...Object.values(check.byDomain).flat()];
  const anySubmitted = openDomains.some((d) => d.submitted);
  const returning = returningNames.length > 0 && check.shared.length === 0 && nowIncomplete.length === 0;
  const fresh = ready.filter((d) => !d.submitted);
  const names = (list: { name: string }[]) => joinNames(list.map((d) => d.name));

  const partial = ready.length > 0 && unfinished.length > 0;
  const label =
    partial && fresh.length > 0 && !returning ? `Submit ${names(fresh)}` : anySubmitted ? "Submit changes" : "Submit application";
  const blocked =
    openDomains.length === 0 && returningNames.length === 0
      ? "Pick a domain that is still open"
      : nowIncomplete.length > 0
        ? `Finish the submitted answers for ${names(nowIncomplete)} first`
        : ready.length === 0 && !returning
          ? "Finish the answers listed here first"
          : null;
  const openSummary =
    openDomains.length === 0
      ? "Every domain you picked has closed. Add an open one to submit."
      : issues.length === 0
        ? "Every required question has an answer."
        : partial && fresh.length > 0
          ? `${countLine(issues)} You can submit ${names(fresh)} now and finish ${names(unfinished)} later, before it closes.`
          : countLine(issues);
  const summary = !returning
    ? openSummary
    : [
        openDomains.length > 0 && openSummary,
        returnsLine(returningNames),
        ready.length === 0 && unfinished.length > 0 && `You can finish ${names(unfinished)} later, before it closes.`,
      ].filter(Boolean).join(" ");
  return { sendIds: ready.map((d) => d.id), leftOut: unfinished.map((d) => d.name), label, summary, blocked };
}
