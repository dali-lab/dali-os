import type { Route } from "./+types/api.domain-applications.$id.full-context";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { hasCycleAccess } from "~/lib/roles";
import { seesAllCycleDomains } from "~/hiring/lib/cycle-access.server";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { formAnswerRows } from "~/forms/lib/answer-rows.server";
import { presignAnswerRows } from "~/hiring/lib/presign";
import type { Question } from "~/types";
import { buildCriteriaLabelMap } from "~/hiring/lib/rubric-criteria";
import { domainApplicationBlindLabel, blindUser } from "~/hiring/lib/anonymization.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const da = await prisma.domainApplication.findUnique({
    where: { id: params.id },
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
            include: {
              user: { select: { firstName: true, lastName: true } },
            },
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
        take: 1,
        include: {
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

  if (!da) return Response.json({ error: "Not found" }, { status: 404 });
  const cycleId = da.application.applicationCycleId;
  if (!(await hasCycleAccess(auth.user.sub, cycleId))) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  // Per-domain scoping (mirrors the /hiring/applications detail page): Core and
  // domain leads read any domain; a plain reviewer only applications in a domain
  // they cover for this cycle. Cycle access alone would otherwise leak full
  // application content across domains an interviewer/other-domain reviewer
  // isn't assigned to.
  if (!(await seesAllCycleDomains(auth.user.sub, cycleId, request))) {
    const assigned = await prisma.cycleReviewer.findFirst({
      where: { userId: auth.user.sub, applicationCycleId: cycleId, domainId: da.domainId },
      select: { id: true },
    });
    if (!assigned) return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const gate = await requireApiSignedOrForbidden(auth.user.sub, cycleId);
  if (gate) return gate;

  const domainId = da.domainId ?? null;
  const [domainCycle, generalRubric] = await Promise.all([
    domainId
      ? prisma.domainApplicationCycle.findUnique({
          where: {
            domainId_applicationCycleId: {
              domainId,
              applicationCycleId: cycleId,
            },
          },
          select: { rubricVersionId: true },
        })
      : Promise.resolve(null),
    da.application.applicationCycle.generalRubricVersionId
      ? prisma.rubricVersion.findUnique({
          where: { id: da.application.applicationCycle.generalRubricVersionId },
          select: { criteria: true },
        })
      : Promise.resolve(null),
  ]);

  // Criterion key -> label map resilient to rubric edits (prefers the current
  // rubric, falls back to each review's pinned version + rubric history).
  const criteriaByKey = await buildCriteriaLabelMap({
    domainRubricVersionId: domainCycle?.rubricVersionId ?? null,
    generalCriteria: generalRubric?.criteria,
    pinnedVersionIds: da.reviews.map((r) => r.rubricVersionId),
  });

  // Interview notes live in CollabDocumentVersion (Yjs/BlockNote), keyed by doc
  // name — mirror the domain-lead applicant-detail view:
  //   interview:{id}:notes                     — joint, shared by interviewers
  //   interview:{id}:rec-notes-{assignmentId}  — per-interviewer rec notes
  const collabDocNames: string[] = [];
  for (const iv of da.interviews) {
    collabDocNames.push(`interview:${iv.id}:notes`);
    for (const a of iv.assignments) {
      collabDocNames.push(`interview:${iv.id}:rec-notes-${a.id}`);
    }
  }
  const collabVersionRows = collabDocNames.length > 0
    ? await prisma.collabDocumentVersion.findMany({
        where: { name: { in: collabDocNames } },
        orderBy: { createdAt: "desc" },
        select: { name: true, plainText: true },
      })
    : [];
  const latestCollabByName = new Map<string, string>();
  for (const row of collabVersionRows) {
    if (!latestCollabByName.has(row.name)) {
      latestCollabByName.set(row.name, row.plainText);
    }
  }
  const interviews = da.interviews.map((iv) => ({
    ...iv,
    jointNotes: latestCollabByName.get(`interview:${iv.id}:notes`)?.trim() || null,
    assignments: iv.assignments.map((a) => ({
      ...a,
      recNotes:
        latestCollabByName.get(`interview:${iv.id}:rec-notes-${a.id}`)?.trim() || null,
    })),
  }));

  const [generalRows, challengeRows] = await Promise.all([
    formAnswerRows(
      (da.application.applicationFormVersion?.questions as unknown as Question[] | undefined) ?? [],
      (da.application.answers as Record<string, unknown> | null) ?? {},
    ).then(presignAnswerRows),
    formAnswerRows(
      (da.challengeFormVersion?.questions as unknown as Question[] | undefined) ?? [],
      (da.answers as Record<string, unknown> | null) ?? {},
    ).then(presignAnswerRows),
  ]);

  const blindLabel = await domainApplicationBlindLabel({ cycleId, domainApplicationId: da.id });
  const applicant = blindLabel ? blindUser(da.application.user, blindLabel) : da.application.user;

  return Response.json({
      domainApplication: {
        id: da.id,
        answers: da.answers,
        domain: da.domain ?? null,
        challengeQuestions: da.challengeFormVersion?.questions ?? [],
        interviewPrepNote: da.interviewPrepNote,
        answerRows: challengeRows,
      },
      application: {
        id: da.application.id,
        answers: da.application.answers,
        generalQuestions: da.application.applicationFormVersion?.questions ?? [],
        answerRows: generalRows,
        applicant,
      },
      reviews: da.reviews,
      decisions: da.decisions,
      interviews,
      criteriaByKey,
    });
}
