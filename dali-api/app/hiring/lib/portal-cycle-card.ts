import type { StatusMeaning } from "~/lib/status-meaning";

// Per-domain hiring status as the applicant reads it on /portal and
// /portal/applications: a short label and a dot tone.
export const HIRING_STATUS: Record<string, { label: string; dot: StatusMeaning }> = {
  ApplicationOpen: { label: "Not submitted", dot: "unset" },
  Pending: { label: "In review", dot: "waiting" },
  InvitedToInterview: { label: "Interview", dot: "queued" },
  InterviewScheduled: { label: "Interview scheduled", dot: "queued" },
  PostInterviewPending: { label: "Deciding", dot: "waiting" },
  Accepted: { label: "Accepted", dot: "done" },
  AcceptedElsewhere: { label: "Placed elsewhere", dot: "unset" },
  Waitlisted: { label: "Waitlisted", dot: "waiting" },
  Rejected: { label: "Not accepted", dot: "stopped" },
  Withdrawn: { label: "Withdrawn", dot: "unset" },
};
