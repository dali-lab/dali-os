type GradedTimes = { submittedAt: string | Date | null; gradedAt: string | Date | null };

export const RESUBMITTED_AFTER_GRADING = "Resubmitted after grading, your grade may change.";

export function needsRegrade(sub: GradedTimes | null | undefined): boolean {
  if (!sub?.submittedAt || !sub.gradedAt) return false;
  return new Date(sub.submittedAt) > new Date(sub.gradedAt);
}
