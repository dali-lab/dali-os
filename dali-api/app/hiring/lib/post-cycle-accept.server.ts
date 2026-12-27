import { prisma } from "~/lib/db.server";
import { applicationState } from "~/hiring/lib/application-pipeline-filter";
import type { Question } from "~/types";
import { logAuditEvent } from "~/lib/audit";
import { withEvents, type EventTx } from "~/lib/events/emit.server";
import { normalizeQuestionBodies } from "~/lib/question-blocks.server";
import { recordCycleStatus } from "~/hiring/lib/cycle-status.server";
import { submitApplication } from "~/hiring/lib/application-status.server";
import { createDomainApplication, updateDomainApplication } from "~/hiring/lib/domain-application-write.server";
import { applicantGroup } from "~/hiring/lib/applicant-groups.server";
import { releaseDecision } from "~/hiring/lib/decisions.server";
import { getHiringEmail } from "~/hiring/lib/hiring-emails.server";
import { decisionSlot } from "~/hiring/lib/email-variables";
import { credentialTokensProblem, decisionEmailVars, decisionEmailVarsProblem } from "~/hiring/lib/decision-email-vars";
import { isOfferedStartTerm, loadOfferedStartTerms, offersStartTermChoice, impliedStartTermId, startTermCodeFor } from "~/hiring/lib/start-terms.server";
import { normalizeHiringNote } from "~/hiring/lib/hiring-note";
import {
  canAcceptAfterCycle,
  checkAnswers,
  checkApplicant,
  isDartmouthEmail,
  type ApplicantFacts,
} from "~/hiring/lib/post-cycle-accept";

const ACCEPTED_SLOT = decisionSlot("Accepted");

type FormShape = { versionId: string; questions: Question[] };
type ChallengeShape = FormShape & { formId: string; name: string };

const asQuestions = (raw: unknown): Question[] => normalizeQuestionBodies(((raw as Question[] | null) ?? []));

async function cycleStatus(db: Pick<EventTx, "applicationCycleStatusUpdate">, cycleId: string): Promise<string> {
  const last = await db.applicationCycleStatusUpdate.findFirst({
    where: { applicationCycleId: cycleId },
    orderBy: { createdAt: "desc" },
    select: { newStatus: true },
  });
  return last?.newStatus ?? "Draft";
}

async function loadCycle(cycleId: string) {
  return prisma.applicationCycle.findUnique({
    where: { id: cycleId },
    select: {
      id: true,
      name: true,
      applicants: true,
      hasChallenges: true,
      applicationFormId: true,
      termId: true,
      startTermIds: true,
      offerRespondBy: true,
      waitlistRespondBy: true,
      term: { select: { code: true } },
      domains: { where: { isReady: true }, select: { domain: { select: { id: true, name: true, displayName: true } } } },
      domainChallengeForms: {
        select: {
          domainId: true,
          formId: true,
          form: {
            select: {
              name: true,
              versions: { orderBy: { versionNumber: "desc" }, take: 1, select: { id: true, questions: true } },
            },
          },
        },
      },
    },
  });
}
type CycleRow = NonNullable<Awaited<ReturnType<typeof loadCycle>>>;

async function latestFormVersion(formId: string | null): Promise<FormShape | null> {
  if (!formId) return null;
  const v = await prisma.formVersion.findFirst({
    where: { formId },
    orderBy: { versionNumber: "desc" },
    select: { id: true, questions: true },
  });
  return v ? { versionId: v.id, questions: asQuestions(v.questions) } : null;
}

function challengesFor(cycle: CycleRow, domainId: string): ChallengeShape[] {
  if (!cycle.hasChallenges) return [];
  return cycle.domainChallengeForms.flatMap((c) => {
    const v = c.form.versions[0];
    return c.domainId === domainId && v
      ? [{ formId: c.formId, name: c.form.name, versionId: v.id, questions: asQuestions(v.questions) }]
      : [];
  });
}

async function findUserByEmail(email: string) {
  const value = email.trim().toLowerCase();
  return prisma.user.findFirst({
    where: { OR: (["email", "dartmouthEmail", "daliEmail", "personalEmail"] as const).map((c) => ({ [c]: value })) },
    select: { id: true, firstName: true, lastName: true, dartmouthEmail: true, daliMember: { select: { id: true } } },
  });
}

async function loadExistingApplication(userId: string, cycleId: string) {
  return prisma.application.findUnique({
    where: { userId_applicationCycleId: { userId, applicationCycleId: cycleId } },
    select: {
      id: true,
      answers: true,
      startTermId: true,
      applicationFormVersionId: true,
      applicationFormVersion: { select: { questions: true } },
      statusUpdates: { select: { newStatus: true, createdAt: true } },
      domainApplications: {
        select: {
          id: true,
          domainId: true,
          selected: true,
          closureReason: true,
          answers: true,
          challengeFormVersionId: true,
          challengeFormVersion: { select: { questions: true, formId: true } },
          domain: { select: { name: true, displayName: true } },
          decisions: { orderBy: { createdAt: "desc" }, select: { stage: true, type: true } },
        },
      },
    },
  });
}
type ExistingApplication = NonNullable<Awaited<ReturnType<typeof loadExistingApplication>>>;

function factsFor(
  user: { firstName: string; daliMember: { id: string } | null } | null,
  firstName: string,
  app: ExistingApplication | null,
): ApplicantFacts {
  return {
    firstName: user?.firstName || firstName,
    isMember: !!user?.daliMember,
    application: app
      ? {
          submitted: applicationState(app.statusUpdates) !== "Draft",
          domains: app.domainApplications.map((da) => {
            const released = da.decisions.find((d) => d.stage === "Released")?.type ?? null;
            return {
              domainId: da.domainId,
              domainName: da.domain.displayName || da.domain.name,
              released,
              pendingFinal: !released && da.decisions.some((d) => d.stage === "Final"),
              open: da.selected && !da.closureReason && !released,
            };
          }),
        }
      : null,
  };
}

async function acceptedEmailProblem(
  cycle: CycleRow,
  startTermId: string | null,
): Promise<{ problem: string } | { binding: NonNullable<Awaited<ReturnType<typeof getHiringEmail>>>; dateVars: Record<string, string> }> {
  const binding = await getHiringEmail(ACCEPTED_SLOT);
  if (!binding) return { problem: "There's no Accepted email yet. Write one on the Setup tab before accepting anyone." };
  const startTermCode = await startTermCodeFor({ startTermId, startTerm: null }, cycle);
  const dates = {
    startTermCode,
    offersStartTerms: cycle.startTermIds.length > 0,
    offerRespondBy: cycle.offerRespondBy,
    waitlistRespondBy: cycle.waitlistRespondBy,
  };
  const problem =
    decisionEmailVarsProblem("Accepted", dates, [binding.subject, binding.body]) ??
    credentialTokensProblem([binding.body]);
  if (problem) return { problem };
  return { binding, dateVars: decisionEmailVars("Accepted", dates) };
}

export type AcceptFormData = {
  cycle: { id: string; name: string; status: string };
  domains: { id: string; name: string; challenges: ChallengeShape[] }[];
  startTerms: { id: string; code: string }[];
  general: FormShape | null;
  emailProblem: string | null;
};

export async function loadAcceptForm(cycleId: string): Promise<AcceptFormData | null> {
  const cycle = await loadCycle(cycleId);
  if (!cycle) return null;
  const status = await cycleStatus(prisma, cycleId);
  const [general, startTerms, email] = await Promise.all([
    latestFormVersion(cycle.applicationFormId),
    offersStartTermChoice(cycle.startTermIds) ? loadOfferedStartTerms(cycle.startTermIds) : Promise.resolve([]),
    getHiringEmail(ACCEPTED_SLOT),
  ]);
  return {
    cycle: { id: cycle.id, name: cycle.name, status },
    domains: cycle.domains.map(({ domain }) => ({
      id: domain.id,
      name: domain.displayName || domain.name,
      challenges: challengesFor(cycle, domain.id),
    })),
    startTerms: startTerms.map((t) => ({ id: t.id, code: t.code })),
    general,
    emailProblem: email ? null : "There's no Accepted email yet. Write one on the Setup tab before accepting anyone.",
  };
}

export type ApplicantLookup = {
  hasAccount: boolean;
  firstName: string;
  lastName: string;
  facts: ApplicantFacts;
  answers: Record<string, string>;
  domainAnswers: Record<string, { answers: Record<string, string>; challengeFormId: string | null }>;
  startTermId: string | null;
  general: FormShape | null;
};

/** What the modal needs once Core has typed an email: who it is, what they have already done this cycle, and the pinned general form if they have one. */
export async function lookupApplicant(cycleId: string, email: string): Promise<ApplicantLookup | null> {
  if (!isDartmouthEmail(email)) return null;
  const user = await findUserByEmail(email);
  const app = user ? await loadExistingApplication(user.id, cycleId) : null;
  return {
    hasAccount: !!user,
    firstName: user?.firstName ?? "",
    lastName: user?.lastName ?? "",
    facts: factsFor(user, "", app),
    answers: (app?.answers as Record<string, string> | null) ?? {},
    domainAnswers: Object.fromEntries(
      (app?.domainApplications ?? []).map((da) => [
        da.domainId,
        { answers: (da.answers as Record<string, string> | null) ?? {}, challengeFormId: da.challengeFormVersion?.formId ?? null },
      ]),
    ),
    startTermId: app?.startTermId ?? null,
    general:
      app?.applicationFormVersionId && app.applicationFormVersion
        ? { versionId: app.applicationFormVersionId, questions: asQuestions(app.applicationFormVersion.questions) }
        : null,
  };
}

export type AcceptInput = {
  cycleId: string;
  email: string;
  firstName: string;
  lastName: string;
  domainId: string;
  challengeFormId: string | null;
  startTermId: string | null;
  answers: Record<string, string>;
  challengeAnswers: Record<string, string>;
  note: string;
};

export type AcceptAfterCycleResult =
  | { ok: true; applicationId: string; releasedDecisionId: string; userCreated: boolean }
  | { ok: false; status: 400 | 404 | 409; error: string };

const fail = (status: 400 | 404 | 409, error: string): AcceptAfterCycleResult => ({ ok: false, status, error });

/**
 * Saves an application Core entered for someone, then releases an Accepted
 * decision through releaseDecision, the same path as a release from the
 * Decisions tab. A Completed cycle is reopened for the release and completed again.
 */
export async function acceptAfterCycle(
  input: AcceptInput,
  actorId: string,
  request: Request,
): Promise<AcceptAfterCycleResult> {
  const cycle = await loadCycle(input.cycleId);
  if (!cycle) return fail(404, "Cycle not found.");
  const statusBefore = await cycleStatus(prisma, cycle.id);
  if (!canAcceptAfterCycle({ applicants: cycle.applicants, status: statusBefore })) {
    return fail(409, "Applicants can be added only to a Students cycle that is under review or completed.");
  }

  const email = input.email.trim().toLowerCase();
  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  if (!isDartmouthEmail(email)) return fail(400, "Enter their @dartmouth.edu email.");
  if (!firstName || !lastName) return fail(400, "Enter their first and last name.");
  const note = normalizeHiringNote(input.note);
  if (!note) return fail(400, "Say why they're being accepted after the cycle.");

  const domain = cycle.domains.find((d) => d.domain.id === input.domainId)?.domain;
  if (!domain) return fail(400, "Pick a domain this cycle hired for.");

  const user = await findUserByEmail(email);
  const existing = user ? await loadExistingApplication(user.id, cycle.id) : null;
  const check = checkApplicant(factsFor(user, firstName, existing), domain.id);
  if (check.blocked) return fail(409, check.blocked);

  const general =
    existing?.applicationFormVersionId && existing.applicationFormVersion
      ? { versionId: existing.applicationFormVersionId, questions: asQuestions(existing.applicationFormVersion.questions) }
      : await latestFormVersion(cycle.applicationFormId);
  if (!general) return fail(409, "This cycle has no application form.");

  const existingDa = existing?.domainApplications.find((da) => da.domainId === domain.id) ?? null;
  const challenges = challengesFor(cycle, domain.id);
  let challenge: FormShape | null = null;
  if (existingDa?.challengeFormVersionId && existingDa.challengeFormVersion) {
    challenge = { versionId: existingDa.challengeFormVersionId, questions: asQuestions(existingDa.challengeFormVersion.questions) };
  } else if (challenges.length > 0) {
    const picked = challenges.find((c) => c.formId === input.challengeFormId) ?? (challenges.length === 1 ? challenges[0] : null);
    if (!picked) return fail(400, "Pick which challenge they did.");
    challenge = picked;
  }

  let startTermId: string | null;
  if (offersStartTermChoice(cycle.startTermIds)) {
    if (!isOfferedStartTerm(cycle.startTermIds, input.startTermId)) return fail(400, "Pick the term they start in.");
    startTermId = input.startTermId;
  } else {
    startTermId = impliedStartTermId(cycle.startTermIds);
  }

  const answers = { ...input.answers };
  const generalCheck = checkAnswers(general.questions, answers, (existing?.answers as Record<string, unknown> | null) ?? {});
  if (!generalCheck.ok) return fail(400, generalCheck.error);
  const challengeAnswers = { ...input.challengeAnswers };
  if (challenge) {
    const c = checkAnswers(challenge.questions, challengeAnswers, (existingDa?.answers as Record<string, unknown> | null) ?? {});
    if (!c.ok) return fail(400, c.error);
  }

  const mail = await acceptedEmailProblem(cycle, startTermId);
  if ("problem" in mail) return fail(409, mail.problem);

  const reopened = statusBefore === "Completed";
  const now = new Date();
  const saved = await withEvents(async (tx) => {
    if (reopened) await recordCycleStatus(tx, { cycleId: cycle.id, newStatus: "UnderReview", userId: actorId, request });

    const userId =
      user?.id ??
      (
        await tx.user.create({
          data: { firstName, lastName, dartmouthEmail: email, email },
          select: { id: true },
        })
      ).id;
    if (user && !user.dartmouthEmail) await tx.user.update({ where: { id: user.id }, data: { dartmouthEmail: email } });

    const applicationId = existing
      ? (
          await tx.application.update({
            where: { id: existing.id },
            data: { answers, startTermId, hiringNote: note, addedById: actorId, applicationFormVersionId: general.versionId },
            select: { id: true },
          })
        ).id
      : (
          await tx.application.create({
            data: {
              userId,
              applicationCycleId: cycle.id,
              applicationFormVersionId: general.versionId,
              answers,
              startTermId,
              hiringNote: note,
              addedById: actorId,
            },
            select: { id: true },
          })
        ).id;

    const by = { cycleId: cycle.id, actorId, request };
    const daData = {
      answers: challengeAnswers,
      selected: true,
      submittedAt: now,
      challengeFormVersionId: challenge?.versionId ?? null,
    };
    const domainApplicationId = existingDa
      ? (await updateDomainApplication({ id: existingDa.id, data: daData, change: "selected", ...by }, tx), existingDa.id)
      : await createDomainApplication({ data: { ...daData, applicationId, domainId: domain.id }, change: "created", ...by }, tx);

    await submitApplication({ applicationId, cycleId: cycle.id, userId: actorId, domainIds: [domain.id], request }, tx);

    const decision = await tx.decision.create({
      data: {
        domainApplicationId,
        type: "Accepted",
        stage: "Final",
        madeById: actorId,
        notes: "Accepted after the cycle.",
      },
    });
    return { userId, applicationId, domainApplicationId, decision, userCreated: !user };
  });

  try {
    const applicant = await prisma.user.findUniqueOrThrow({
      where: { id: saved.userId },
      select: { firstName: true, dartmouthEmail: true, daliEmail: true, netId: true },
    });
    const released = await releaseDecision({
      decision: saved.decision,
      domainApp: {
        id: saved.domainApplicationId,
        applicationId: saved.applicationId,
        application: { userId: saved.userId, applicationCycleId: cycle.id, user: applicant },
      },
      targetDomain: domain,
      config: applicantGroup(cycle.applicants, cycle.id),
      slot: ACCEPTED_SLOT,
      binding: mail.binding,
      dateVars: mail.dateVars,
      actorId,
      request,
    });
    await logAuditEvent({
      action: "application.accept-after-cycle",
      userId: actorId,
      targetId: saved.applicationId,
      metadata: { cycleId: cycle.id, domainId: domain.id, decisionId: released.id, userCreated: saved.userCreated },
      request,
    });
    return { ok: true, applicationId: saved.applicationId, releasedDecisionId: released.id, userCreated: saved.userCreated };
  } finally {
    if (reopened) {
      await withEvents((tx) => recordCycleStatus(tx, { cycleId: cycle.id, newStatus: "Completed", userId: actorId, request }));
    }
  }
}

export type AddedAfterCycleRow = {
  domainApplicationId: string;
  name: string;
  domain: string;
  acceptedBy: string;
  acceptedAt: string;
};

export async function listAddedAfterCycle(cycleId: string): Promise<AddedAfterCycleRow[]> {
  const rows = await prisma.domainApplication.findMany({
    where: { application: { applicationCycleId: cycleId, addedById: { not: null } } },
    select: {
      id: true,
      domain: { select: { name: true, displayName: true } },
      application: { select: { user: { select: { firstName: true, lastName: true } } } },
      decisions: {
        where: { stage: "Released", type: "Accepted" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true, madeBy: { select: { firstName: true, lastName: true } } },
      },
    },
  });
  return rows
    .flatMap((r) => {
      const d = r.decisions[0];
      if (!d) return [];
      return [
        {
          domainApplicationId: r.id,
          name: `${r.application.user.firstName} ${r.application.user.lastName}`.trim(),
          domain: r.domain.displayName || r.domain.name,
          acceptedBy: `${d.madeBy.firstName} ${d.madeBy.lastName}`.trim(),
          acceptedAt: d.createdAt.toISOString(),
        },
      ];
    })
    .sort((a, b) => b.acceptedAt.localeCompare(a.acceptedAt));
}
