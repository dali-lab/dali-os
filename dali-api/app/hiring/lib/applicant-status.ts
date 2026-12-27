import type { DomainApplicationStatus, Question } from "~/types";
import type { StatusMeaning } from "~/lib/status-meaning";
import { formatDateShort, formatDeadline } from "~/lib/display";
import { HIRING_STATUS } from "~/hiring/lib/portal-cycle-card";
import { visibleQuestions } from "~/forms/lib/form-logic";
import { findMissingRequired } from "~/forms/lib/form-answers";

const APPLICANT_ONLY: Partial<Record<string, { label: string; dot: StatusMeaning }>> = {
  InterviewScheduled: { label: "Interview", dot: "queued" },
  PostInterviewPending: { label: "In review", dot: "waiting" },
};

/** A domain's status in the applicant's words. While its window is open a sent application is only submitted. */
export function applicantStatus(status: string, open: boolean): { label: string; dot: StatusMeaning } {
  if (status === "Pending" && open) return { label: "Submitted", dot: "active" };
  return APPLICANT_ONLY[status] ?? HIRING_STATUS[status] ?? { label: status, dot: "unset" };
}

const LONGEST_NAMED_QUESTION = 28;

/** What still keeps a domain from being sent, in a few words. Null when nothing does. */
export function missingAnswersNote(questions: Question[], answers: Record<string, string>): string | null {
  const missing = findMissingRequired(visibleQuestions(questions, answers), (q) => answers[q.key]);
  if (missing.length === 0) return null;
  const label = missing[0].data.label?.trim() ?? "";
  if (missing.length === 1 && label && label.length <= LONGEST_NAMED_QUESTION && !/[?.!:]$/.test(label)) {
    return `${label} is missing`;
  }
  return `${missing.length} answer${missing.length === 1 ? "" : "s"} missing`;
}

/** A cycle can close before its date, so a close date is only worth naming once it has passed. */
export function isPast(iso: string, now: Date = new Date()): boolean {
  return new Date(iso) <= now;
}

export type ApplicationStep = {
  label: string;
  state: "done" | "current" | "upcoming";
  note?: string;
};

export type ApplicationStepsInput = {
  status: DomainApplicationStatus;
  /** This domain still takes changes. */
  open: boolean;
  closeDate?: string | null;
  submittedAt?: string | null;
  missing?: string | null;
  hasInterviews: boolean;
  invitedAt?: string | null;
  interviewAt?: string | null;
  decidedAt?: string | null;
  /** The applicant gets an email at each decision. */
  emailsUpdates: boolean;
};

/** Submitted, In review, Interview, Decision. Null for an application that left the line. */
export function applicationSteps(input: ApplicationStepsInput): ApplicationStep[] | null {
  const { status, open, closeDate, submittedAt, missing, invitedAt, interviewAt, decidedAt, emailsUpdates } = input;
  if (status === "Withdrawn" || status === "AcceptedElsewhere") return null;

  const day = (iso?: string | null) => (iso ? formatDateShort(iso) : undefined);
  const decided = status === "Accepted" || status === "Rejected" || status === "Waitlisted";
  const interviewed = !!invitedAt || !!interviewAt;
  const showInterview = decided ? interviewed : input.hasInterviews || interviewed;
  const moves = emailsUpdates ? "We email you when it moves" : undefined;

  if (status === "ApplicationOpen") {
    return [
      open
        ? { label: "Submit", state: "current", note: missing ?? "Ready to submit" }
        : submittedAt
          ? { label: "Submit", state: "current", note: "Submit again to send it back" }
          : { label: "Submit", state: "upcoming", note: closeDate && isPast(closeDate) ? `Closed ${day(closeDate)}` : "Closed" },
      { label: "In review", state: "upcoming" },
      ...(showInterview ? [{ label: "Interview", state: "upcoming" as const }] : []),
      { label: "Decision", state: "upcoming" },
    ];
  }

  const steps: ApplicationStep[] = [{ label: "Submitted", state: "done", note: day(submittedAt) }];
  if (status === "Pending") {
    steps.push(
      open
        ? { label: "In review", state: "upcoming", note: closeDate ? `Starts after ${day(closeDate)}` : undefined }
        : { label: "In review", state: "current", note: moves },
    );
  } else {
    steps.push({ label: "In review", state: "done", note: showInterview ? day(invitedAt) : undefined });
  }

  if (showInterview) {
    if (status === "InvitedToInterview") {
      steps.push({ label: "Interview", state: "current", note: "Pick a time" });
    } else if (status === "InterviewScheduled") {
      steps.push({ label: "Interview", state: "current", note: interviewAt ? formatDeadline(interviewAt) : undefined });
    } else if (status === "Pending") {
      steps.push({ label: "Interview", state: "upcoming" });
    } else {
      steps.push({ label: "Interview", state: "done", note: day(interviewAt) });
    }
  }

  if (status === "Accepted" || status === "Rejected") {
    steps.push({ label: "Decision", state: "done", note: day(decidedAt) });
  } else if (status === "Waitlisted") {
    steps.push({ label: "Decision", state: "current", note: moves });
  } else if (status === "PostInterviewPending") {
    steps.push({ label: "Decision", state: "current", note: moves });
  } else {
    steps.push({ label: "Decision", state: "upcoming" });
  }
  return steps;
}
