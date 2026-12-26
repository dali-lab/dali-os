import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { formatTimeOnly } from "~/lib/display";
import { LISTS, personLabel } from "~/lib/page-trails";
import type { SaveState } from "~/components/ui/SaveStatus";
import { useState, useEffect, useRef } from 'react'
import { applicationReferenceLabels } from "~/hiring/lib/application-reference-labels.server";
import { PageTabRow } from '~/components/os-page'
import { OS_SURFACE_CLASS } from '~/components/ui/floating/styles'
import { StatusTag } from '~/components/ui/Pill'
import { ApplicantDetailHeader } from '~/hiring/components/ApplicantDetailHeader'
import { ReviewForm, scoredCount, type RubricSection } from '~/hiring/components/ReviewForm'
import { loadNextReview } from '~/hiring/lib/next-review.server'
import { useTabHref } from '~/hooks/useTabHref'
import { skipClientOnlySearchChange } from '~/lib/should-revalidate'
import { cn } from '~/lib/cn'
import { Z } from '~/components/ui/z'
import { data, Link, useFetcher, useLoaderData, useRevalidator, useSearchParams, type ShouldRevalidateFunctionArgs } from 'react-router';
import { useToast } from '~/components/ui/toast'
import { changeReviewSubmission, type SubmissionAction } from '~/hiring/lib/review-submission'
import { ChevronRight, ClipboardList, FileText } from 'lucide-react'
import { prisma } from '~/lib/db.server'
import { HIRING_APPLICANT_USER_SELECT, HIRING_STAFF_USER_SELECT } from "~/hiring/lib/user-shapes";
import { recordRouteVisit } from '~/lib/user-pages.server'
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from '~/lib/login-next'
import { hasCycleAccess } from '~/lib/roles'
import { getCollabToken } from "~/lib/collab-token.server";
import { getPresenceUser } from '~/lib/presence-user.server'
import { requirePageSignedOrRedirect } from '~/hiring/lib/confidentiality'
import { presignAnswers } from '~/hiring/lib/presign'
import { applicationBlindLabel, blindApplication } from '~/hiring/lib/anonymization.server'
import { loadBlindView } from '~/hiring/lib/blind-review.server'
import { maskProse } from '~/hiring/lib/blind-answers'
import { logApplicationView } from '~/hiring/lib/application-view-audit.server'
import { openReview, updateReview } from '~/hiring/lib/reviews.server'
import { listPriorApplications } from '~/hiring/lib/prior-applications.server'
import { getApplicantEmailEngagement } from '~/hiring/lib/email-engagement.server'
import { ApplicantEmailPanel } from '~/hiring/components/ApplicantEmailPanel'
import { ensureBlocks } from '~/collab/legacy/pm-to-blocknote'
import { safeParseJsonString } from '~/forms/lib/forms-data'
import type { Route } from './+types/reviewer.application.$id'
import { ApplicationViewer } from '~/hiring/components/ApplicationViewer'
import { loadContinuedInterestView } from '~/hiring/lib/continued-interest.server'
import { PresenceProvider } from '~/components/collab/PresenceProvider'
import { PresenceBar } from '~/components/collab/PresenceBar'
import { getEducationEngagement } from '~/education/lib/engagement.server'
import { EducationEngagementPanel } from '~/education/components/EducationEngagementPanel'
import { getHiringEventEngagement } from '~/hiring/lib/hiring-events.server'
import { ApplicationEventsPanel } from '~/hiring/components/ApplicationEventsPanel'
import { PriorApplicationsPanel } from '~/hiring/components/PriorApplicationsPanel'
import type { Question, RubricCriterion } from '~/types'

export const handle = {
  breadcrumbTrail: (data: unknown) => [
    LISTS.hiringWork,
    { label: personLabel((data as { application?: { user?: { firstName?: string; lastName?: string } } }).application?.user, "Application") },
  ],
};

export const meta: Route.MetaFunction = ({ data }) => {
  const user = data?.application?.user
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim()
  return [{ title: `${name || 'Application'} · Reviews · DALI OS` }]
}

export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, [])
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request)
  if (!auth.ok) return redirectToLogin(request)

  const [applicationBase, reviewer, collabToken] = await Promise.all([
    prisma.application.findUnique({
      where: { id: params.id },
      include: {
        user: { select: HIRING_APPLICANT_USER_SELECT },
        applicationFormVersion: true,
        applicationCycle: {
          include: {
            statusUpdates: { orderBy: { createdAt: 'desc' }, take: 1 },
            generalRubricVersion: { include: { rubric: true } },
            domains: {
              include: {
                rubricVersion: { include: { rubric: true } },
                domain: true,
              },
            },
          },
        },
      },
    }),
    prisma.user.findUniqueOrThrow({ where: { id: auth.user.sub }, select: HIRING_STAFF_USER_SELECT }),
    getCollabToken(request),
  ])
  if (!applicationBase) throw new Response('Not found', { status: 404 })
  const cycleId = applicationBase.applicationCycleId

  const [hasAccess, confRedirect] = await Promise.all([
    hasCycleAccess(auth.user.sub, cycleId),
    requirePageSignedOrRedirect(auth.user.sub, cycleId, request),
  ])
  if (!hasAccess) throw redirectToLogin(request)
  if (confRedirect) return confRedirect

  // Capture the real applicant id before blinding: engagement lookups key off
  // it server-side.
  const applicantUserId = applicationBase.user.id
  const fallbackName =
    [reviewer.firstName, reviewer.lastName].filter(Boolean).join(' ') || auth.user.email

  const cycleReviewersP = prisma.cycleReviewer.findMany({
    where: { applicationCycleId: cycleId, userId: auth.user.sub },
    select: { id: true, domainId: true },
  })
  // Reviewers assigned to one domain must not see that the applicant also
  // applied to other domains.
  const domainApplicationsP = cycleReviewersP.then((crs) =>
    prisma.domainApplication.findMany({
      where: {
        applicationId: params.id,
        selected: true,
        domainId: { in: crs.map((cr) => cr.domainId) },
      },
      include: {
        challengeFormVersion: { select: { questions: true, intro: true, form: { select: { name: true } } } },
        domain: true,
      },
    }),
  )
  const blindLabelP = cycleReviewersP.then((crs) =>
    applicationBlindLabel({
      cycleId,
      applicationId: applicationBase.id,
      domainIds: crs.map((cr) => cr.domainId),
    }),
  )

  const [
    cycleReviewers,
    domainApplications,
    existingReview,
    blindLabel,
    presignedGeneralAnswers,
    presenceUser,
    educationEngagement,
    hiringEventEngagement,
    priorApplications,
    emailEngagement,
  ] = await Promise.all([
    cycleReviewersP,
    domainApplicationsP,
    prisma.applicationReview.findFirst({
      where: {
        domainApplication: { applicationId: params.id },
        cycleReviewer: { userId: auth.user.sub },
      },
    }),
    blindLabelP,
    presignAnswers(
      (applicationBase.applicationFormVersion?.questions as unknown as Question[]) ?? [],
      applicationBase.answers as Record<string, string>,
    ),
    getPresenceUser(auth.user.sub, fallbackName),
    // Includes internal instructor notes; this page is behind cycle access +
    // confidentiality.
    getEducationEngagement(applicantUserId),
    getHiringEventEngagement(applicantUserId),
    blindLabelP.then((label) =>
      listPriorApplications({
        userId: applicantUserId,
        currentApplicationId: applicationBase.id,
        hideOutcomes: label != null,
      }),
    ),
    blindLabelP.then((label) =>
      getApplicantEmailEngagement(applicantUserId, { blinded: label != null }),
    ),
  ])

  // The pseudonym flows through the H1, page <title>, and recents because they
  // all render `${firstName} ${lastName}`.
  const blinded = blindLabel != null
  const blind = blinded
    ? await loadBlindView({ applicantUserId, applicationId: applicationBase.id })
    : null
  if (blindLabel) blindApplication(applicationBase, blindLabel)

  void logApplicationView({
    userId: auth.user.sub,
    applicationId: applicationBase.id,
    cycleId: applicationBase.applicationCycleId,
    blinded,
    request,
  })

  // After the cycle-access + confidentiality gates — the application the reviewer
  // can open lands in their recents, keyed to the applicant's (possibly blinded)
  // name.
  recordRouteVisit(
    auth.user.sub,
    `/hiring/reviewer/application/${params.id}`,
    `${applicationBase.user.firstName} ${applicationBase.user.lastName}`.trim(),
    request,
  )


  const presignedDomainApplications = await Promise.all(
    domainApplications.map(async (da: any) => {
      // Per-domain challenge: synthesize the viewer shape {questions, description}
      // from the bound Drive Form version.
      const challengeVersion = da.challengeFormVersion
        ? {
            questions: da.challengeFormVersion.questions,
            description: ensureBlocks(safeParseJsonString(da.challengeFormVersion.intro)),
            domain: da.domain ?? { name: "Domain" },
            challenge: { name: da.challengeFormVersion.form?.name ?? "Challenge" },
          }
        : null
      const questions = (da.challengeFormVersion?.questions ?? []) as Question[]
      if (blind) {
        const shown = blind.answers({ domainApplicationId: da.id }, questions, da.answers)
        return {
          ...da,
          challengeFormVersion: da.challengeFormVersion && { ...da.challengeFormVersion, questions: shown.questions },
          challengeVersion: challengeVersion && { ...challengeVersion, questions: shown.questions },
          answers: shown.answers,
          continuedInterest: await loadContinuedInterestView(da, blind),
          continuedInterestAnswers: null,
          interviewPrepNote: null,
        }
      }
      const [answers, continuedInterest] = await Promise.all([
        presignAnswers(questions, da.answers as Record<string, string>),
        loadContinuedInterestView(da),
      ])
      return { ...da, challengeVersion, answers, continuedInterest }
    }),
  )

  const formVersion = applicationBase.applicationFormVersion
  const general = blind
    ? blind.answers('general', (formVersion?.questions as unknown as Question[]) ?? [], applicationBase.answers)
    : { questions: (formVersion?.questions as unknown as Question[]) ?? [], answers: presignedGeneralAnswers }

  const application = {
    ...applicationBase,
    ...(blind ? { hiringNote: null } : {}),
    applicationFormVersion: formVersion && { ...formVersion, questions: general.questions },
    answers: general.answers,
    // The viewer renders `generalChallengeVersion` {questions, description};
    // synthesize it from the bound Drive Form version (intro → description).
    generalChallengeVersion: formVersion
      ? {
          id: formVersion.id,
          questions: general.questions,
          description: ensureBlocks(safeParseJsonString(formVersion.intro)),
        }
      : null,
    domainApplications: presignedDomainApplications,
  }

  // If this reviewer is assigned to a domain on this application but no
  // ApplicationReview row exists yet, create one so the collaborative editors
  // for feedback/rejection rationale render editable. Without this, the page
  // shows disabled textareas with a "Save the review first" placeholder — but
  // there is no save button for these fields (they save via collab sync).
  let review = existingReview
  if (!review) {
    const cycleReviewer = cycleReviewers.find((cr) =>
      domainApplications.some((da) => da.domainId === cr.domainId),
    )
    const matchingDa = cycleReviewer
      ? domainApplications.find((da) => da.domainId === cycleReviewer.domainId)
      : null
    if (cycleReviewer && matchingDa) {
      review = await openReview({
        cycleId,
        actorId: auth.user.sub,
        domainApplicationId: matchingDa.id,
        cycleReviewerId: cycleReviewer.id,
        request,
      })
    }
  }

  const userName = presenceUser?.name ?? fallbackName
  const upNext = await loadNextReview({
    userId: auth.user.sub,
    cycleId,
    applicationId: applicationBase.id,
    domainIds: cycleReviewers.map((cr) => cr.domainId),
  })

  const referenceLabels = await applicationReferenceLabels(application)

  return {
    application,
    referenceLabels: blind ? maskProse(referenceLabels, blind.mask) : referenceLabels,
    reviewer,
    existingReview: review,
    upNext,
    educationEngagement: blind ? maskProse(educationEngagement, blind.mask) : educationEngagement,
    hiringEventEngagement,
    priorApplications,
    emailEngagement,
    blinded,
    collabToken,
    userName,
    currentUserId: auth.user.sub,
    presencePhotoUrl: presenceUser?.photoUrl ?? null,
    presenceSubtitle: presenceUser?.subtitle ?? null,
  }
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request)
  if (!auth.ok) return redirectToLogin(request)

  const formData = await request.formData()
  const intent = formData.get('intent') as string

  if (intent === 'save-review') {
    const scores = JSON.parse(formData.get('scores') as string)
    const overallRecommendation = (formData.get('overallRecommendation') as string) || null
    const annotations = JSON.parse((formData.get('annotations') as string) ?? '[]')

    const existing = await prisma.applicationReview.findFirst({
      where: {
        domainApplication: { applicationId: params.id },
        cycleReviewer: { userId: auth.user.sub },
      },
      include: {
        domainApplication: {
          select: {
            domainId: true,
            application: { select: { applicationCycleId: true, applicationCycle: { select: { hasChallenges: true } } } },
          },
        },
      },
    })

    if (!existing) return { saved: false }
    // Pin the rubric version these score keys belong to, so a later rubric
    // edit (which mints new crit-<ts> keys) doesn't orphan them at render
    // time. Prefer the per-domain rubric; fall back to the cycle-level
    // general rubric (Fellowship, which has no per-domain).
    const da = existing.domainApplication
    const domainId = da.domainId ?? null
    let rubricVersionId: string | null = existing.rubricVersionId ?? null
    if (domainId && da.application.applicationCycle.hasChallenges) {
      const dac = await prisma.domainApplicationCycle.findUnique({
        where: {
          domainId_applicationCycleId: {
            domainId,
            applicationCycleId: da.application.applicationCycleId,
          },
        },
        select: { rubricVersionId: true },
      })
      if (dac?.rubricVersionId) rubricVersionId = dac.rubricVersionId
    }
    if (!rubricVersionId) {
      const ac = await prisma.applicationCycle.findUnique({
        where: { id: da.application.applicationCycleId },
        select: { generalRubricVersionId: true },
      })
      if (ac?.generalRubricVersionId) rubricVersionId = ac.generalRubricVersionId
    }

    await updateReview({
      review: existing,
      cycleId: da.application.applicationCycleId,
      reviewerUserId: auth.user.sub,
      data: { scores, overallRecommendation, annotations, rubricVersionId },
      changed: { scores, overallRecommendation, annotations },
      actorId: auth.user.sub,
      request,
    })
    return { saved: true }
  }

  return { saved: false }
}

// A save that never reached the server would otherwise replace the page with an
// error screen, and the reviewer's unsaved scores with it. The status keeps the
// page from reloading its data after a save that failed.
export async function clientAction({ serverAction }: Route.ClientActionArgs) {
  try {
    const result = await serverAction()
    if (result instanceof Response || result.saved) return result
  } catch (error) {
    if (error instanceof Response) throw error
  }
  return data({ saved: false }, { status: 500 })
}

export default function ReviewerApplicationReview() {
  const { application } = useLoaderData<typeof loader>()
  return <ReviewerApplication key={application.id} />
}

function ReviewerApplication() {
  const tz = useUserTimeZone();
  const {
    application,
    reviewer,
    existingReview,
    upNext,
    educationEngagement,
    hiringEventEngagement,
    priorApplications,
    emailEngagement,
    blinded,
    collabToken,
    userName,
    currentUserId,
    presencePhotoUrl,
    presenceSubtitle,
    referenceLabels,
  } = useLoaderData<typeof loader>()
  const saver = useFetcher<{ saved: boolean }>()
  const revalidator = useRevalidator()
  const toast = useToast()
  const { tabHref } = useTabHref('view')
  const [searchParams] = useSearchParams()
  const onReview = searchParams.get('view') === 'review'

  const cycle = application.applicationCycle
  const formQuestions = (application.applicationFormVersion?.questions as unknown as Question[]) ?? []

  // Collect all rubric criteria: general form rubric + per-domain-application
  // rubrics. A domain rubric scores the challenge, so it's skipped without one.
  const sections: RubricSection[] = []
  const generalRubricVersion = cycle.generalRubricVersion
  if (generalRubricVersion) {
    const criteria = generalRubricVersion.criteria as unknown as RubricCriterion[]
    if (criteria.length > 0) sections.push({ label: 'The whole application', criteria })
  }
  for (const da of cycle.hasChallenges ? application.domainApplications : []) {
    const dDomainId = (da as any).domainId ?? null
    const dDomain = (da as any).domain ?? (da as any).challengeVersion?.domain ?? null
    if (!dDomainId || !dDomain) continue
    const domainCycle = cycle.domains?.find((dc: any) => dc.domainId === dDomainId)
    const rv = domainCycle?.rubricVersion
    if (rv) {
      const criteria = rv.criteria as unknown as RubricCriterion[]
      if (criteria.length > 0) {
        sections.push({ label: dDomain.displayName ?? dDomain.name, criteria })
      }
    }
  }

  const [scores, setScores] = useState<Record<string, number>>(
    (existingReview?.scores as Record<string, number>) ?? {}
  )
  const [overallRecommendation, setOverallRecommendation] = useState<string | null>(
    existingReview?.overallRecommendation ?? null
  )
  const [annotations, setAnnotations] = useState<object[]>(
    (existingReview?.annotations as object[]) ?? []
  )
  const [saveState, setSaveState] = useState<SaveState>(existingReview ? 'saved' : 'idle')
  const [lastSaved, setLastSaved] = useState<Date | null>(
    existingReview?.updatedAt ? new Date(existingReview.updatedAt) : null,
  )
  const saveWaiters = useRef<((saved: boolean) => void)[]>([])
  const [submitting, setSubmitting] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isFirstRender = useRef(true)

  const save = () => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = null
    setSaveState('saving')
    const formData = new FormData()
    formData.set('intent', 'save-review')
    formData.set('reviewerId', reviewer.id)
    formData.set('scores', JSON.stringify(scores))
    formData.set('overallRecommendation', overallRecommendation ?? '')
    formData.set('annotations', JSON.stringify(annotations))
    void saver.submit(formData, { method: 'post' })
  }

  const saveResult = saver.data
  useEffect(() => {
    if (!saveResult) return
    for (const done of saveWaiters.current.splice(0)) done(saveResult.saved)
    if (saveResult.saved) setLastSaved(new Date())
    if (!debounceRef.current) setSaveState(saveResult.saved ? 'saved' : 'error')
  }, [saveResult])

  const isSubmitted = !!existingReview?.submittedAt

  const changeSubmission = async (action: SubmissionAction) => {
    if (!existingReview || submitting) return
    setSubmitting(true)
    await changeReviewSubmission({
      reviewId: existingReview.id,
      action,
      flushSave,
      revalidate: () => revalidator.revalidate(),
      onError: toast.error,
    }).finally(() => setSubmitting(false))
  }

  // Auto-save scores, recommendation, and annotations on change.
  // Feedback and rejectionRationale are handled by the collab server.
  useEffect(() => {
    if (isFirstRender.current) { isFirstRender.current = false; return }
    if (isSubmitted || !existingReview) return
    setSaveState('saving')
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(save, 1000)
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current) }
  }, [scores, overallRecommendation, annotations])

  const flushSave = () =>
    new Promise<boolean>((resolve) => {
      saveWaiters.current.push(resolve)
      save()
    })

  const { scored, total } = scoredCount(sections, scores)
  const domainNames = application.domainApplications.flatMap((da: any) =>
    da.domain ? [da.domain.displayName ?? da.domain.name] : [],
  )

  // Build question label lookup from form + challenge versions
  const questionLabels: Record<string, string> = {}
  for (const q of formQuestions) {
    questionLabels[q.key] = q.data.label
  }
  for (const da of application.domainApplications) {
    const qs = ((da as any).challengeVersion?.questions as unknown as Question[] | undefined) ?? []
    for (const q of qs) {
      questionLabels[q.key] = q.data.label
    }
  }

  return (
    <PresenceProvider
      pageId={`review:${existingReview?.id ?? application.id}`}
      token={collabToken}
      userName={userName}
      userId={currentUserId}
      photoUrl={presencePhotoUrl}
      subtitle={presenceSubtitle}
    >
    <div className="flex flex-col gap-6 pb-12">
      <ApplicantDetailHeader
        name={`${application.user.firstName} ${application.user.lastName}`.trim()}
        domainName={domainNames.join(' and ')}
        cycleName={cycle.name}
        status={cycle.statusUpdates?.[0]?.newStatus === 'UnderReview' && <StatusTag word="In review" />}
        actions={<PresenceBar />}
      />

      <PageTabRow
        label="Application"
        className="lg:hidden"
        tabs={[
          { label: 'Answers', icon: FileText, href: tabHref(null), active: !onReview },
          { label: 'Your review', icon: ClipboardList, href: tabHref('review'), active: onReview },
        ]}
      />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className={cn('space-y-6 lg:col-span-2', onReview && 'max-lg:hidden')}>
          <ApplicationViewer
            application={application}
            questionLabels={questionLabels}
            referenceLabels={referenceLabels}
            initialAnnotations={annotations}
            onAnnotationsChange={setAnnotations}
          />
          <EducationEngagementPanel entries={educationEngagement} defaultOpen={false} />
          <ApplicationEventsPanel entries={hiringEventEngagement} currentCycleId={cycle.id} defaultOpen={false} />
          <PriorApplicationsPanel
            entries={priorApplications}
            outcomesHidden={blinded}
            hrefFor={(entry) => `/hiring/reviewer/application/${application.id}/prior/${entry.id}`}
            defaultOpen={false}
          />
          <ApplicantEmailPanel
            engagement={emailEngagement}
            blinded={blinded}
            applicationId={application.id}
            defaultOpen={false}
          />
          {existingReview && (
            <Link
              to={tabHref('review')}
              preventScrollReset={false}
              className={cn(
                'sticky bottom-4 flex min-h-[48px] items-center justify-between gap-3 px-5 text-sm font-semibold text-foreground lg:hidden',
                OS_SURFACE_CLASS,
                Z.sticky,
              )}
            >
              {isSubmitted
                ? 'Your review, submitted'
                : total > 0
                  ? `Your review, ${scored} of ${total} scored`
                  : 'Your review'}
              <ChevronRight className="size-icon shrink-0" aria-hidden />
            </Link>
          )}
        </div>

        <ReviewForm
          className={cn(!onReview && 'max-lg:hidden')}
          reviewId={existingReview?.id ?? null}
          submittedAt={existingReview?.submittedAt ?? null}
          sections={sections}
          scores={scores}
          onScore={(key, score) => setScores((prev) => ({ ...prev, [key]: score }))}
          recommendation={overallRecommendation}
          onRecommend={setOverallRecommendation}
          save={{
            state: saveState,
            title: lastSaved ? `Saved at ${formatTimeOnly(lastSaved, tz)}` : undefined,
            onRetry: save,
          }}
          submission={{
            pending: submitting,
            submit: () => void changeSubmission('submit'),
            unsubmit: () => void changeSubmission('unsubmit'),
          }}
          upNext={upNext}
          collab={{ token: collabToken, userName, userId: currentUserId }}
        />
      </div>
    </div>
    </PresenceProvider>
  )
}
