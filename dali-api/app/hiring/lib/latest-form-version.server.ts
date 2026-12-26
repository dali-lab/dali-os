import { prisma } from "~/lib/db.server";
import { updateDomainApplication } from "~/hiring/lib/domain-application-write.server";
import { applicationLock } from "~/hiring/lib/application-lock.server";
import { answersForQuestions } from "~/hiring/lib/form-version-answers";
import type { Question } from "~/types";

async function latestVersion(formId: string) {
  return prisma.formVersion.findFirst({
    where: { formId },
    orderBy: { versionNumber: "desc" },
    select: { id: true, questions: true },
  });
}

export async function syncApplicationToLatestForms(args: {
  applicationId: string;
  cycle: { id: string; applicationFormId: string | null; closeDate: Date | string | null };
  actorId: string;
  request?: Request;
}): Promise<void> {
  const { applicationId, cycle } = args;
  const app = await prisma.application.findUnique({
    where: { id: applicationId },
    select: {
      answers: true,
      applicationFormVersionId: true,
      domainApplications: {
        select: {
          id: true,
          domainId: true,
          selected: true,
          submittedAt: true,
          closureReason: true,
          continuedFromId: true,
          answers: true,
          challengeFormVersionId: true,
          challengeFormVersion: { select: { formId: true } },
        },
      },
    },
  });
  if (!app) return;
  const { frozenDaIds, generalFrozen } = await applicationLock(
    cycle.id,
    cycle,
    app.domainApplications.filter((da) => da.selected),
  );

  if (cycle.applicationFormId && !generalFrozen) {
    const latest = await latestVersion(cycle.applicationFormId);
    if (latest && latest.id !== app.applicationFormVersionId) {
      await prisma.application.update({
        where: { id: applicationId },
        data: {
          applicationFormVersionId: latest.id,
          answers: answersForQuestions(app.answers, latest.questions as unknown as Question[]) as object,
        },
      });
    }
  }

  for (const da of app.domainApplications) {
    if (da.continuedFromId || frozenDaIds.has(da.id)) continue;
    const formId = da.challengeFormVersion?.formId;
    if (!formId) continue;
    const latest = await latestVersion(formId);
    if (!latest || latest.id === da.challengeFormVersionId) continue;
    await updateDomainApplication({
      id: da.id,
      data: {
        challengeFormVersionId: latest.id,
        answers: answersForQuestions(da.answers, latest.questions as unknown as Question[]) as object,
      },
      change: "challenge_changed",
      cycleId: cycle.id,
      actorId: args.actorId,
      request: args.request,
    });
  }
}
