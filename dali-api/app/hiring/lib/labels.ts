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
  UnderReview: "Under review",
  Completed: "Completed",
};

// Decision pill tones.
export const DECISION_TONES: Record<string, StatusMeaning> = {
  InvitedToInterview: "queued",
  Accepted: "done",
  Waitlisted: "waiting",
  Rejected: "stopped",
};

// Short decision labels used on action buttons / compact pills.
// Source: domain-lead.tsx:2049.
export const DECISION_LABELS: Record<string, string> = {
  InvitedToInterview: "Interview",
  Accepted: "Accept",
  Waitlisted: "Waitlist",
  Rejected: "Reject",
};

// Interview status tones. Keys match the InterviewStatus enum used in
// applications.$domainApplicationId.tsx:13 and interviewer.interview.$interviewId.tsx:38.
export const INTERVIEW_STATUS_TONES: Record<string, StatusMeaning> = {
  Scheduled: "queued",
  Completed: "done",
  CancelledByApplicant: "stopped",
  CancelledByAdmin: "stopped",
};

// Display overrides for interview status. Scheduled/Completed render as-is.
// Source: applications.$domainApplicationId.tsx:20.
export const INTERVIEW_STATUS_LABELS: Record<string, string> = {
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

// Reviewer overall-recommendation pills, by how strong the call is.
export const RECOMMENDATION_TONES: Record<string, StatusMeaning> = {
  "Strong Hire": "done",
  Hire: "done",
  "Lean Hire": "waiting",
  "Lean No Hire": "waiting",
  "No Hire": "stopped",
};

// A review's own progress, keyed the same way my-work keys it.
export const REVIEW_STATUS_TONES: Record<string, StatusMeaning> = {
  submitted: "done",
  inProgress: "active",
  notStarted: "queued",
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
