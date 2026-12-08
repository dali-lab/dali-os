import type { DecisionType } from "~/generated/prisma/enums";
import type { Question } from "~/types";
import { countRequired, dropHiddenAnswers, visibleQuestions } from "~/forms/lib/form-logic";
import { isAnswered, normalizeAnswerFormats, parseFileAnswer, validateAnswerFormats } from "~/forms/lib/form-answers";
import { isFormUploadKeyFor } from "~/lib/file-validation";
import { validateWordLimits } from "~/lib/word-count";

export const POST_CYCLE_ACCEPT_STATUSES = ["UnderReview", "Completed"] as const;

export function canAcceptAfterCycle(cycle: { applicants: string; status: string }): boolean {
  return (
    cycle.applicants === "Students" &&
    (POST_CYCLE_ACCEPT_STATUSES as readonly string[]).includes(cycle.status)
  );
}

export type ExistingDomainApplication = {
  domainId: string;
  domainName: string;
  released: DecisionType | null;
  pendingFinal: boolean;
  open: boolean;
};

export type ApplicantFacts = {
  firstName: string;
  isMember: boolean;
  application: { submitted: boolean; domains: ExistingDomainApplication[] } | null;
};

export type ApplicantCheck = { blocked: string | null; notes: string[] };

export function checkApplicant(facts: ApplicantFacts, domainId: string | null): ApplicantCheck {
  const name = facts.firstName || "This person";
  if (facts.isMember) return { blocked: `${name} is already a DALI member.`, notes: [] };

  const das = facts.application?.domains ?? [];
  const accepted = das.find((d) => d.released === "Accepted");
  if (accepted) {
    return { blocked: `${name} was already accepted into ${accepted.domainName} this cycle.`, notes: [] };
  }

  const target = domainId ? das.find((d) => d.domainId === domainId) : undefined;
  if (target?.released === "Waitlisted") {
    return {
      blocked: `${name} is on the ${target.domainName} waitlist. Accept them from Waitlists instead.`,
      notes: [],
    };
  }
  if (target?.released) {
    return {
      blocked: `${name} already has a released ${target.released} decision in ${target.domainName} this cycle.`,
      notes: [],
    };
  }
  if (target?.pendingFinal) {
    return {
      blocked: `${name} already has a decision in ${target.domainName} waiting in Decisions to release.`,
      notes: [],
    };
  }

  const notes: string[] = [];
  if (facts.application && !facts.application.submitted) {
    notes.push(`${name} started an application this cycle but didn't submit. Their saved answers are filled in.`);
  } else if (facts.application) {
    notes.push(`${name} already applied this cycle. Their answers are filled in.`);
  }
  for (const d of das) {
    if (d.domainId === domainId) continue;
    if (d.released) notes.push(`${name} was ${d.released.toLowerCase()} from ${d.domainName} this cycle. That decision stays as it is.`);
    else if (d.open) notes.push(`Accepting closes their ${d.domainName} application, like any acceptance.`);
  }
  return { blocked: null, notes };
}

export function missingRequiredCount(questions: Question[], answers: Record<string, string>): number {
  const { required, answered } = countRequired(visibleQuestions(questions, answers), answers);
  return required - answered;
}

/** Drops hidden answers, then checks word limits, required questions, formats and uploaded files, the same as a portal submit. */
export function checkAnswers(
  questions: Question[],
  answers: Record<string, string>,
  stored: Record<string, unknown> = {},
): { ok: true } | { ok: false; error: string } {
  const visible = dropHiddenAnswers(questions, answers);
  for (const q of visible) {
    if (q.type !== "file") continue;
    const kept = new Set(parseFileAnswer(stored[q.key]));
    if (parseFileAnswer(answers[q.key]).some((k) => !kept.has(k) && !isFormUploadKeyFor(k, q.key))) {
      return { ok: false, error: `"${q.data.label}": a file didn't upload. Add it again.` };
    }
  }
  const overLimit = Object.keys(validateWordLimits(visible, answers));
  if (overLimit.length > 0) {
    const q = visible.find((v) => v.key === overLimit[0]);
    return { ok: false, error: `"${q?.data.label || overLimit[0]}" is over its word limit.` };
  }
  const missing = visible.filter((q) => q.required && !isAnswered(answers[q.key], q));
  if (missing.length > 0) {
    return { ok: false, error: `Answer every required question (${missing.length} unanswered).` };
  }
  const formatErrors = validateAnswerFormats(visible, answers);
  if (formatErrors.length > 0) return { ok: false, error: formatErrors[0].message };
  normalizeAnswerFormats(visible, answers);
  return { ok: true };
}

export function isDartmouthEmail(email: string): boolean {
  return /^[^\s@]+@dartmouth\.edu$/i.test(email.trim());
}
