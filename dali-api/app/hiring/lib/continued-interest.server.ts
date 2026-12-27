// Reuse copies the waitlisted challenge answers onto a frozen DomainApplication
// (`continuedFromId` marks them frozen) and only fills empty general answers.

import { prisma, Prisma } from "~/lib/db.server";
import { withEvents } from "~/lib/events/emit.server";
import { createDomainApplication, updateDomainApplication } from "~/hiring/lib/domain-application-write.server";
import type { Question } from "~/types";
import type { BlindView } from "~/hiring/lib/blind-review.server";
import { presignAnswers } from "~/hiring/lib/presign";
import { answersForQuestions } from "~/hiring/lib/form-version-answers";

export type WaitlistedApplicationOption = {
  domainApplicationId: string;
  domainId: string;
  domainName: string;
  cycleName: string;
  waitlistedAt: string;
};

const RELEASED_WAITLISTED = { stage: "Released", type: "Waitlisted" } as const;

/**
 * The applicant's domain applications that were ever waitlisted in another
 * Students cycle, for domains this cycle is hiring. "Ever" is deliberate:
 * being removed from the waitlist is exactly when Core invites someone to
 * reapply this way.
 */
export async function listWaitlistedApplications(
  userId: string,
  cycleId: string,
): Promise<WaitlistedApplicationOption[]> {
  const rows = await prisma.domainApplication.findMany({
    where: {
      application: {
        userId,
        applicationCycleId: { not: cycleId },
        applicationCycle: { applicants: "Students" },
      },
      domain: { applicationCycles: { some: { applicationCycleId: cycleId } } },
      decisions: { some: RELEASED_WAITLISTED },
    },
    select: {
      id: true,
      domainId: true,
      domain: { select: { name: true } },
      application: { select: { applicationCycle: { select: { name: true } } } },
      decisions: {
        where: RELEASED_WAITLISTED,
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true },
      },
    },
  });
  return rows
    .map((da) => ({
      domainApplicationId: da.id,
      domainId: da.domainId,
      domainName: da.domain.name,
      cycleName: da.application.applicationCycle.name,
      waitlistedAt: da.decisions[0]!.createdAt.toISOString(),
    }))
    .sort((a, b) => b.waitlistedAt.localeCompare(a.waitlistedAt));
}

async function latestFormVersionId(formId: string): Promise<string | null> {
  const version = await prisma.formVersion.findFirst({
    where: { formId },
    orderBy: { versionNumber: "desc" },
    select: { id: true },
  });
  return version?.id ?? null;
}

function isEmptyAnswer(value: unknown): boolean {
  return value == null || (typeof value === "string" && value.trim() === "");
}

export function fillEmptyAnswers(current: unknown, reused: Record<string, unknown>): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...((current && typeof current === "object" ? current : {}) as Record<string, unknown>) };
  for (const [key, value] of Object.entries(reused)) {
    if (isEmptyAnswer(merged[key]) && !isEmptyAnswer(value)) merged[key] = value;
  }
  return merged;
}

export async function reuseWaitlistedApplication(args: {
  userId: string;
  cycle: { id: string; continuedInterestFormId: string | null; applicationFormId: string | null };
  waitlistedDomainApplicationId: string;
  closedDomainIds: Set<string>;
  /** Recorded only when this call creates the draft. */
  startTermId: string | null;
  request?: Request;
}): Promise<"not-offered" | "not-found" | { closedDomain: string } | null> {
  const { userId, cycle, waitlistedDomainApplicationId, startTermId } = args;
  const by = { cycleId: cycle.id, actorId: userId, request: args.request };
  if (!cycle.continuedInterestFormId) return "not-offered";
  const continuedInterestFormVersionId = await latestFormVersionId(cycle.continuedInterestFormId);
  if (!continuedInterestFormVersionId) return "not-offered";

  const offered = await listWaitlistedApplications(userId, cycle.id);
  const option = offered.find((o) => o.domainApplicationId === waitlistedDomainApplicationId);
  if (!option) return "not-found";
  const leftDomain = await prisma.domainApplication.findFirst({
    where: {
      domainId: option.domainId,
      closureReason: { not: null },
      application: { userId, applicationCycleId: cycle.id },
    },
    select: { id: true },
  });
  if (leftDomain || args.closedDomainIds.has(option.domainId)) return { closedDomain: option.domainName };
  const source = await prisma.domainApplication.findUniqueOrThrow({
    where: { id: waitlistedDomainApplicationId },
    select: {
      domainId: true,
      answers: true,
      challengeFormVersionId: true,
      application: { select: { answers: true } },
    },
  });
  const generalVersion = cycle.applicationFormId
    ? await prisma.formVersion.findFirst({
        where: { formId: cycle.applicationFormId },
        orderBy: { versionNumber: "desc" },
        select: { id: true, questions: true },
      })
    : null;
  const reusedGeneral = answersForQuestions(
    source.application.answers,
    (generalVersion?.questions ?? []) as unknown as Question[],
  );

  await withEvents(async (tx) => {
    const current = await tx.application.findUnique({
      where: { userId_applicationCycleId: { userId, applicationCycleId: cycle.id } },
      select: { answers: true },
    });
    const application = await tx.application.upsert({
      where: { userId_applicationCycleId: { userId, applicationCycleId: cycle.id } },
      update: { answers: fillEmptyAnswers(current?.answers, reusedGeneral) as Prisma.InputJsonValue },
      create: {
        userId,
        applicationCycleId: cycle.id,
        startTermId,
        answers: reusedGeneral as Prisma.InputJsonValue,
        applicationFormVersionId: generalVersion?.id ?? null,
        statusUpdates: { create: { newStatus: "Draft", userId } },
      },
      select: { id: true },
    });
    const existing = await tx.domainApplication.findFirst({
      where: { applicationId: application.id, domainId: source.domainId },
      select: { id: true, continuedInterestFormVersionId: true },
    });
    const reuse = {
      selected: true,
      answers: source.answers as Prisma.InputJsonValue,
      challengeFormVersionId: source.challengeFormVersionId,
      continuedFromId: waitlistedDomainApplicationId,
      continuedInterestFormVersionId,
    };
    if (!existing) {
      await createDomainApplication(
        {
          data: { ...reuse, applicationId: application.id, domainId: source.domainId },
          change: "continued_interest_reused",
          ...by,
        },
        tx,
      );
    } else {
      await updateDomainApplication(
        {
          id: existing.id,
          data: {
            ...reuse,
            // Answers to another version of the form don't carry over.
            ...(existing.continuedInterestFormVersionId !== continuedInterestFormVersionId && {
              continuedInterestAnswers: Prisma.DbNull,
            }),
          },
          change: "continued_interest_reused",
          ...by,
        },
        tx,
      );
    }
  });
  return null;
}

export async function stopUsingWaitlistedApplication(args: {
  applicationId: string;
  domainId: string;
  cycle: { id: string; hasChallenges: boolean; applicationFormId: string | null };
  actorId?: string;
  request?: Request;
}): Promise<void> {
  const { applicationId, domainId, cycle } = args;
  const da = await prisma.domainApplication.findFirst({
    where: { applicationId, domainId, continuedFromId: { not: null } },
    select: { id: true },
  });
  if (!da) return;

  const challenge = cycle.hasChallenges
    ? await prisma.cycleDomainForm.findFirst({
        where: { applicationCycleId: cycle.id, domainId },
        orderBy: { createdAt: "asc" },
        select: { formId: true },
      })
    : null;
  const challengeFormVersionId = challenge ? await latestFormVersionId(challenge.formId) : null;

  await withEvents(async (tx) => {
    await updateDomainApplication(
      {
        id: da.id,
        data: {
          answers: {},
          challengeFormVersionId,
          continuedFromId: null,
          continuedInterestFormVersionId: null,
          continuedInterestAnswers: Prisma.DbNull,
        },
        change: "continued_interest_cleared",
        cycleId: cycle.id,
        actorId: args.actorId,
        request: args.request,
      },
      tx,
    );
  });
}

export type ContinuedInterestView = {
  fromCycleName: string;
  questions: Question[];
  answers: Record<string, string>;
};

/**
 * A DA's continued interest form and answers for the reviewer-side viewers
 * (file answers presigned), or null when the DA isn't a reused application.
 */
export async function loadContinuedInterestView(
  da: {
    id: string;
    continuedFromId: string | null;
    continuedInterestFormVersionId: string | null;
    continuedInterestAnswers: unknown;
  },
  blind: BlindView | null = null,
): Promise<ContinuedInterestView | null> {
  if (!da.continuedFromId) return null;
  const [source, version] = await Promise.all([
    prisma.domainApplication.findUnique({
      where: { id: da.continuedFromId },
      select: { application: { select: { applicationCycle: { select: { name: true } } } } },
    }),
    da.continuedInterestFormVersionId
      ? prisma.formVersion.findUnique({
          where: { id: da.continuedInterestFormVersionId },
          select: { questions: true },
        })
      : null,
  ]);
  const questions = (version?.questions as unknown as Question[]) ?? [];
  const fromCycleName = source?.application.applicationCycle.name ?? "an earlier cycle";
  if (blind) {
    return {
      fromCycleName,
      ...blind.answers({ domainApplicationId: da.id, continuedInterest: true }, questions, da.continuedInterestAnswers),
    };
  }
  return {
    fromCycleName,
    questions,
    answers: await presignAnswers(
      questions,
      (da.continuedInterestAnswers ?? {}) as Record<string, string>,
    ),
  };
}
