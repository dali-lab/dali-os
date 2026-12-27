import { LISTS } from "~/lib/page-trails";
import { formatDateShort } from "~/lib/display";
import { redirect, useLoaderData, useSearchParams } from "react-router";
import { applicationReferenceLabels } from "~/hiring/lib/application-reference-labels.server";
import { setApplicationHiringNote } from "~/hiring/lib/application-status.server";
import { isAdminOnlyCycle } from "~/hiring/lib/applicant-groups";
import { safeParseJsonString } from "~/forms/lib/forms-data";
import type { Route } from "./+types/applications.$domainApplicationId";
import { prisma } from "~/lib/db.server";
import { recordRouteVisit } from "~/lib/user-pages.server";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles, isLeadOfDomain } from "~/lib/roles";
import { resolvePhotoUrl } from "~/lib/photo";
import { requireApiSignedOrForbidden, requirePageSignedOrRedirect } from "~/hiring/lib/confidentiality";
import { presignAnswers } from "~/hiring/lib/presign";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import { readDocAsBlocks } from "~/collab/read";
import { interviewNotesRoomName } from "~/collab/roomName";
import { ApplicationViewer } from "~/hiring/components/ApplicationViewer";
import { loadContinuedInterestView } from "~/hiring/lib/continued-interest.server";
import { PANEL_CARD } from "~/components/ApplicantPanel";
import { SectionHeading } from "~/components/SectionHeading";
import { applicationStatusLook } from "~/hiring/lib/application-filters";
import { pipelineStage } from "~/hiring/lib/pipeline-stage";
import { ReviewsCard } from "~/hiring/components/ReviewsCard";
import { ApplicantDetailHeader } from "~/hiring/components/ApplicantDetailHeader";
import {
  InterviewNotesCard,
  type InterviewNotesData,
} from "~/hiring/components/InterviewNotesCard";
import { ReplaceCoInterviewer } from "~/hiring/components/ReplaceCoInterviewer";
import { ApplicationTimeline, DecisionCard } from "~/hiring/components/ApplicationTimeline";
import { Pill } from "~/components/ui/Pill";
import { InterviewPrepNote } from "~/hiring/components/InterviewPrepNote";
import { cn } from "~/lib/cn";
import { useHiringNote } from "~/hiring/components/HiringNote";
import { canEditHiringNote, normalizeHiringNote } from "~/hiring/lib/hiring-note";
import { domainCloseDate } from "~/hiring/lib/domain-windows";
import { lateByLabel } from "~/hiring/lib/late-submission";
import {
  buildApplicationTimeline,
  visibleTimeline,
} from "~/hiring/lib/application-timeline";
import { applicationState } from "~/hiring/lib/application-pipeline-filter";
import { findFinalizableDraft } from "~/hiring/lib/decision-pills";
import { getEducationEngagement } from "~/education/lib/engagement.server";
import { EducationEngagementPanel } from "~/education/components/EducationEngagementPanel";
import { getHiringEventEngagement } from "~/hiring/lib/hiring-events.server";
import { ApplicationEventsPanel } from "~/hiring/components/ApplicationEventsPanel";
import { reviewPriorHref } from "~/hiring/lib/review-href";
import { listPriorApplications } from "~/hiring/lib/prior-applications.server";
import { PriorApplicationsPanel } from "~/hiring/components/PriorApplicationsPanel";
import { domainApplicationBlindLabel, blindUser } from "~/hiring/lib/anonymization.server";
import { loadBlindView } from "~/hiring/lib/blind-review.server";
import { maskProse } from "~/hiring/lib/blind-answers";
import { getApplicantEmailEngagement } from "~/hiring/lib/email-engagement.server";
import { ApplicantEmailPanel } from "~/hiring/components/ApplicantEmailPanel";
import type { Question, RubricCriterion } from "~/types";
import { findRound, groupByInterviewRound, parseTimeline } from "~/hiring/lib/cycle-timeline";

export const handle = {
  breadcrumbTrail: (data: unknown) => [
    LISTS.hiringApplications,
    { label: (data as { applicantName?: string }).applicantName || "Application" },
  ],
};

export const meta: Route.MetaFunction = ({ data }) => {
  const name = (data as { applicantName?: string } | undefined)?.applicantName;
  return [{ title: `${name ?? "Application"} · Applications · DALI OS` }];
};

// Resolves the dynamic leaf crumb so the trail reads
// "Hiring › Applications › <applicant name>" instead of a raw id.
// Read-only view of one (applicant, domain) submission with a selectable
// reviewer-review viewer. Reachable from the Applications database list.
//
// Access mirrors the list: Core/Admin can open any domain application;
// reviewers only domain applications in domains they're assigned to for the
// cycle. Both gated by the cycle's confidentiality agreement.
//
// Reviews shown here are SUBMITTED reviews only (submittedAt set), rendered
// fully read-only — the page never lets you edit someone else's review.
export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (auth.user.type === "dartmouth") return redirect("/portal");

  const da = await prisma.domainApplication.findUnique({
    where: { id: params.domainApplicationId },
    select: {
      id: true,
      domainId: true,
      submittedAt: true,
      closureReason: true,
      answers: true,
      continuedFromId: true,
      continuedInterestFormVersionId: true,
      continuedInterestAnswers: true,
      // Free-form note leads write during Initial delibs as interview prep.
      // The collab layer keeps this column in sync with the live Yjs doc, so
      // reading it directly is safe. Lead-only on the UI.
      interviewPrepNote: true,
      domain: { select: { id: true, name: true, displayName: true } },
      challengeFormVersion: { select: { questions: true, intro: true, form: { select: { name: true } } } },
      application: {
        select: {
          id: true,
          answers: true,
          hiringNote: true,
          applicationCycleId: true,
          applicationFormVersion: { select: { questions: true, intro: true } },
          applicationCycle: {
            select: {
              name: true,
              applicants: true,
              timeline: true,
              hasChallenges: true,
              closeDate: true,
              generalRubricVersion: { select: { criteria: true } },
              domains: { select: { domainId: true, closeDate: true, rubricVersion: { select: { criteria: true } } } },
            },
          },
          statusUpdates: { select: { newStatus: true, createdAt: true } },
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              dartmouthEmail: true,
              personalEmail: true,
              daliEmail: true,
            },
          },
        },
      },
    },
  });
  if (!da) return redirect("/hiring/applications");

  const cycleId = da.application.applicationCycleId;
  const effectiveDomainId = da.domainId; // always set (backfilled)

  // Access: Core/Admin see every domain. Domain leads see every domain too,
  // EXCEPT on Core cycles — those hold current members' applications and are
  // limited to Core/Admin and assigned reviewers. A plain reviewer (and a
  // domain lead on a Core cycle) sees only the domains they cover for this
  // cycle — hitting a URL outside that bounces back to the list.
  const roles = await getUserRoles(auth.user.sub, request);
  const isCoreCycle = isAdminOnlyCycle(da.application.applicationCycle.applicants);
  // Admin always; Core (hiring lead) only on non-Core cycles. On Core cycles,
  // plain Core membership grants nothing — access is Admin + assigned reviewers.
  const hasLeadAccess = roles.isAdmin || (!isCoreCycle && roles.isCore);
  const leadSeesAllDomains = roles.isDomainLead && !isCoreCycle;
  if (!hasLeadAccess && !leadSeesAllDomains) {
    const assigned = await prisma.cycleReviewer.findFirst({
      where: {
        userId: auth.user.sub,
        applicationCycleId: cycleId,
        domainId: effectiveDomainId,
      },
      select: { id: true },
    });
    if (!assigned) return redirect("/hiring/applications");
  }

  // Confidentiality gate — redirects to the signing page when unsigned.
  const confRedirect = await requirePageSignedOrRedirect(auth.user.sub, cycleId, request);
  if (confRedirect) return confRedirect;

  // Must happen before anything below derives a display name (recents, meta
  // title, prior-applications outcomes, email engagement).
  const blindLabel = await domainApplicationBlindLabel({ cycleId, domainApplicationId: da.id });
  const blinded = blindLabel != null;
  const blind =
    blinded && !hasLeadAccess && !leadSeesAllDomains
      ? await loadBlindView({ applicantUserId: da.application.user.id, applicationId: da.application.id })
      : null;
  if (blindLabel) da.application.user = blindUser(da.application.user, blindLabel);

  // After the access + confidentiality gates — this submission lands in the
  // viewer's recents, keyed to the applicant's (possibly blinded) name.
  recordRouteVisit(
    auth.user.sub,
    `/hiring/applications/${params.domainApplicationId}`,
    `${da.application.user.firstName} ${da.application.user.lastName}`.trim(),
    request,
  );

  // Presign file answers so the viewer renders download links, not S3 keys.
  const askedGeneral =
    (da.application.applicationFormVersion?.questions as unknown as Question[]) ?? [];
  // Per-domain challenge questions from the bound Drive Form.
  const askedChallenge =
    (da.challengeFormVersion?.questions as unknown as Question[]) ?? [];
  const [{ questions: generalQuestions, answers: generalAnswers }, { questions: challengeQuestions, answers: domainAnswers }] =
    blind
      ? [
          blind.answers("general", askedGeneral, da.application.answers),
          blind.answers({ domainApplicationId: da.id }, askedChallenge, da.answers),
        ]
      : [
          {
            questions: askedGeneral,
            answers: await presignAnswers(askedGeneral, da.application.answers as Record<string, string>),
          },
          {
            questions: askedChallenge,
            answers: await presignAnswers(askedChallenge, da.answers as Record<string, string>),
          },
        ];

  // Question labels for the viewer (general + this domain's challenge).
  const questionLabels: Record<string, string> = {};
  for (const q of generalQuestions) questionLabels[q.key] = q.data.label;
  for (const q of challengeQuestions) {
    questionLabels[q.key] = q.data.label;
  }

  // Criterion labels for the Scores list: the cycle's general rubric plus this
  // domain's rubric (only with challenges, which it scores). Scores are keyed by criterion key (e.g. "crit-1778..."),
  // so without this map the page renders the raw keys.
  const cycle = da.application.applicationCycle;
  const criterionLabels: Record<string, string> = {};
  const generalCriteria =
    (cycle.generalRubricVersion?.criteria as unknown as RubricCriterion[]) ?? [];
  const domainCriteria = cycle.hasChallenges
    ? ((cycle.domains.find((d) => d.domainId === effectiveDomainId)?.rubricVersion
        ?.criteria as unknown as RubricCriterion[]) ?? [])
    : [];
  for (const c of [...generalCriteria, ...domainCriteria]) {
    criterionLabels[c.key] = c.label;
  }

  // Per-section role flags. Page-level access (above) already restricts plain
  // reviewers to DAs in their own domain; these flags further gate
  // pre-Released decisions and delibs context to leads only. On Core cycles the
  // lead grant does not apply, so these stay Core/Admin-only there.
  const canSeePreReleaseDecisions = hasLeadAccess || leadSeesAllDomains;
  const canSeeDelibs = hasLeadAccess || leadSeesAllDomains;

  // Moving an applicant without a delib is the hiring lead's call, or the lead
  // of THIS domain's — the same rule the decisions endpoint enforces.
  const canMoveStage =
    hasLeadAccess ||
    (leadSeesAllDomains &&
      (await isLeadOfDomain(auth.user.sub, effectiveDomainId)));

  // Submitted reviews, interviews (+ assignments + latest note per assignment),
  // decisions, and delibs sessions for this DA — all in parallel.
  const [reviewRows, interviewRows, decisionRows, delibsSessions] = await Promise.all([
    prisma.applicationReview.findMany({
      where: { domainApplicationId: da.id, submittedAt: { not: null } },
      orderBy: { submittedAt: "asc" },
      select: {
        id: true,
        scores: true,
        feedback: true,
        rejectionRationale: true,
        overallRecommendation: true,
        annotations: true,
        submittedAt: true,
        submittedBy: { select: { firstName: true, lastName: true, photoUrl: true } },
      },
    }),
    prisma.interview.findMany({
      where: { domainApplicationId: da.id },
      orderBy: { startTime: "asc" },
      select: {
        id: true,
        startTime: true,
        endTime: true,
        status: true,
        interviewRoundId: true,
        room: { select: { id: true, name: true } },
        zoomJoinUrl: true,
        videoUrl: true,
        // Joint outcome — synced from `interview:{id}:recommendation` doc.
        recommendation: true,
        recommendationNotes: true,
        assignments: {
          where: { status: "Active" },
          select: {
            id: true,
            role: true,
            cycleInterviewer: {
              select: {
                userId: true,
                user: { select: { firstName: true, lastName: true } },
                domain: { select: { name: true } },
              },
            },
          },
        },
      },
    }),
    // Decisions are append-only. We fetch all rows; visibility per stage is
    // gated in the response shaping below.
    prisma.decision.findMany({
      where: { domainApplicationId: da.id },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        type: true,
        stage: true,
        notes: true,
        waitlistRank: true,
        interviewRoundId: true,
        parentDecisionId: true,
        createdAt: true,
        madeBy: { select: { firstName: true, lastName: true } },
      },
    }),
    // Delibs sessions reference DAs by id inside columnOrder JSON, not by FK.
    // There's at most one board per delib round per (domain, cycle), so this
    // is bounded.
    canSeeDelibs
      ? prisma.delibsSession.findMany({
          where: { domainId: effectiveDomainId, applicationCycleId: cycleId },
          select: {
            id: true,
            roundId: true,
            status: true,
            columnOrder: true,
            createdAt: true,
            updatedAt: true,
          },
        })
      : Promise.resolve([] as Array<{
          id: string;
          roundId: string;
          status: "Active" | "Closed";
          columnOrder: unknown;
          createdAt: Date;
          updatedAt: Date;
        }>),
  ]);
  const reviews = await Promise.all(
    reviewRows.map(async (r) => ({
      id: r.id,
      reviewerName:
        [r.submittedBy?.firstName, r.submittedBy?.lastName].filter(Boolean).join(" ").trim() ||
        "Reviewer",
      reviewerPhotoUrl: await resolvePhotoUrl(r.submittedBy?.photoUrl),
      scores: r.scores as Record<string, number>,
      feedback: r.feedback,
      rejectionRationale: r.rejectionRationale,
      overallRecommendation: r.overallRecommendation,
      annotations: (r.annotations as object[]) ?? [],
      submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
    })),
  );

  // Interview notes live in CollabDocumentVersion (Yjs/BlockNote), not in the
  // legacy InterviewNoteVersion table. There are two doc kinds per interview:
  //   interview:{id}:notes                          — joint, shared by both
  //                                                   interviewers
  //   interview:{id}:rec-notes-{assignmentId}       — per-interviewer private
  //                                                   recommendation notes
  // Joint recommendation text is synced from `interview:{id}:recommendation`
  // back to Interview.recommendationNotes, so we read that column directly.
  const collabDocNames: string[] = [];
  for (const iv of interviewRows) {
    collabDocNames.push(`interview:${iv.id}:notes`);
    if (canSeePreReleaseDecisions) {
      for (const a of iv.assignments) {
        collabDocNames.push(`interview:${iv.id}:rec-notes-${a.id}`);
      }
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
  const latestCollabByName = new Map<string, { plainText: string; createdAt: Date }>();
  for (const row of collabVersionRows) {
    if (!latestCollabByName.has(row.name)) {
      latestCollabByName.set(row.name, {
        plainText: row.plainText,
        createdAt: row.createdAt,
      });
    }
  }

  // The joint notes render as the doc itself (toggles, headings, lists), so
  // they're read live rather than from a version's plain text.
  const jointNoteBlocks = new Map(
    await Promise.all(
      interviewRows.map(async (iv) => [iv.id, await readDocAsBlocks(interviewNotesRoomName(iv.id))] as const),
    ),
  );

  const interviews = interviewRows.map((iv) => {
    const jointNotes = latestCollabByName.get(`interview:${iv.id}:notes`) ?? null;
    return {
      id: iv.id,
      startTime: iv.startTime.toISOString(),
      endTime: iv.endTime.toISOString(),
      status: iv.status,
      interviewRoundId: iv.interviewRoundId,
      room: iv.room,
      zoomJoinUrl: iv.zoomJoinUrl,
      videoUrl: iv.videoUrl,
      recommendation: iv.recommendation,
      recommendationNotes: iv.recommendationNotes,
      jointNotes: {
        blocks: jointNoteBlocks.get(iv.id) ?? [],
        updatedAt: jointNotes?.createdAt.toISOString() ?? null,
      },
      assignments: iv.assignments.map((a) => {
        const isViewerThisInterviewer = a.cycleInterviewer.userId === auth.user.sub;
        const privateNotes = canSeePreReleaseDecisions
          ? latestCollabByName.get(`interview:${iv.id}:rec-notes-${a.id}`) ?? null
          : null;
        return {
          id: a.id,
          role: a.role,
          interviewerUserId: a.cycleInterviewer.userId,
          interviewerName:
            [a.cycleInterviewer.user.firstName, a.cycleInterviewer.user.lastName]
              .filter(Boolean)
              .join(" ")
              .trim() || "Interviewer",
          domainName: a.cycleInterviewer.domain.name,
          canEditNotes: isViewerThisInterviewer,
          privateNotes: privateNotes
            ? {
                plainText: privateNotes.plainText,
                updatedAt: privateNotes.createdAt.toISOString(),
              }
            : null,
        };
      }),
    };
  });

  const decisions = decisionRows.map((d) => ({
    id: d.id,
    type: d.type,
    stage: d.stage,
    notes: d.notes,
    waitlistRank: d.waitlistRank,
    createdAt: d.createdAt.toISOString(),
    madeByName:
      [d.madeBy?.firstName, d.madeBy?.lastName].filter(Boolean).join(" ").trim() || null,
  }));

  // The Draft waiting on a Finalize, if there is one. The Move control on this
  // card records a Draft; until someone promotes it to Final it stays invisible
  // to the hiring lead's Decisions list, and every other Finalize button lives
  // on the domain lead dashboard behind an UnderReview gate. So the page that
  // creates the Draft offers the next step itself.
  const finalizableDraft = canMoveStage ? findFinalizableDraft(decisionRows) : null;

  // For each delibs session, find which column this DA sits in (if any). Some
  // closed sessions may not contain the DA at all — exclude those.
  type DelibsRef = {
    id: string;
    /** The round's label from the cycle's timeline. */
    label: string;
    status: "Active" | "Closed";
    column: string | null;
    updatedAt: string;
  };
  const timeline = parseTimeline(da.application.applicationCycle.timeline);
  const delibs: DelibsRef[] = canSeeDelibs
    ? delibsSessions
        .map((s): DelibsRef | null => {
          const cols = (s.columnOrder ?? {}) as Record<string, unknown>;
          let column: string | null = null;
          for (const [name, ids] of Object.entries(cols)) {
            if (Array.isArray(ids) && ids.includes(da.id)) {
              column = name;
              break;
            }
          }
          // Only surface sessions that actually reference this DA. An active
          // session for the domain doesn't necessarily contain every DA.
          if (column === null) return null;
          return {
            id: s.id,
            label: findRound(timeline, s.roundId)?.label ?? "Delib round",
            status: s.status,
            column,
            updatedAt: s.updatedAt.toISOString(),
          };
        })
        .filter((s): s is DelibsRef => s !== null)
    : [];

  // One ordered list of everything that moved this applicant along. Pre-release
  // decisions and delibs entries are dropped here, server-side, for a viewer
  // who isn't a lead — they never reach the client.
  const statusTimeline = visibleTimeline(
    buildApplicationTimeline({
      statusUpdates: da.application.statusUpdates,
      decisions,
      delibs,
      interviews,
    }),
    canSeePreReleaseDecisions,
  );

  const cycleDomain = da.application.applicationCycle.domains.find((d) => d.domainId === effectiveDomainId);
  const lateBy = lateByLabel(
    applicationState(da.application.statusUpdates) === "Draft" ? null : da.submittedAt,
    cycleDomain ? domainCloseDate(cycleDomain, da.application.applicationCycle) : null,
  );

  const status = applicationStatusLook(
    pipelineStage(
      {
        closureReason:
          da.closureReason === "AcceptedElsewhere" && blinded && !canSeePreReleaseDecisions ? null : da.closureReason,
        submittedAt: da.submittedAt,
        application: { statusUpdates: da.application.statusUpdates },
        decisions: [...decisionRows].reverse(),
        interviews: interviewRows,
      },
      "UnderReview",
    ),
  );

  // Selected review = ?review= if valid, else the first.
  const url = new URL(request.url);
  const requested = url.searchParams.get("review");
  const selectedReviewId =
    (requested && reviews.find((r) => r.id === requested)?.id) ??
    reviews[0]?.id ??
    null;

  // Shape the application object the way ApplicationViewer expects: a single
  // domainApplication (this one), plus general answers.
  const domainName =
    da.domain?.displayName ?? da.domain?.name ?? "Domain";
  const application = {
    answers: generalAnswers,
    generalChallengeVersion: da.application.applicationFormVersion
      ? {
          questions: generalQuestions,
          description: ensureBlocks(
            safeParseJsonString(da.application.applicationFormVersion.intro),
          ),
        }
      : null,
    domainApplications: [
      {
        id: da.id,
        answers: domainAnswers,
        challengeVersion: da.challengeFormVersion
          ? {
              questions: challengeQuestions,
              description: ensureBlocks(safeParseJsonString(da.challengeFormVersion.intro)),
              domain: { name: da.domain?.name ?? domainName },
              challenge: { name: da.challengeFormVersion.form?.name ?? "Challenge" },
            }
          : null,
        domain: da.domain,
        continuedInterest: await loadContinuedInterestView(da, blind),
      },
    ],
  };

  // "Demonstrated interest": the applicant's education engagement, keyed on
  // the shared User row. Includes internal instructor notes — this page
  // already sits behind reviewer access + confidentiality signing.
  const educationEngagement = await getEducationEngagement(da.application.user.id);
  const priorApplications = await listPriorApplications({
    userId: da.application.user.id,
    currentApplicationId: da.application.id,
    hideOutcomes: blinded,
  });
  const emailEngagement = await getApplicantEmailEngagement(da.application.user.id, { blinded });

  const hiringEventEngagement = await getHiringEventEngagement(da.application.user.id);

  const prose = <T,>(value: T): T => (blind ? maskProse(value, blind.mask) : value);

  return {
    applicantName:
      [da.application.user.firstName, da.application.user.lastName]
        .filter(Boolean)
        .join(" ")
        .trim() || "Applicant",
    educationEngagement: prose(educationEngagement),
    hiringEventEngagement,
    priorApplications,
    emailEngagement,
    // blindUser nulls every email field, so this stays null under blinding.
    applicantEmail:
      da.application.user.dartmouthEmail ??
      da.application.user.personalEmail ??
      da.application.user.daliEmail ??
      null,
    blinded,
    cycleId,
    cycleName: da.application.applicationCycle.name,
    domainId: effectiveDomainId,
    domainName,
    application,
    applicationId: da.application.id,
    questionLabels,
    referenceLabels: prose(await applicationReferenceLabels(application)),
    criterionLabels,
    reviews: prose(reviews),
    interviews: prose(interviews),
    // Each Interviews round gets its own section, with its own notes.
    interviewRounds: groupByInterviewRound(timeline, interviews).map(({ roundId, label }) => ({ roundId, label })),
    domainApplicationId: da.id,
    hiringNote: prose(da.application.hiringNote),
    canEditHiringNote: canEditHiringNote(roles, isCoreCycle),
    status,
    submittedAt: da.submittedAt?.toISOString() ?? null,
    lateBy,
    timeline: prose(statusTimeline),
    interviewPrepNote: canSeeDelibs ? da.interviewPrepNote : null,
    canSeePreReleaseDecisions,
    canMoveStage,
    finalizableDraft: finalizableDraft && {
      id: finalizableDraft.id,
      type: finalizableDraft.type,
    },
    selectedReviewId,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const form = await request.formData();
  if (form.get("intent") !== "save-hiring-note") {
    return Response.json({ error: "Unknown action" }, { status: 400 });
  }

  const da = await prisma.domainApplication.findUnique({
    where: { id: params.domainApplicationId },
    select: {
      application: {
        select: { id: true, applicationCycleId: true, applicationCycle: { select: { applicants: true } } },
      },
    },
  });
  if (!da) return Response.json({ error: "Application not found" }, { status: 404 });

  const roles = await getUserRoles(auth.user.sub, request);
  if (!canEditHiringNote(roles, isAdminOnlyCycle(da.application.applicationCycle.applicants))) {
    return Response.json({ error: "You can't edit this note." }, { status: 403 });
  }
  const gate = await requireApiSignedOrForbidden(auth.user.sub, da.application.applicationCycleId);
  if (gate) return gate;

  await setApplicationHiringNote({
    applicationId: da.application.id,
    cycleId: da.application.applicationCycleId,
    note: normalizeHiringNote(form.get("note")),
    actorId: auth.user.sub,
    request,
  });
  return { ok: true };
}

export default function ApplicationReadOnlyRoute() {
  const { domainApplicationId } = useLoaderData<typeof loader>();
  return <ApplicationReadOnlyDetail key={domainApplicationId} />;
}

function ApplicationReadOnlyDetail() {
  const data = useLoaderData<typeof loader>();
  const [searchParams, setSearchParams] = useSearchParams();

  const hiringNote = useHiringNote(data.hiringNote, data.canEditHiringNote);
  const selected =
    data.reviews.find((r) => r.id === data.selectedReviewId) ?? null;

  return (
    <div className="space-y-6 pb-12">
      <ApplicantDetailHeader
        name={data.applicantName}
        domainName={data.domainName}
        cycleName={data.cycleName}
        note={data.submittedAt && `Submitted ${formatDateShort(data.submittedAt)}`}
        status={
          <>
            <Pill dot={data.status.dot}>{data.status.label}</Pill>
            {data.lateBy && <Pill dot="waiting">{data.lateBy}</Pill>}
          </>
        }
        actions={hiringNote.addButton}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left: application content (read-only annotations from the selected
            review render inline). */}
        <div className="lg:col-span-2 space-y-6">
          {hiringNote.note}
          <ApplicationViewer
            application={data.application}
            questionLabels={data.questionLabels}
            referenceLabels={data.referenceLabels}
            initialAnnotations={selected?.annotations ?? []}
            readOnly
          />
          <EducationEngagementPanel entries={data.educationEngagement} defaultOpen={false} />
          <ApplicationEventsPanel
            entries={data.hiringEventEngagement}
            currentCycleId={data.cycleId}
            defaultOpen={false}
          />
          <PriorApplicationsPanel
            entries={data.priorApplications}
            outcomesHidden={data.blinded}
            hrefFor={(entry, domainApplicationId) =>
              data.blinded
                ? reviewPriorHref(data.applicationId, entry.id, data.domainId)
                : `/hiring/applications/${domainApplicationId}`
            }
            defaultOpen={false}
          />
          <ApplicantEmailPanel
            engagement={data.emailEngagement}
            blinded={data.blinded}
            applicationId={data.applicationId}
            composeTo={data.applicantEmail}
            defaultOpen={false}
          />
        </div>

        <div className="space-y-6">
          {data.canMoveStage && (
            <DecisionCard domainApplicationId={data.domainApplicationId} draft={data.finalizableDraft} />
          )}
          <ReviewsCard
            reviews={data.reviews.map((r) => ({ ...r, highlights: r.annotations.length }))}
            criteria={Object.fromEntries(
              Object.entries(data.criterionLabels).map(([key, label]) => [key, { label }]),
            )}
            highlightsFrom={data.selectedReviewId}
            onShowHighlights={(reviewId) => {
              const next = new URLSearchParams(searchParams);
              next.set("review", reviewId);
              setSearchParams(next, { preventScrollReset: true });
            }}
          />
          <InterviewsSection
            interviews={data.interviews}
            rounds={data.interviewRounds}
            interviewPrepNote={data.interviewPrepNote}
            cycleId={data.cycleId}
            domainId={data.domainId}
          />
          <ApplicationTimeline entries={data.timeline} />
        </div>
      </div>
    </div>
  );
}

type LoaderData = Exclude<Awaited<ReturnType<typeof loader>>, Response>;
type InterviewRow = LoaderData["interviews"][number];

function InterviewsSection({
  interviews,
  rounds,
  interviewPrepNote,
  cycleId,
  domainId,
}: {
  interviews: InterviewRow[];
  rounds: { roundId: string; label: string }[];
  interviewPrepNote: string | null;
  cycleId: string;
  domainId: string;
}) {
  const prepNote = interviewPrepNote?.trim();
  return (
    <>
      {prepNote && <InterviewPrepNote>{prepNote}</InterviewPrepNote>}
      {rounds.map((round) => (
        <section key={round.roundId} className="flex flex-col gap-2">
          <SectionHeading title={rounds.length > 1 ? round.label : "Interview"} />
          <ul className={cn(PANEL_CARD, "divide-y divide-border px-5")}>
            {interviews
              .filter((iv) => iv.interviewRoundId === round.roundId)
              .map((iv) => (
                <li key={iv.id} className="py-4">
                  <InterviewNotesCard interview={toInterviewNotesData(iv, { cycleId, domainId })} />
                </li>
              ))}
          </ul>
        </section>
      ))}
    </>
  );
}

// Map the rich loader row into the shared InterviewNotesCard prop shape.
function toInterviewNotesData(
  iv: InterviewRow,
  ctx?: { cycleId: string; domainId: string },
): InterviewNotesData {
  // The viewer can hand off the other seat(s) on their own scheduled
  // interview — a no-show co-interviewer — but never their own.
  const viewerSeat = iv.assignments.find((a) => a.canEditNotes);
  const replaceable =
    ctx && viewerSeat && iv.status === "Scheduled"
      ? iv.assignments.filter((a) => a.id !== viewerSeat.id)
      : [];
  return {
    id: iv.id,
    startTime: iv.startTime,
    endTime: iv.endTime,
    status: iv.status,
    room: iv.room,
    zoomJoinUrl: iv.zoomJoinUrl,
    videoUrl: iv.videoUrl,
    recommendation: iv.recommendation,
    recommendationNotes: iv.recommendationNotes,
    jointNotes: iv.jointNotes,
    openInInterviewerHref: iv.assignments.some((a) => a.canEditNotes)
      ? `/hiring/interviews/${iv.id}`
      : undefined,
    interviewersAction:
      ctx && replaceable.length > 0 ? (
        <ReplaceCoInterviewer
          interviewId={iv.id}
          cycleId={ctx.cycleId}
          interviewRoundId={iv.interviewRoundId}
          applicantDomainId={ctx.domainId}
          seats={replaceable.map((a) => ({
            assignmentId: a.id,
            role: a.role,
            interviewerName: a.interviewerName,
            interviewerUserId: a.interviewerUserId,
          }))}
          seatedUserIds={iv.assignments.map((a) => a.interviewerUserId)}
        />
      ) : undefined,
    interviewers: iv.assignments.map((a) => ({
      id: a.id,
      name: a.interviewerName,
      role: a.role,
      domainName: a.domainName,
      notes: a.privateNotes?.plainText ?? null,
      notesUpdatedAt: a.privateNotes?.updatedAt ?? null,
    })),
  };
}
