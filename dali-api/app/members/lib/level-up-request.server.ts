import { prisma } from "~/lib/db.server";
import type { Level } from "~/lib/level";
import { getSlotBinding } from "~/projects/lib/form-slots";
import { resolveTargetPromotions } from "~/projects/lib/level-up-targets.server";
import { buildSubmissionView } from "~/projects/lib/submission-view.server";

export type LevelUpRequest = {
  submittedAt: string;
  answers: Array<{ label: string; value: string }>;
  /** Null when the form's answers don't resolve to a domain and level. */
  target: { domainId: string; level: Level } | null;
};

/** The member's latest level-up request that Core hasn't decided, from this term's round or a later one. */
export async function loadLevelUpRequest(userId: string, termId: string): Promise<LevelUpRequest | null> {
  const term = await prisma.term.findUnique({ where: { id: termId }, select: { sortKey: true } });
  if (!term) return null;
  const submission = await prisma.formSubmission.findFirst({
    where: { userId, slot: "level-up", staffingCycle: { term: { sortKey: { gte: term.sortKey } } } },
    orderBy: { createdAt: "desc" },
    select: { staffingCycleId: true, createdAt: true, reviewedAt: true },
  });
  if (!submission?.staffingCycleId || submission.reviewedAt) return null;

  const cycleIds = [submission.staffingCycleId];
  const binding = await getSlotBinding(submission.staffingCycleId, "level-up");
  const [view, targets] = await Promise.all([
    buildSubmissionView({ cycleIds, slot: "level-up", formId: binding?.formId ?? null, userId }),
    resolveTargetPromotions([userId], cycleIds, binding),
  ]);
  const target = targets.get(userId);
  if (target?.alreadyPromoted) return null;
  return {
    submittedAt: submission.createdAt.toISOString(),
    answers: (view.rows[0]?.detailFields ?? [])
      .filter((f) => f.source === "question")
      .map((f) => ({ label: f.label, value: f.value })),
    target: target ? { domainId: target.domainId, level: target.targetLevel } : null,
  };
}
