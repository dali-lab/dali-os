import { prisma } from "~/lib/db.server";
import { canManageStaffing } from "~/lib/roles";
import { applyEligibilityWithNotify } from "~/admin/lib/eligibility.server";
import { isLevel } from "~/lib/level";
import { resolveTargetPromotions } from "./level-up-targets.server";
import type { ResolvedRow } from "./submission-view.server";

export async function enrichLevelUpRows(
  rows: ResolvedRow[],
  { cycleIds, binding }: { cycleIds: string[]; binding: Parameters<typeof resolveTargetPromotions>[2] },
) {
  const [targets, reviewed] = await Promise.all([
    resolveTargetPromotions(
      rows.map((r) => r.userId),
      cycleIds,
      binding,
    ),
    prisma.formSubmission.findMany({
      where: { id: { in: rows.map((r) => r.submissionId) }, reviewedAt: { not: null } },
      select: { id: true },
    }),
  ]);
  const dismissed = new Set(reviewed.map((r) => r.id));
  return rows.map((r) => ({
    ...r,
    targetPromotion: targets.get(r.userId) ?? null,
    dismissed: dismissed.has(r.submissionId),
  }));
}

export async function levelUpMemberIntent(
  intent: string,
  { form, userId }: { form: FormData; userId: string },
): Promise<Response | null> {
  if (intent !== "level-up-member") return null;
  if (!(await canManageStaffing(userId))) return Response.json({ error: "Forbidden" }, { status: 403 });
  const targetUserId = String(form.get("userId") ?? "");
  const domainId = String(form.get("domainId") ?? "");
  const targetLevel = String(form.get("targetLevel") ?? "");
  if (!targetUserId || !domainId || !isLevel(targetLevel))
    return Response.json({ error: "Invalid parameters." }, { status: 400 });
  await applyEligibilityWithNotify({ userId: targetUserId, domainId, level: targetLevel, actorId: userId });
  return Response.json({ ok: true });
}
