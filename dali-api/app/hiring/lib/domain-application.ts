import { prisma } from "~/lib/db.server";
import {
  createDomainApplication,
  updateDomainApplication,
  updateDomainApplications,
} from "~/hiring/lib/domain-application-write.server";
import { answersForQuestions } from "~/hiring/lib/form-version-answers";
import type { Question } from "~/types";

export async function reconcileDomainApplications({
  applicationId,
  domainIds,
  challengeFormVersionByDomain,
  by,
}: {
  applicationId: string;
  domainIds: string[];
  challengeFormVersionByDomain?: Map<string, string>;
  by: { cycleId: string; actorId?: string | null; request?: Request };
}): Promise<void> {
  const existing = await prisma.domainApplication.findMany({
    where: { applicationId },
    select: {
      id: true,
      domainId: true,
      selected: true,
      challengeFormVersionId: true,
      answers: true,
      challengeFormVersion: { select: { formId: true } },
    },
  });
  const byDomain = new Map(
    existing.filter((da) => da.domainId).map((da) => [da.domainId!, da]),
  );

  const repinnedVersionIds = existing
    .filter((da) => {
      const desired = da.domainId ? challengeFormVersionByDomain?.get(da.domainId) : undefined;
      return desired && domainIds.includes(da.domainId!) && desired !== da.challengeFormVersionId;
    })
    .map((da) => challengeFormVersionByDomain!.get(da.domainId!)!);
  const repinnedVersions = new Map(
    repinnedVersionIds.length === 0
      ? []
      : (
          await prisma.formVersion.findMany({
            where: { id: { in: repinnedVersionIds } },
            select: { id: true, formId: true, questions: true },
          })
        ).map((v) => [v.id, v]),
  );

  for (const domainId of domainIds) {
    const desiredForm = challengeFormVersionByDomain?.get(domainId);
    const ex = byDomain.get(domainId);
    if (!ex) {
      await createDomainApplication({
        data: {
          applicationId,
          domainId,
          ...(desiredForm ? { challengeFormVersionId: desiredForm } : {}),
          answers: {},
        },
        change: "created",
        ...by,
      });
      continue;
    }
    const updates: { selected?: boolean; challengeFormVersionId?: string; answers?: object } = {};
    if (!ex.selected) updates.selected = true;
    if (desiredForm && ex.challengeFormVersionId !== desiredForm) {
      const next = repinnedVersions.get(desiredForm);
      updates.challengeFormVersionId = desiredForm;
      updates.answers =
        next && next.formId === ex.challengeFormVersion?.formId
          ? answersForQuestions(ex.answers, next.questions as unknown as Question[])
          : {};
    }
    if (Object.keys(updates).length > 0) {
      await updateDomainApplication({
        id: ex.id,
        data: updates,
        change: updates.challengeFormVersionId ? "challenge_changed" : "selected",
        ...by,
      });
    }
  }

  const toDeselect = existing
    .filter((da) => da.domainId && !domainIds.includes(da.domainId) && da.selected)
    .map((da) => da.id);
  if (toDeselect.length > 0) {
    await updateDomainApplications({ ids: toDeselect, data: { selected: false }, change: "deselected", ...by });
  }
}
