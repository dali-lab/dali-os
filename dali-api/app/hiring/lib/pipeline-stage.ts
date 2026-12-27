import type { ApplicationCycleStatus } from "~/generated/prisma/enums";
import type { DomainApplicationStatus } from "~/types";
import type { StatusMeaning } from "~/lib/status-meaning";
import { inferDomainApplicationStatus } from "./domain-application-status";
import { HIRING_STATUS } from "./portal-cycle-card";

// Where a domain application sits in the hiring pipeline, as the Applications
// page's status pie buckets it. Adds an "InProgress" bucket on top of
// `DomainApplicationStatus` for applications the owner never submitted.
export type PipelineStage = DomainApplicationStatus | "InProgress";

export const PIPELINE_STAGE_LABELS: Record<PipelineStage, string> = {
  ApplicationOpen: "Not submitted",
  InProgress: "Not submitted",
  Pending: "In review",
  InvitedToInterview: "Invited to interview",
  InterviewScheduled: "Interview scheduled",
  PostInterviewPending: "Deciding",
  Withdrawn: "Withdrawn",
  Accepted: "Accepted",
  AcceptedElsewhere: "Accepted elsewhere",
  Rejected: "Rejected",
  Waitlisted: "Waitlisted",
};

export function pipelineStageMeaning(stage: string): StatusMeaning {
  return HIRING_STATUS[stage]?.dot ?? "unset";
}

// Display order for the pie/legend.
export const PIPELINE_STAGE_ORDER: PipelineStage[] = [
  "InProgress",
  "Pending",
  "InvitedToInterview",
  "InterviewScheduled",
  "PostInterviewPending",
  "Accepted",
  "AcceptedElsewhere",
  "Waitlisted",
  "Rejected",
  "Withdrawn",
];

export function pipelineStage(
  da: Parameters<typeof inferDomainApplicationStatus>[0],
  cycleStatus: ApplicationCycleStatus,
): PipelineStage {
  const base = inferDomainApplicationStatus(da, cycleStatus);
  const hasSubmitted = da.application.statusUpdates.some((u) => u.newStatus === "Submitted");
  if (base === "ApplicationOpen") return "InProgress";
  return !hasSubmitted && base !== "AcceptedElsewhere" ? "InProgress" : base;
}
