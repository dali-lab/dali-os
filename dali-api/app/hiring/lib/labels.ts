import type { Tone } from "~/components/ui/tone";
import type { StatusMeaning } from "~/lib/status-meaning";

// Cycle / Application cycle status pills.
// Matches lead.tsx, CycleSelector.tsx, lead.cycle.$id.tsx.
export const STATUS_TONES: Record<string, StatusMeaning> = {
  Draft: "unset",
  Open: "done",
  UnderReview: "waiting",
  Completed: "done",
};

// Display labels for the cycle status enum.
export const STATUS_LABELS: Record<string, string> = {
  Draft: "Draft",
  Open: "Open",
  UnderReview: "In review",
  Completed: "Done",
};

// Decision pill tones.
export const DECISION_TONES: Record<string, StatusMeaning> = {
  InvitedToInterview: "queued",
  Accepted: "done",
  Waitlisted: "waiting",
  Rejected: "stopped",
};

/** A decision as a status. */
export const DECISION_STATUS_LABELS: Record<string, string> = {
  InvitedToInterview: "Invited to interview",
  Accepted: "Accepted",
  Waitlisted: "Waitlisted",
  Rejected: "Rejected",
};

/** A decision as an action, on buttons. */
export const DECISION_LABELS: Record<string, string> = {
  InvitedToInterview: "Interview",
  Accepted: "Accept",
  Waitlisted: "Waitlist",
  Rejected: "Reject",
};

export const INTERVIEW_STATUS_TONES: Record<string, StatusMeaning> = {
  Scheduled: "queued",
  Completed: "done",
  CancelledByApplicant: "stopped",
  CancelledByAdmin: "stopped",
};

export const INTERVIEW_STATUS_LABELS: Record<string, string> = {
  Scheduled: "Scheduled",
  Completed: "Done",
  CancelledByApplicant: "Cancelled (applicant)",
  CancelledByAdmin: "Cancelled (admin)",
};

// Decision lifecycle stages (Draft -> Final -> Released). Final renders as
// "Finalized" for users.
export const STAGE_LABELS: Record<string, string> = {
  Draft: "Draft",
  Final: "Finalized",
  Released: "Released",
};

/** The stored values. Show them with `recommendationLabel`. */
export const RECOMMENDATIONS = ["Strong Hire", "Hire", "Lean Hire", "Lean No Hire", "No Hire"] as const;

export const RECOMMENDATION_TONES: Record<string, Tone> = {
  "Strong Hire": "good",
  Hire: "good",
  "Lean Hire": "warning",
  "Lean No Hire": "warning",
  "No Hire": "danger",
};

/** A reviewer's opinion. Show it with `RecommendationPill`. */
export function recommendationLabel(recommendation: string): string {
  return recommendation.charAt(0) + recommendation.slice(1).toLowerCase();
}

// A review's own progress, keyed the same way my-work keys it.
export const REVIEW_STATUS_TONES: Record<string, StatusMeaning> = {
  submitted: "done",
  inProgress: "active",
  notStarted: "unset",
};

// The columns of a delibs board, on the lead's board and the reviewers' copy.
export const DELIBS_COLUMN_MEANING: Record<string, StatusMeaning> = {
  "No Decision": "unset",
  Interview: "queued",
  Advance: "queued",
  Accept: "done",
  Waitlist: "waiting",
  Reject: "stopped",
};
