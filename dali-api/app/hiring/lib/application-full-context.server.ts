import { prisma } from "~/lib/db.server";
import { hasCycleAccess } from "~/lib/roles";
import { seesAllCycleDomains } from "./cycle-access.server";
import { buildCriteriaLabelMap } from "./rubric-criteria";
import { domainApplicationBlindLabel, blindUser } from "./anonymization.server";
import { isLeadsOnlyDecision } from "./application-timeline";

export async function findApplicationForContext(domainApplicationId: string, opts: { latestInterviewOnly?: boolean } = {}) {
  return prisma.domainApplication.findUnique({
    where: { id: domainApplicationId },
    include: {
      challengeFormVersion: { select: { questions: true } },
      domain: { select: { id: true, name: true } },
      application: {
        include: {
          user: { select: { firstName: true, lastName: true } },
          applicationFormVersion: { select: { questions: true } },
          applicationCycle: { select: { id: true, generalRubricVersionId: true } },
        },
      },
      reviews: {
        orderBy: [{ submittedAt: "asc" }, { createdAt: "asc" }],
        include: {
          cycleReviewer: {
            include: { user: { select: { firstName: true, lastName: true } } },
          },
        },
      },
      decisions: {
        orderBy: { createdAt: "desc" },
        include: { madeBy: { select: { firstName: true, lastName: true } } },
      },
      interviews: {
        where: { status: { in: ["Scheduled", "Completed"] } },
        orderBy: { createdAt: "desc" },
        ...(opts.latestInterviewOnly ? { take: 1 } : {}),
        include: {
          room: { select: { id: true, name: true } },
          assignments: {
            where: { status: "Active" },
            include: {
              cycleInterviewer: {
                include: { user: { select: { firstName: true, lastName: true } } },
              },
            },
          },
        },
      },
    },
  });
}

type ContextApplication = NonNullable<Awaited<ReturnType<typeof findApplicationForContext>>>;

export type ApplicationContextAccess =
  | { ok: true; canSeeLeadsOnly: boolean }
  | { ok: false; reason: "cycle" | "domain" };

/** Same rule as the application detail page: leads read every domain and the lead-only sections, a reviewer only their domains. */
export async function applicationContextAccess(
  userId: string,
  da: Pick<ContextApplication, "domainId" | "application">,
  request?: Request,
): Promise<ApplicationContextAccess> {
  const cycleId = da.application.applicationCycleId;
  if (!(await hasCycleAccess(userId, cycleId))) return { ok: false, reason: "cycle" };
  if (await seesAllCycleDomains(userId, cycleId, request)) return { ok: true, canSeeLeadsOnly: true };
  const assigned = await prisma.cycleReviewer.findFirst({
    where: { userId, applicationCycleId: cycleId, domainId: da.domainId },
    select: { id: true },
  });
  return assigned ? { ok: true, canSeeLeadsOnly: false } : { ok: false, reason: "domain" };
}

export async function buildApplicationContext(da: ContextApplication, canSeeLeadsOnly: boolean) {
  const cycleId = da.application.applicationCycleId;
  const reviews = canSeeLeadsOnly ? da.reviews : da.reviews.filter((r) => r.submittedAt != null);
  const decisions = canSeeLeadsOnly ? da.decisions : da.decisions.filter((d) => !isLeadsOnlyDecision(d));

  const domainId = da.domainId ?? null;
  const generalRubricVersionId = da.application.applicationCycle.generalRubricVersionId;
  const [domainCycle, generalRubric] = await Promise.all([
    domainId
      ? prisma.domainApplicationCycle.findUnique({
          where: { domainId_applicationCycleId: { domainId, applicationCycleId: cycleId } },
          select: { rubricVersionId: true },
        })
      : Promise.resolve(null),
    generalRubricVersionId
      ? prisma.rubricVersion.findUnique({ where: { id: generalRubricVersionId }, select: { criteria: true } })
      : Promise.resolve(null),
  ]);

  const criteriaByKey = await buildCriteriaLabelMap({
    domainRubricVersionId: domainCycle?.rubricVersionId ?? null,
    generalCriteria: generalRubric?.criteria,
    pinnedVersionIds: reviews.map((r) => r.rubricVersionId),
  });

  const collabDocNames: string[] = [];
  for (const iv of da.interviews) {
    collabDocNames.push(`interview:${iv.id}:notes`);
    if (canSeeLeadsOnly) {
      for (const a of iv.assignments) collabDocNames.push(`interview:${iv.id}:rec-notes-${a.id}`);
    }
  }
  const collabVersionRows =
    collabDocNames.length > 0
      ? await prisma.collabDocumentVersion.findMany({
          where: { name: { in: collabDocNames } },
          orderBy: { createdAt: "desc" },
          select: { name: true, plainText: true },
        })
      : [];
  const latestCollabByName = new Map<string, string>();
  for (const row of collabVersionRows) {
    if (!latestCollabByName.has(row.name)) latestCollabByName.set(row.name, row.plainText);
  }
  const interviews = da.interviews.map((iv) => ({
    ...iv,
    jointNotes: latestCollabByName.get(`interview:${iv.id}:notes`)?.trim() || null,
    assignments: iv.assignments.map((a) => ({
      ...a,
      recNotes: latestCollabByName.get(`interview:${iv.id}:rec-notes-${a.id}`)?.trim() || null,
    })),
  }));

  const blindLabel = await domainApplicationBlindLabel({ cycleId, domainApplicationId: da.id });
  const applicant = blindLabel ? blindUser(da.application.user, blindLabel) : da.application.user;

  return {
    domainApplication: {
      id: da.id,
      answers: da.answers,
      domain: da.domain ?? null,
      challengeQuestions: da.challengeFormVersion?.questions ?? [],
      interviewPrepNote: canSeeLeadsOnly ? da.interviewPrepNote : null,
    },
    application: {
      id: da.application.id,
      answers: da.application.answers,
      generalQuestions: da.application.applicationFormVersion?.questions ?? [],
      applicant,
    },
    reviews,
    decisions,
    interviews,
    criteriaByKey,
  };
}
