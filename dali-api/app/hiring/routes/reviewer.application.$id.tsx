import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { formatTimeOnly } from "~/lib/display";
import { LISTS, personLabel } from "~/lib/page-trails";
import { SaveStatus, type SaveState } from "~/components/ui/SaveStatus";
import { PageTitle } from "~/components/PageTitle";
import { useState, useEffect, useRef } from 'react'
import { applicationReferenceLabels } from "~/hiring/lib/application-reference-labels.server";
import { useOsChrome } from '~/components/os-chrome'
import { buttonClasses } from '~/components/ui/Button'
import { cn } from '~/lib/cn'
import { Z } from '~/components/ui/z'
import { data, useFetcher, useLoaderData, useRevalidator } from 'react-router';
import { useToast } from '~/components/ui/toast'
import { changeReviewSubmission, type SubmissionAction } from '~/hiring/lib/review-submission'
import { HelpCircle, X, Check } from 'lucide-react'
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
import { DocEditor } from '~/components/doc'
import { PresenceProvider } from '~/components/collab/PresenceProvider'
import { PresenceBar } from '~/components/collab/PresenceBar'
import { getEducationEngagement } from '~/education/lib/engagement.server'
import { EducationEngagementPanel } from '~/education/components/EducationEngagementPanel'
import { getHiringEventEngagement } from '~/hiring/lib/hiring-events.server'
import { ApplicationEventsPanel } from '~/hiring/components/ApplicationEventsPanel'
import { PriorApplicationsPanel } from '~/hiring/components/PriorApplicationsPanel'
import { Radio } from '~/components/ui/Radio'
import { Tooltip, InfoTip } from "~/components/ui/floating";
import type { Question, RubricCriterion } from '~/types'
import { TextArea } from "~/components/ui/TextArea"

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

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request)
  if (!auth.ok) return redirectToLogin(request)

  const [applicationBase, reviewer, collabToken] = await Promise.all([
    prisma.application.findUniqueOrThrow({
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

  // Helper: resolve a domainApplication's effective Domain.
  function daDomain(da: (typeof domainApplications)[number]) {
    return da.domain ?? null
  }
  function daDomainId(da: (typeof domainApplications)[number]): string | null {
    return da.domainId ?? null
  }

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
      domainApplications.some((da) => daDomainId(da) === cr.domainId),
    )
    const matchingDa = cycleReviewer
      ? domainApplications.find((da) => daDomainId(da) === cycleReviewer.domainId)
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

  const referenceLabels = await applicationReferenceLabels(application)

  return {
    application,
    referenceLabels: blind ? maskProse(referenceLabels, blind.mask) : referenceLabels,
    reviewer,
    existingReview: review,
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

const RECOMMENDATIONS = ['Strong Hire', 'Hire', 'Lean Hire', 'Lean No Hire', 'No Hire'] as const

export default function ReviewerApplicationReview() {
  const tz = useUserTimeZone();
  const {
    application,
    reviewer,
    existingReview,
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
  const { pageTitle, bodyText, panel, popover, sectionTitle, heading, headingIcon } = useOsChrome()

  const cycle = application.applicationCycle
  const formQuestions = (application.applicationFormVersion?.questions as unknown as Question[]) ?? []

  // Collect all rubric criteria: general form rubric + per-domain-application
  // rubrics. A domain rubric scores the challenge, so it's skipped without one.
  const allCriteria: { sectionLabel: string; criteria: RubricCriterion[] }[] = []
  const generalRubricVersion = cycle.generalRubricVersion
  if (generalRubricVersion) {
    const criteria = generalRubricVersion.criteria as unknown as RubricCriterion[]
    if (criteria.length > 0) allCriteria.push({ sectionLabel: 'General application', criteria })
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
        allCriteria.push({ sectionLabel: dDomain.displayName ?? dDomain.name, criteria })
      }
    }
  }
  const flatCriteria = allCriteria.flatMap((s) => s.criteria)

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
  const [showRubric, setShowRubric] = useState(false)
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

  const changeSubmission = (action: SubmissionAction) => {
    if (!existingReview) return
    return changeReviewSubmission({
      reviewId: existingReview.id,
      action,
      flushSave,
      revalidate: () => revalidator.revalidate(),
      onError: toast.error,
    })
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
    <div className="flex flex-col gap-6 pb-12 touch:pb-24 relative">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <PageTitle>
            {application.user.firstName} {application.user.lastName}
          </PageTitle>
          <p className={bodyText}>Review · {cycle.name}</p>
        </div>
        <PresenceBar />
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left: Application Content */}
        <div className="lg:col-span-2 space-y-6">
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
        </div>

        {/* Right: Review Form. Pinned beside the application on wide screens,
            scrolling on its own when it's taller than the window, so only the
            application scrolls with the page. */}
        <div className="space-y-6 lg:sticky lg:top-6 lg:self-start lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto">
          <div className={panel}>
            <div className="px-6 pt-5 flex items-center justify-between gap-3">
              <h2 className={sectionTitle}>Your review</h2>
              {!existingReview && (
                <p className="text-sm text-muted-foreground">Only assigned reviewers can save a review.</p>
              )}
              {existingReview && !isSubmitted && (
                <SaveStatus
                  state={saveState}
                  onRetry={save}
                  title={lastSaved ? `Saved at ${formatTimeOnly(lastSaved, tz)}` : undefined}
                />
              )}
            </div>
            <div className="px-6 pb-6 pt-4 space-y-6">

              {/* Scoring */}
              <div>
                <h3 className={cn(heading, "mb-4")}>Scoring</h3>
                {flatCriteria.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No rubric attached to this application.</p>
                ) : (
                  <div className="space-y-6">
                    {allCriteria.map((section) => (
                      <div key={section.sectionLabel}>
                        {allCriteria.length > 1 && (
                          <p className="text-xs text-muted-foreground mb-3">{section.sectionLabel}</p>
                        )}
                        <div className="space-y-4">
                          {section.criteria.map((criterion) => (
                            <div key={criterion.key}>
                              <div className="flex justify-between items-center mb-1">
                                <label className="text-sm font-medium text-foreground">{criterion.label}</label>
                                <span className="text-xs font-semibold tabular-nums text-os-accent-ink bg-os-accent-ink/15 px-2 py-0.5 rounded-full">
                                  {scores[criterion.key] ?? 0} / {criterion.maxScore}
                                </span>
                              </div>
                              {criterion.description && (
                                <p className="text-xs text-muted-foreground mb-1">{criterion.description}</p>
                              )}
                              <input
                                type="range" min="0" max={criterion.maxScore}
                                value={scores[criterion.key] ?? 0}
                                onChange={(e) => setScores((prev) => ({ ...prev, [criterion.key]: parseInt(e.target.value) }))}
                                // The track is painted here, not left to the
                                // browser: accent up to the score, then a
                                // visible gray, so it reads in both themes.
                                style={{
                                  background: `linear-gradient(to right, var(--color-os-accent) ${((scores[criterion.key] ?? 0) / criterion.maxScore) * 100}%, var(--color-os-container-hi) ${((scores[criterion.key] ?? 0) / criterion.maxScore) * 100}%)`,
                                }}
                                className="w-full h-2 rounded-full appearance-none cursor-pointer accent-[var(--color-os-accent)]"
                              />
                              <div className="flex justify-between text-xs text-muted-foreground mt-1"><span>0</span><span>{criterion.maxScore}</span></div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Feedback — collaborative editor */}
              <div>
                <h3 className={cn(heading, "mb-2")}>Internal feedback</h3>
                <p className="text-xs text-muted-foreground mb-2">For other reviewers. The applicant never sees this.</p>
                {existingReview && collabToken ? (
                  <DocEditor
                    features="notes"
                    density="compact"
                    editable={!isSubmitted}
                    placeholder="Strengths, weaknesses, areas to probe in interview..."
                    className={`rounded-lg border ${
                      isSubmitted
                        ? 'border-os-field-edge bg-os-field opacity-75'
                        : 'border-os-field-edge bg-os-field focus-within:ring-2 focus-within:ring-ring'
                    }`}
                    collab={{
                      documentName: `review:${existingReview.id}:feedback`,
                      token: collabToken,
                      userName,
                      userId: currentUserId,
                    }}
                  />
                ) : (
                  <TextArea
                    rows={4}
                    disabled
                    placeholder="Save the review first to enable collaborative editing..."
                  />
                )}
              </div>

              {/* Rejection Rationale — collaborative editor */}
              <div>
                <h3 className={cn(heading, "mb-2")}>
                  Rejection rationale <span className="font-normal normal-case tracking-normal">(optional)</span>
                </h3>
                {existingReview && collabToken ? (
                  <DocEditor
                    features="notes"
                    density="compact"
                    editable={!isSubmitted}
                    placeholder="If we reject this candidate, what feedback should we provide?"
                    className={`rounded-lg border ${
                      isSubmitted
                        ? 'border-os-field-edge bg-os-field opacity-75'
                        : 'border-os-field-edge bg-os-field focus-within:ring-2 focus-within:ring-ring'
                    }`}
                    collab={{
                      documentName: `review:${existingReview.id}:rejectionRationale`,
                      token: collabToken,
                      userName,
                      userId: currentUserId,
                    }}
                  />
                ) : (
                  <TextArea
                    rows={3}
                    disabled
                    placeholder="Save the review first to enable collaborative editing..."
                  />
                )}
              </div>

              {/* Overall Recommendation */}
              <div className="pt-4 border-t border-border">
                <h3 className={cn(heading, "mb-3")}>
                  Overall recommendation
                  <InfoTip content="Your overall hiring signal. Strong Hire means bring them in, Strong No Hire means a clear pass. Used in delibs to compare reviewers." />
                </h3>
                <div className="space-y-2">
                  {RECOMMENDATIONS.map((rec) => (
                    <Radio
                      key={rec}
                      name="recommendation"
                      value={rec}
                      checked={overallRecommendation === rec}
                      onChange={() => setOverallRecommendation(rec)}
                      label={rec}
                      className={`p-3 rounded-os-item transition-colors ${overallRecommendation === rec ? 'bg-os-accent-ink/15 text-foreground' : 'bg-popover hover:bg-os-hover'}`}
                    />
                  ))}
                </div>
              </div>

              {/* Submit */}
              <div className="pt-4 space-y-2">
                {!existingReview?.submittedAt ? (
                  <>
                    {existingReview && (
                      <button
                        onClick={() => changeSubmission('submit')}
                        className={buttonClasses('primary', 'md', 'w-full')}
                      >
                        Submit review
                      </button>
                    )}
                  </>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-center gap-2 py-3 rounded-os-item bg-os-well">
                      <Check className="size-icon text-os-accent-ink" />
                      <span className="text-sm font-medium text-foreground">Review submitted</span>
                    </div>
                    <button
                      onClick={() => changeSubmission('unsubmit')}
                      className={buttonClasses('secondary', 'md', 'w-full')}
                    >
                      Unsubmit and edit
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Floating rubric toggle */}
      <div className={cn("fixed bottom-6 right-4 sm:bottom-8 sm:right-8 flex flex-col gap-4", Z.modal)}>
        <Tooltip content="Scoring guide" placement="left">
          <button
            onClick={() => setShowRubric(!showRubric)}
            aria-label="Scoring guide"
            className={`w-14 h-14 rounded-full flex items-center justify-center shadow-lg transition-all ${showRubric ? 'bg-os-accent text-os-on-accent' : 'bg-card text-os-accent-ink hover:bg-muted'}`}
          >
            {showRubric ? <X className="size-icon-xl" /> : <HelpCircle className="size-icon-xl" />}
          </button>
        </Tooltip>
      </div>

      {showRubric && (
        <div className={cn(popover, "fixed bottom-20 right-4 sm:bottom-24 sm:right-8 w-80 max-w-[calc(100vw-2rem)] overflow-hidden", Z.modal)}>
          <div className="px-4 pt-4 pb-2">
            <h3 className={heading}><HelpCircle className={headingIcon} />Scoring guide</h3>
          </div>
          <ul className="divide-y divide-border max-h-[50vh] overflow-y-auto">
            {flatCriteria.length === 0 ? (
              <li className="p-4 text-sm text-muted-foreground">No rubric attached.</li>
            ) : flatCriteria.map((c) => (
              <li key={c.key} className="p-4">
                <div className="flex justify-between items-start mb-1">
                  <h4 className="font-bold text-foreground">{c.label}</h4>
                  <span className="text-xs font-semibold tabular-nums text-os-accent-ink bg-os-accent-ink/15 px-2 py-0.5 rounded-full">Max {c.maxScore}</span>
                </div>
                {c.description && <p className="text-xs text-muted-foreground">{c.description}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
    </PresenceProvider>
  )
}
