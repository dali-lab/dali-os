import type { Question } from "~/types";
import { buildAnswerLabelMaps } from "~/forms/lib/answer-rows.server";

type AnswerSet = { questions: unknown; answers: unknown };

export type ApplicationLabelSource = {
  answers?: unknown;
  generalChallengeVersion?: { questions: unknown } | null;
  domainApplications?: Array<{
    answers?: unknown;
    challengeVersion?: { questions: unknown } | null;
    continuedInterest?: { questions: unknown; answers: unknown } | null;
  }>;
};

export async function applicationReferenceLabels(
  application: ApplicationLabelSource,
): Promise<Record<string, string>> {
  const sets: AnswerSet[] = [
    { questions: application.generalChallengeVersion?.questions, answers: application.answers },
  ];
  for (const da of application.domainApplications ?? []) {
    sets.push({ questions: da.challengeVersion?.questions, answers: da.answers });
    if (da.continuedInterest) sets.push(da.continuedInterest);
  }
  const labels: Record<string, string> = {};
  for (const set of sets) {
    const questions = Array.isArray(set.questions) ? (set.questions as Question[]) : [];
    if (!questions.some((q) => q.type === "reference")) continue;
    const maps = await buildAnswerLabelMaps(questions, [(set.answers ?? {}) as Record<string, unknown>]);
    for (const map of maps.values()) for (const [id, label] of map) labels[id] = label;
  }
  return labels;
}
