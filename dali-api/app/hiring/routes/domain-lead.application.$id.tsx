import { LISTS, personLabel } from "~/lib/page-trails";
import { formatDateShort, fullName } from "~/lib/display";
import { applicationReferenceLabels } from "~/hiring/lib/application-reference-labels.server";
import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/domain-lead.application.$id";
import { prisma } from "~/lib/db.server";
import { HIRING_APPLICANT_USER_SELECT } from "~/hiring/lib/user-shapes";
import { recordRouteVisit } from "~/lib/user-pages.server";
import { requireAuth } from "~/lib/auth";
import { getUserRoles, isDomainLeadForCycle, leadDomainIds } from "~/lib/roles";
import { redirectToLogin } from "~/lib/login-next";
import { requirePageSignedOrRedirect } from "~/hiring/lib/confidentiality";
import { presignAnswers } from "~/hiring/lib/presign";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import { safeParseJsonString } from "~/forms/lib/forms-data";
import { InfoTip } from "~/components/ui/floating";
import { withReviewerPhotos } from "~/hiring/lib/reviewer-photos.server";
import { PANEL_CARD } from "~/components/ApplicantPanel";
import { SectionHeading } from "~/components/SectionHeading";
import { cn } from "~/lib/cn";
import { ApplicationViewer } from "~/hiring/components/ApplicationViewer";
import { loadContinuedInterestView } from "~/hiring/lib/continued-interest.server";
import { ReviewsCard } from "~/hiring/components/ReviewsCard";
import { InterviewPrepNote } from "~/hiring/components/InterviewPrepNote";
import { useHiringNote } from "~/hiring/components/HiringNote";
import { canEditHiringNote } from "~/hiring/lib/hiring-note";
import { isAdminOnlyCycle } from "~/hiring/lib/applicant-groups";
import { findFinalizableDraft } from "~/hiring/lib/decision-pills";
import { applicationStatusLook } from "~/hiring/lib/application-filters";
import { ApplicantDetailHeader } from "~/hiring/components/ApplicantDetailHeader";
import {
  InterviewNotesCard,
  type InterviewNotesData,
} from "~/hiring/components/InterviewNotesCard";
import { ApplicationTimeline, DecisionCard } from "~/hiring/components/ApplicationTimeline";
import { Pill } from "~/components/ui/Pill";
import { buildApplicationTimeline } from "~/hiring/lib/application-timeline";
import { findRound, groupByInterviewRound, parseTimeline } from "~/hiring/lib/cycle-timeline";
import { buildCriteriaLabelMap } from "~/hiring/lib/rubric-criteria";
import {
  inferDomainApplicationStatus,
  domainApplicationStatusInclude,
} from "~/hiring/lib/domain-application-status";
import { reviewPriorHref } from "~/hiring/lib/review-href";
import { listPriorApplications } from "~/hiring/lib/prior-applications.server";
import { readDocAsBlocks } from "~/collab/read";
import { interviewNotesRoomName } from "~/collab/roomName";
import { PriorApplicationsPanel } from "~/hiring/components/PriorApplicationsPanel";
import { domainApplicationBlindLabel, blindApplication } from "~/hiring/lib/anonymization.server";
import { getApplicantEmailEngagement } from "~/hiring/lib/email-engagement.server";
import { ApplicantEmailPanel } from "~/hiring/components/ApplicantEmailPanel";
import type { ApplicationCycleStatus } from "~/generated/prisma/enums";
import type { Question } from "~/types";

export const handle = {
  breadcrumbTrail: (data: unknown) => [
    LISTS.hiringDomain,
    { label: personLabel((data as { application?: { user?: { firstName?: string; lastName?: string } } }).application?.user, "Application") },
  ],
};

export const meta: Route.MetaFunction = ({ data }) => {
  const user = (data as any)?.application?.user;
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim();
  return [{ title: `${name || "Application"} · Domain lead · DALI OS` }];
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  const leadDomains = await leadDomainIds(auth.user.sub, request);

  if (leadDomains.length === 0) {
    return redirect("/hiring");
  }

  const da = await prisma.domainApplication.findUnique({
    where: { id: params.id },
    include: {
      ...domainApplicationStatusInclude,
      challengeFormVersion: { select: { questions: true, intro: true, form: { select: { name: true } } } },
      domain: true,
      application: {
        include: {
          user: { select: HIRING_APPLICANT_USER_SELECT },
          statusUpdates: true,
          applicationFormVersion: true,
          applicationCycle: {
            include: { statusUpdates: { orderBy: { createdAt: "desc" }, take: 1 } },
          },
        },
      },
      reviews: {
        include: {
          cycleReviewer: {
            include: { user: { select: { firstName: true, lastName: true, photoUrl: true } } },
          },
        },
        orderBy: { createdAt: "asc" },
      },
      decisions: {
        orderBy: { createdAt: "desc" },
        include: { madeBy: { select: { firstName: true, lastName: true } } },
      },
      interviews: {
        where: { status: { in: ["Scheduled", "Completed"] } },
        orderBy: { createdAt: "desc" },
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

  if (!da) return redirect("/hiring/domain-lead");
  const daDomainId = da.domainId ?? null;
  if (!daDomainId || !leadDomains.includes(daDomainId)) return redirect("/hiring/domain-lead");

  const confRedirect = await requirePageSignedOrRedirect(
    auth.user.sub,
    da.application.applicationCycleId,
    request,
  );
  if (confRedirect) return confRedirect;

  const blindLabel = await domainApplicationBlindLabel({
    cycleId: da.application.applicationCycleId,
    domainApplicationId: da.id,
  });
  const blinded = blindLabel != null;
  const applicantUserId = da.application.userId;
  if (blindLabel) blindApplication(da.application, blindLabel);

  // After the domain + confidentiality gates — this application lands in the
  // lead's recents, keyed to the applicant's (possibly blinded) name.
  recordRouteVisit(
    auth.user.sub,
    `/hiring/domain-lead/application/${params.id}`,
    `${da.application.user.firstName} ${da.application.user.lastName}`.trim(),
    request,
  );

  // Resolve criterion-key -> label for score display. Prefers the current
  // domain rubric, but falls back to the version pinned on each review (and
  // rubric history) so scores keyed by an older rubric version still resolve.
  const dac = daDomainId
    ? await prisma.domainApplicationCycle.findUnique({
        where: {
          domainId_applicationCycleId: {
            domainId: daDomainId,
            applicationCycleId: da.application.applicationCycleId,
          },
        },
        select: { rubricVersionId: true },
      })
    : null;

  const generalRubric = await prisma.applicationCycle.findUnique({
    where: { id: da.application.applicationCycleId },
    select: { generalRubricVersion: { select: { criteria: true } } },
  });

  const criteriaByKey = await buildCriteriaLabelMap({
    domainRubricVersionId: dac?.rubricVersionId ?? null,
    generalCriteria: generalRubric?.generalRubricVersion?.criteria,
    pinnedVersionIds: (da.reviews ?? []).map((r: any) => r.rubricVersionId),
  });

  // Interview notes live in CollabDocumentVersion (Yjs/BlockNote), keyed by doc
  // name — mirror the unified applicant-detail view. Two kinds per interview:
  //   interview:{id}:notes                     — joint, shared by interviewers
  //   interview:{id}:rec-notes-{assignmentId}  — per-interviewer rec notes
  // A domain lead is a pre-release-decision viewer (access is already gated to
  // their domains above), so both kinds are surfaced here.
  const interviewRows = da.interviews ?? [];
  const collabDocNames: string[] = [];
  for (const iv of interviewRows) {
    collabDocNames.push(`interview:${iv.id}:notes`);
    for (const a of iv.assignments) {
      collabDocNames.push(`interview:${iv.id}:rec-notes-${a.id}`);
    }
  }
  const collabVersionRows = collabDocNames.length > 0
    ? await prisma.collabDocumentVersion.findMany({
        where: { name: { in: collabDocNames } },
        orderBy: { createdAt: "desc" },
        select: { name: true, plainText: true, createdAt: true },
      })
    : [];
  // Keep only the latest snapshot per doc name.
  const latestCollabByName = new Map<string, string>();
  for (const row of collabVersionRows) {
    if (!latestCollabByName.has(row.name)) {
      latestCollabByName.set(row.name, row.plainText);
    }
  }
  const jointNoteBlocks = new Map(
    await Promise.all(
      interviewRows.map(async (iv: any) => [iv.id, await readDocAsBlocks(interviewNotesRoomName(iv.id))] as const),
    ),
  );
  // Attach resolved notes onto the interview object the component reads.
  const interviewsWithNotes = interviewRows.map((iv: any) => ({
    ...iv,
    jointNotes: { blocks: jointNoteBlocks.get(iv.id) ?? [], updatedAt: null },
    assignments: iv.assignments.map((a: any) => ({
      ...a,
      recNotes:
        latestCollabByName.get(`interview:${iv.id}:rec-notes-${a.id}`)?.trim() || null,
    })),
  }));

  // Delibs boards reference applicants inside columnOrder JSON, not by FK, so
  // find this application's column on each of the domain's boards.
  const [delibsSessions, cycleTimelineRow, canMoveStage] = await Promise.all([
    prisma.delibsSession.findMany({
      where: { domainId: daDomainId, applicationCycleId: da.application.applicationCycleId },
      select: { id: true, roundId: true, status: true, columnOrder: true, updatedAt: true },
    }),
    prisma.applicationCycle.findUnique({
      where: { id: da.application.applicationCycleId },
      select: { timeline: true },
    }),
    // The same rule the decisions endpoint enforces: this page is already
    // limited to leads of this domain, so only the Core-cycle carve-out is left.
    isDomainLeadForCycle(auth.user.sub, da.application.applicationCycleId),
  ]);
  const cycleTimeline = parseTimeline(cycleTimelineRow?.timeline);
  const delibs = delibsSessions
    .map((s) => {
      const cols = (s.columnOrder ?? {}) as Record<string, unknown>;
      let column: string | null = null;
      for (const [name, ids] of Object.entries(cols)) {
        if (Array.isArray(ids) && ids.includes(da.id)) {
          column = name;
          break;
        }
      }
      return {
        id: s.id,
        label: findRound(cycleTimeline, s.roundId)?.label ?? "Delib round",
        status: s.status,
        column,
        updatedAt: s.updatedAt.toISOString(),
      };
    })
    .filter((s) => s.column !== null);

  // A domain lead sees everything on their own applications, so no entry is
  // filtered out here.
  const timeline = buildApplicationTimeline({
    statusUpdates: da.application.statusUpdates,
    decisions: (da.decisions ?? []).map((d: any) => ({
      id: d.id,
      type: d.type,
      stage: d.stage,
      notes: d.notes,
      waitlistRank: d.waitlistRank,
      createdAt: d.createdAt,
      madeByName:
        [d.madeBy?.firstName, d.madeBy?.lastName].filter(Boolean).join(" ").trim() || null,
    })),
    delibs,
    interviews: (da.interviews ?? []).map((iv: any) => ({
      id: iv.id,
      startTime: iv.startTime,
      endTime: iv.endTime,
      status: iv.status,
    })),
  });

  const draft = canMoveStage ? findFinalizableDraft(da.decisions ?? []) : null;
  const roles = await getUserRoles(auth.user.sub, request);

  const cycleStatus = (da.application.applicationCycle.statusUpdates[0]?.newStatus ?? "Draft") as ApplicationCycleStatus;
  const inferredStatus = inferDomainApplicationStatus(
    { ...da, application: { statusUpdates: da.application.statusUpdates } } as any,
    cycleStatus,
  );

  // Presign file-type answers so reviewers see real download links rather than raw S3 keys.
  const generalQuestions =
    (da.application.applicationFormVersion?.questions as unknown as Question[]) ?? [];
  const challengeQuestions =
    (da.challengeFormVersion?.questions as unknown as Question[]) ?? [];
  const presignedGeneralAnswers = await presignAnswers(
    generalQuestions,
    da.application.answers as Record<string, string>,
  );
  const presignedChallengeAnswers = await presignAnswers(
    challengeQuestions,
    da.answers as Record<string, string>,
  );

  const reviewsWithPhotos = await withReviewerPhotos(da.reviews ?? []);

  const priorApplications = await listPriorApplications({
    userId: applicantUserId,
    currentApplicationId: da.application.id,
    hideOutcomes: blinded,
  });
  const emailEngagement = await getApplicantEmailEngagement(applicantUserId, { blinded });

  const continuedInterest = await loadContinuedInterestView(da);
  const referenceLabels = await applicationReferenceLabels({
    answers: presignedGeneralAnswers,
    generalChallengeVersion: da.application.applicationFormVersion,
    domainApplications: [
      { answers: presignedChallengeAnswers, challengeVersion: da.challengeFormVersion, continuedInterest },
    ],
  });

  return {
      referenceLabels,
      domainApplication: {
        ...da,
        // Per-domain challenge: synthesize from the bound Drive Form.
        challengeVersion: da.challengeFormVersion
          ? {
              questions: da.challengeFormVersion.questions,
              description: ensureBlocks(safeParseJsonString(da.challengeFormVersion.intro)),
              domain: da.domain ?? { name: "Domain" },
              challenge: { name: da.challengeFormVersion.form?.name ?? "Challenge" },
            }
          : null,
        answers: presignedChallengeAnswers,
        continuedInterest,
        interviews: interviewsWithNotes,
        reviews: reviewsWithPhotos,
      },
      application: {
        ...da.application,
        answers: presignedGeneralAnswers,
        // Synthesize generalChallengeVersion from the bound Drive Form.
        generalChallengeVersion: da.application.applicationFormVersion
          ? {
              questions: da.application.applicationFormVersion.questions,
              description: ensureBlocks(safeParseJsonString(da.application.applicationFormVersion.intro)),
            }
          : null,
      },
      inferredStatus,
      criteriaByKey,
      timeline,
      // The newest interview in each Interviews round, each with its own notes.
      interviewRounds: groupByInterviewRound(cycleTimeline, interviewsWithNotes).map((g) => ({
        roundId: g.roundId,
        label: g.label,
        interview: g.items[0],
      })),
      canMoveStage,
      draft: draft && { id: draft.id, type: draft.type },
      canEditNote: canEditHiringNote(roles, isAdminOnlyCycle(da.application.applicationCycle.applicants)),
      priorApplications,
      emailEngagement,
      blinded,
    };
}

export default function DomainLeadApplicationRoute() {
  const { domainApplication } = useLoaderData<typeof loader>();
  return <DomainLeadApplicationView key={domainApplication.id} />;
}

function DomainLeadApplicationView() {
  const {
    domainApplication: da,
    application,
    referenceLabels,
    inferredStatus,
    criteriaByKey,
    timeline,
    interviewRounds,
    canMoveStage,
    draft,
    canEditNote,
    priorApplications,
    emailEngagement,
    blinded,
  } = useLoaderData<typeof loader>();

  const generalQuestions = (application.generalChallengeVersion?.questions ?? []) as unknown as Question[];
  const challengeQuestions = (da.challengeVersion?.questions ?? []) as unknown as Question[];
  const reviews: any[] = da.reviews ?? [];
  const status = applicationStatusLook(inferredStatus);
  const hiringNote = useHiringNote(application.hiringNote, canEditNote, `/hiring/applications/${da.id}`);

  const questionLabels: Record<string, string> = {};
  for (const q of [...generalQuestions, ...challengeQuestions]) {
    if (q?.key) questionLabels[q.key] = q.data?.label ?? q.key;
  }
  const viewerApplication = {
    answers: application.answers ?? {},
    generalChallengeVersion: application.generalChallengeVersion
      ? {
          questions: application.generalChallengeVersion.questions ?? [],
          description: application.generalChallengeVersion.description,
        }
      : null,
    domainApplications: [
      {
        id: da.id,
        answers: da.answers ?? {},
        challengeVersion: da.challengeVersion
          ? {
              questions: da.challengeVersion.questions ?? [],
              description: da.challengeVersion.description,
              domain: da.challengeVersion.domain ?? { name: "Domain" },
              challenge: da.challengeVersion.challenge ?? null,
            }
          : null,
        domain: da.domain,
        continuedInterest: da.continuedInterest ?? null,
      },
    ],
  };

  return (
    <div className="space-y-6 pb-12">
      <ApplicantDetailHeader
        name={`${application.user.firstName} ${application.user.lastName}`}
        domainName={da.domain?.name ?? da.challengeVersion?.domain?.name}
        cycleName={application.applicationCycle.name}
        note={da.submittedAt && `Submitted ${formatDateShort(da.submittedAt)}`}
        actions={hiringNote.addButton}
        status={
          <Pill dot={status.dot}>
            {status.label}
            {inferredStatus === "AcceptedElsewhere" && (
              <InfoTip content="This applicant accepted an offer from another DALI domain, so this application is closed and their other pending applications are withdrawn." />
            )}
          </Pill>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-6">
          {hiringNote.note}
          <ApplicationViewer
            application={viewerApplication}
            questionLabels={questionLabels}
            referenceLabels={referenceLabels}
            readOnly
          />
          <PriorApplicationsPanel
            entries={priorApplications}
            outcomesHidden={blinded}
            hrefFor={(entry: { id: string }, domainApplicationId: string) =>
              blinded
                ? reviewPriorHref(application.id, entry.id, da.domainId)
                : `/hiring/applications/${domainApplicationId}`
            }
            defaultOpen={false}
          />
          <ApplicantEmailPanel
            engagement={emailEngagement}
            blinded={blinded}
            applicationId={application.id}
            defaultOpen={false}
          />
        </div>

        <div className="space-y-6">
          {canMoveStage && <DecisionCard domainApplicationId={da.id} draft={draft} />}
          <ReviewsCard
            reviews={reviews.map((r: any) => ({
              ...r,
              reviewerName: fullName(r.cycleReviewer?.user) || "Reviewer",
            }))}
            expected={reviews.length}
            criteria={criteriaByKey}
          />
          {da.interviewPrepNote?.trim() && <InterviewPrepNote>{da.interviewPrepNote.trim()}</InterviewPrepNote>}
          {(interviewRounds as { roundId: string; label: string; interview: any }[]).map((round) => (
            <section key={round.roundId} className="flex flex-col gap-2">
              <SectionHeading title={interviewRounds.length > 1 ? round.label : "Interview"} />
              <div className={cn(PANEL_CARD, "px-5 py-4")}>
                <InterviewNotesCard interview={toInterviewNotesData(round.interview)} />
              </div>
            </section>
          ))}
          <ApplicationTimeline entries={timeline} />
        </div>
      </div>
    </div>
  );
}

// Map this route's interview shape (recNotes per assignment) into the shared InterviewNotesCard prop shape.
function toInterviewNotesData(interview: any): InterviewNotesData {
  return {
    id: interview.id,
    startTime: interview.startTime,
    endTime: interview.endTime,
    status: interview.status,
    recommendation: interview.recommendation,
    recommendationNotes: interview.recommendationNotes,
    jointNotes: interview.jointNotes ?? null,
    interviewers: (interview.assignments ?? []).map((a: any) => {
      const m = a.cycleInterviewer?.user;
      return {
        id: a.id,
        name: m ? `${m.firstName} ${m.lastName}` : "Interviewer",
        notes: a.recNotes ?? null,
      };
    }),
  };
}
