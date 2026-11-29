import { prisma } from "~/lib/db.server";
import { getSlotBinding } from "~/projects/lib/form-slots";
import { buildSubmissionView } from "~/projects/lib/submission-view.server";

export type LevelUpRequest = {
  submittedAt: string;
  answers: Array<{ label: string; value: string }>;
};

export async function loadLevelUpRequest(userId: string, termId: string): Promise<LevelUpRequest | null> {
  const cycle = await prisma.staffingCycle.findUnique({ where: { termId }, select: { id: true } });
  if (!cycle) return null;
  const binding = await getSlotBinding(cycle.id, "level-up");
  if (!binding?.formId) return null;
  const view = await buildSubmissionView({ cycleIds: [cycle.id], slot: "level-up", formId: binding.formId, userId });
  const row = view.rows[0];
  if (!row) return null;
  const submission = await prisma.formSubmission.findUnique({
    where: { id: row.submissionId },
    select: { createdAt: true },
  });
  return {
    submittedAt: (submission?.createdAt ?? new Date()).toISOString(),
    answers: row.detailFields
      .filter((f) => f.source === "question")
      .map((f) => ({ label: f.label, value: f.value })),
  };
}
