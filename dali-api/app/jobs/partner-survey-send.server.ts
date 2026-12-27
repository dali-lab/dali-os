import { prisma } from "~/lib/db.server";
import { getSurveyFormBinding, sendPartnerSurvey } from "~/partners/lib/partner-survey.server";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";

const CAP = 200;
const LOOKBACK_DAYS = 30;

async function assertSurveyFormReady(): Promise<void> {
  const binding = await getSurveyFormBinding();
  if (!binding) throw new Error("No survey form is set. Pick one in Partners settings.");
  if (!binding.published || !binding.publicToken) {
    throw new Error(`The survey form "${binding.formName}" is not published.`);
  }
  if (!binding.hasVersion) throw new Error(`The survey form "${binding.formName}" has no questions yet.`);
}

export async function runPartnerSurveySend({ now }: JobContext): Promise<JobResult> {
  const since = new Date(now.getTime() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

  const candidates = await prisma.projectPartner.findMany({
    where: {
      endedAt: { not: null, gte: since, lte: now },
      surveySentAt: null,
    },
    select: { id: true },
    take: CAP,
  });
  if (candidates.length === 0) return { items: 0 };
  await assertSurveyFormReady();

  const failures = jobFailures("partner-survey-send");
  let sent = 0;
  for (const link of candidates) {
    try {
      const result = await sendPartnerSurvey({ projectPartnerId: link.id });
      if (result.ok) sent += 1;
      else failures.record(`partnership ${link.id}`, result.error);
    } catch (err) {
      failures.record(`partnership ${link.id}`, err);
    }
  }

  return { items: sent, ...failures.result() };
}
