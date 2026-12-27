import type { DomainApplicationWhereInput } from "~/generated/prisma/models/DomainApplication";

export const submittedDomainApplicationFilter = {
  submittedAt: { not: null },
} satisfies DomainApplicationWhereInput;

/** Sent, and nothing has closed it: still waiting on the team. */
export const inReviewDomainApplicationFilter = {
  ...submittedDomainApplicationFilter,
  closureReason: null,
} satisfies DomainApplicationWhereInput;

export type StatusUpdateLike = { newStatus: string; createdAt?: Date | string };

function latestAt(updates: StatusUpdateLike[], status: string): number | null {
  const times = updates
    .filter((u) => u.newStatus === status)
    .map((u) => (u.createdAt ? new Date(u.createdAt).getTime() : 0));
  return times.length > 0 ? Math.max(...times) : null;
}

export function applicationState(updates: StatusUpdateLike[]): "Draft" | "Submitted" | "Withdrawn" {
  const withdrawnAt = latestAt(updates, "Withdrawn");
  const submittedAt = latestAt(updates, "Submitted");
  if (withdrawnAt === null) return submittedAt === null ? "Draft" : "Submitted";
  const reopenedAt = latestAt(updates, "Draft");
  if (reopenedAt === null || reopenedAt <= withdrawnAt) return "Withdrawn";
  return submittedAt === null || submittedAt < reopenedAt ? "Draft" : "Submitted";
}

type DomainStatusInput = {
  submittedAt: Date | string | null;
  closureReason: string | null;
  statusUpdates: StatusUpdateLike[];
};

/** One domain's own Draft, Submitted or Withdrawn: a domain can be sent or withdrawn apart from the rest of its application. */
export function domainApplicationState({ submittedAt, closureReason, statusUpdates }: DomainStatusInput) {
  const state = applicationState(statusUpdates);
  if (state === "Withdrawn" || closureReason === "WithdrawnByApplicant") return "Withdrawn";
  return state === "Draft" || !submittedAt ? "Draft" : "Submitted";
}

export function isWithdrawn(updates: StatusUpdateLike[]): boolean {
  return applicationState(updates) === "Withdrawn";
}

export function isInReviewPipeline(updates: StatusUpdateLike[]): boolean {
  return applicationState(updates) === "Submitted";
}

export function isReopenedDraft(updates: StatusUpdateLike[]): boolean {
  return updates.some((u) => u.newStatus === "Withdrawn") && applicationState(updates) === "Draft";
}
