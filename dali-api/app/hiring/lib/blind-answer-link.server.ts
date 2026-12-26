import { prisma } from "~/lib/db.server";
import { parseFileAnswer } from "~/forms/lib/form-answers";
import { isIdentifyingQuestion, linkAnswer, neutralFileName, proseLinks } from "./blind-answers";
import { applicationState } from "./application-pipeline-filter";
import { seesAllCycleDomains } from "./cycle-access.server";
import type { Question } from "~/types";

export type BlindAnswerTarget = { kind: "file"; key: string; name: string } | { kind: "link"; url: string };

/** What a blind review link opens. The route has already checked access to the current application's cycle. */
export async function openBlindAnswer(args: {
  viewerId: string;
  current: { id: string; userId: string; applicationCycleId: string };
  priorId: string | null;
  source: string;
  questionKey: string;
  index: number;
  request?: Request;
}): Promise<BlindAnswerTarget | null> {
  const { viewerId, current, priorId, questionKey, index, request } = args;
  if (priorId === current.id) return null;
  const application = await prisma.application.findUnique({
    where: { id: priorId ?? current.id },
    select: {
      id: true,
      userId: true,
      answers: true,
      applicationFormVersion: { select: { questions: true } },
      statusUpdates: { select: { newStatus: true, createdAt: true } },
    },
  });
  if (!application || application.userId !== current.userId) return null;
  if (priorId && applicationState(application.statusUpdates) === "Draft") return null;

  const [kind, domainApplicationId] = args.source.split("~");
  let questions = application.applicationFormVersion?.questions;
  let answers = application.answers;
  if (kind !== "general") {
    const da = await prisma.domainApplication.findFirst({
      where: { id: domainApplicationId ?? "", applicationId: application.id, selected: true },
      select: {
        domainId: true,
        answers: true,
        challengeFormVersion: { select: { questions: true } },
        continuedInterestFormVersionId: true,
        continuedInterestAnswers: true,
      },
    });
    if (!da) return null;
    if (!priorId && !(await readsDomain(viewerId, current.applicationCycleId, da.domainId, request))) return null;
    if (kind === "continued") {
      const version = da.continuedInterestFormVersionId
        ? await prisma.formVersion.findUnique({
            where: { id: da.continuedInterestFormVersionId },
            select: { questions: true },
          })
        : null;
      questions = version?.questions;
      answers = da.continuedInterestAnswers;
    } else if (kind === "domain") {
      questions = da.challengeFormVersion?.questions;
      answers = da.answers;
    } else {
      return null;
    }
  }

  const question = ((questions ?? []) as unknown as Question[]).find((q) => q.key === questionKey);
  if (!question || isIdentifyingQuestion(question)) return null;
  const raw = (answers as Record<string, unknown> | null)?.[questionKey];
  if (question.type === "file") {
    const key = parseFileAnswer(raw)[index];
    return key ? { kind: "file", key, name: neutralFileName(key, index) } : null;
  }
  const url = linkAnswer(question.type, raw) ?? proseLinks(question.type, raw)[index];
  return url && URL.canParse(url) ? { kind: "link", url: new URL(url).href } : null;
}

async function readsDomain(viewerId: string, cycleId: string, domainId: string, request?: Request): Promise<boolean> {
  if (await seesAllCycleDomains(viewerId, cycleId, request)) return true;
  const row = await prisma.cycleReviewer.findFirst({
    where: { userId: viewerId, applicationCycleId: cycleId, domainId },
    select: { id: true },
  });
  return row !== null;
}
