import { useTabHref } from "~/hooks/useTabHref";
import { LISTS } from "~/lib/page-trails";
import { PageTitle } from "~/components/PageTitle";
import { useState } from "react";
import { useActionData, useParams, useLoaderData, useRevalidator, useSearchParams, type ShouldRevalidateFunctionArgs } from "react-router";
import { useActionErrorToast } from "~/lib/useActionErrorToast";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import type { Route } from "./+types/lead.cycle.$id";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCycleAdmin } from "~/lib/roles";
import { useCurrentMembers } from "~/hiring/lib/current-members";
import { isMemberApplicants } from "~/hiring/lib/applicant-groups";
import { handleMemberSetupIntent } from "~/hiring/lib/cycle-setup.server";
import { FIRST_INTERVIEW_ROUND_ID, delibRounds, hasInterviews as timelineHasInterviews, interviewRoundForTab, interviewRounds as timelineInterviewRounds, parseTimeline, type Timeline } from "~/hiring/lib/cycle-timeline";
import { buildPhaseTabs, resolvePhaseTab } from "~/hiring/lib/cycle-phase-tabs";
import { phaseTabLook } from "~/hiring/lib/phase-tab-look";
import { PresenceProvider } from "~/components/collab/PresenceProvider";
import { PresenceBar } from "~/components/collab/PresenceBar";
import { releaseSlot, type TemplateSlot, type DecisionSlotType } from "~/hiring/lib/email-variables";
import { loadLeadCycle } from "~/hiring/lib/lead-cycle.server";
import { LEAD_CYCLE_ACTIONS, cycleRedirect } from "~/hiring/lib/lead-cycle-actions.server";
import { useDialog } from "~/components/ui/dialog";
import { Notice } from "~/components/ui/Notice";
import { ArrowRight } from "lucide-react";
import { PageTabRow, type PageRowControl } from "~/components/os-page";
import { openApplicationsConfirm } from "~/hiring/components/cycle-setup/open-applications-confirm";
import { NavSection, SectionNavLayout } from "~/components/SectionNav";
import { Pill } from "~/components/ui/Pill";
import { DomainStatusList } from "~/hiring/components/cycle-setup/DomainStatusList";
import { STATUS_TONES, STATUS_LABELS } from "~/hiring/lib/labels";
import { CompleteConfirmModal } from "~/hiring/components/lead-cycle/LeadCycleModals";
import { CloseDateNotice } from "~/hiring/components/lead-cycle/CloseDateCard";
import { useLeadCycleData, STATUS_FLOW } from "~/hiring/components/lead-cycle/use-lead-cycle-data";
import { SetupTab } from "~/hiring/components/lead-cycle/SetupTab";
import { FeedbackRequestsPanel } from "~/hiring/components/FeedbackRequestsPanel";
import { ReviewTab, InterviewersSection } from "~/hiring/components/lead-cycle/ReviewTab";
import { InterviewsTab } from "~/hiring/components/lead-cycle/InterviewsTab";
import { DecisionsTab, DecisionList, hasDecisionsToRelease, usePendingDecisions, type DecisionListContext } from "~/hiring/components/lead-cycle/DecisionsTab";
import { canAcceptAfterCycle } from "~/hiring/lib/post-cycle-accept";

export const handle = {
  breadcrumbTrail: (data: unknown) => [
    LISTS.hiringCycles,
    { label: (data as { cycle?: { name?: string } }).cycle?.name || "Cycle" },
  ],
};

export const meta: Route.MetaFunction = ({ data }) => {
  const name = data && "cycle" in data ? data.cycle.name : null;
  return [{ title: `${name || "Cycle"} · Hiring lead · DALI OS` }];
};

export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, ["tab"]);
}

export async function loader(args: Route.LoaderArgs) {
  return loadLeadCycle(args);
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isCycleAdmin(auth.user.sub, params.id))) return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { "Content-Type": "application/json" } });

  const formData = await request.formData();
  const intent = formData.get("intent") as string;
  const actorId = auth.user.sub;

  const cycleRow = await prisma.applicationCycle.findUnique({
    where: { id: params.id },
    select: { applicants: true },
  });
  if (!cycleRow) return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
  const memberResult = isMemberApplicants(cycleRow.applicants)
    ? await handleMemberSetupIntent(intent, formData, params.id, cycleRow.applicants, { userId: actorId, request })
    : null;
  if (memberResult) return memberResult;

  const handler = Object.hasOwn(LEAD_CYCLE_ACTIONS, intent) ? LEAD_CYCLE_ACTIONS[intent] : null;
  if (!handler) return cycleRedirect(request, params.id!);
  return handler({ request, formData, intent, cycleId: params.id!, actorId, applicants: cycleRow.applicants });
}

export default function HiringLeadCycleRoute() {
  const { cycle } = useLoaderData<typeof loader>()
  return <HiringLeadCycleDetails key={cycle.id} />
}

function HiringLeadCycleDetails() {
  useActionErrorToast(useActionData<{ error?: string }>())
  const revalidator = useRevalidator()
  const dialog = useDialog()
  const { id: cycleId } = useParams()
  const loaderData = useLoaderData<typeof loader>()
  const { cycle, memberSetup } = loaderData
  const isMemberCycle = memberSetup !== null

  const timeline: Timeline = parseTimeline(loaderData.progress?.timeline)
  const rounds = delibRounds(timeline)
  const hasInterviews = timelineHasInterviews(timeline)
  const allMembers = useCurrentMembers(!isMemberCycle || hasInterviews)

  const [showCompleteConfirm, setShowCompleteConfirm] = useState(false)

  const [searchParams] = useSearchParams()
  const termStart: Date | null = loaderData.progress?.term ? new Date(loaderData.progress.term.startDate) : null
  const phaseTabs = buildPhaseTabs(
    timeline,
    { hasChallenges: !!cycle.hasChallenges },
    loaderData.progress?.done ?? {},
    termStart,
  )
  const tab = resolvePhaseTab(searchParams.get('tab'), phaseTabs, timeline)
  const activeRound = rounds.find(r => `delib:${r.id}` === tab) ?? null
  const activeInterviewRound = interviewRoundForTab(timeline, tab)
  const viewRoundId = activeInterviewRound?.id ?? FIRST_INTERVIEW_ROUND_ID
  const laterInterviewRoundIds = new Set(
    timelineInterviewRounds(timeline).filter(r => r.index > 0).map(r => r.id),
  )
  const slotFor = (d: { type: string; interviewRoundId?: string | null }): TemplateSlot =>
    releaseSlot(d.type as DecisionSlotType, laterInterviewRoundIds.has(d.interviewRoundId ?? ''))
  const { tabHref } = useTabHref()

  const live = useLeadCycleData({
    cycleId,
    viewRoundId,
    isMemberCycle,
    hasInterviews,
    initialStatus: cycle.statusUpdates[0]?.newStatus ?? 'Draft',
    revalidateKey: loaderData,
  })
  const { cycleStatus, setCycleStatus, statusUpdating, statusError, setStatusError, advanceStatus, loadInterviews } = live

  const decisions = usePendingDecisions(loaderData.pendingDecisions, () => void revalidator.revalidate())
  const decisionCtx: DecisionListContext = {
    cycleId: cycleId ?? '',
    tab,
    confidentialityRequired: loaderData.confidentialityRequired,
    hiringEmails: loaderData.hiringEmails,
    termId: cycle.termId ?? null,
    startTermIds: cycle.startTermIds ?? [],
    startTermCandidates: isMemberCycle ? [] : loaderData.startTermCandidates,
    offerRespondBy: cycle.offerRespondBy ?? null,
    waitlistRespondBy: cycle.waitlistRespondBy ?? null,
    activeRoundInterviewRoundId: activeRound?.interviewRoundId,
    slotFor,
  }

  const interviewWindowSet = !!live.savedConfig.interviewStartDate && !!live.savedConfig.interviewEndDate

  const delibRows = (roundId: string) =>
    cycle.domains.map((d) => {
      const state = loaderData.phaseStatusByDomain?.[d.domainId]?.rounds?.[roundId] ?? 'none'
      return {
        domainId: d.domainId,
        name: d.domain?.name ?? d.domain?.displayName ?? d.domainId,
        done: state === 'closed',
        detail: state === 'closed' ? 'Closed' : state === 'active' ? 'In progress' : 'Not started',
      }
    })

  const draftChecklistMet = cycleStatus !== 'Draft' || (() => {
    const domains = cycle.domains
    const allDomainsReady = domains.length > 0 && domains.every((d) => d.isReady)
    const needsForm = isMemberCycle || !cycle.hasChallenges
    return !!cycle.closeDate && allDomainsReady && (!needsForm || !!cycle.applicationForm)
  })()
  const statusIdx = STATUS_FLOW.findIndex((s) => s === cycleStatus)
  const atTerminal = statusIdx < 0 || statusIdx >= STATUS_FLOW.length - 1
  async function runNextStatus() {
    if (cycleStatus === 'UnderReview') return setShowCompleteConfirm(true)
    if (cycleStatus === 'Draft') {
      await dialog.confirm(
        openApplicationsConfirm({
          cycleId: cycleId!,
          closeDate: cycle?.closeDate ? new Date(cycle.closeDate) : null,
          onOpened: () => { setCycleStatus('Open'); loadInterviews(); },
        }),
      )
      return
    }
    if (
      !(await dialog.confirm({
        title: 'Close applications?',
        description:
          "This stops accepting new applications and moves the cycle to under review. Applicants who haven't submitted won't be able to submit.",
        confirmLabel: 'Close',
        tone: 'destructive',
      }))
    )
      return
    advanceStatus()
  }
  const nextStatusLabel =
    cycleStatus === 'Draft' ? 'Open applications' : cycleStatus === 'Open' ? 'Close applications' : 'Complete cycle'
  const releaseWaiting = hasDecisionsToRelease(
    decisions.pendingDecisions,
    [...(activeRound?.leadsToInterviews ? ['invites' as const] : []), ...(tab === 'decisions' ? ['outcomes' as const] : [])],
    decisionCtx,
  )
  const controls: PageRowControl[] = atTerminal
    ? []
    : [
        {
          key: 'next-status',
          label: nextStatusLabel,
          icon: ArrowRight,
          primary: !releaseWaiting,
          pending: statusUpdating,
          disabled: !draftChecklistMet,
          hint: draftChecklistMet ? null : 'Set the close date, get every domain ready, and add the application form first.',
          onClick: runNextStatus,
        },
      ]
  const phaseLooks = phaseTabLook(phaseTabs)

  const page = (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <PageTitle>{cycle?.name ?? 'Cycle'}</PageTitle>
        <Pill dot={STATUS_TONES[cycleStatus] ?? 'unset'}>{STATUS_LABELS[cycleStatus] ?? cycleStatus}</Pill>
        <PresenceBar className="ml-auto" />
      </header>

      <CloseDateNotice />

      {showCompleteConfirm && (
        <CompleteConfirmModal
          cycleId={cycleId!}
          onClose={() => setShowCompleteConfirm(false)}
          onCompleted={() => { setShowCompleteConfirm(false); setCycleStatus('Completed'); loadInterviews(); }}
          onError={(msg) => { setShowCompleteConfirm(false); setStatusError(msg); }}
        />
      )}

      {statusError && (
        <Notice tone="danger" onClose={() => setStatusError(null)}>
          <span className="font-semibold">Couldn't move the cycle on.</span> {statusError}
        </Notice>
      )}

      <PageTabRow
        label="Phases"
        controls={controls}
        tabs={phaseTabs.map((p, i) => ({
          label: p.label,
          ...phaseLooks[i],
          active: p.key === tab,
          href: tabHref(p.key),
        }))}
      />

      {/* Keyed by tab so each tab's nav lists only its own sections. */}
      <SectionNavLayout key={tab} label="Sections">

      {tab === 'setup' && (
        <SetupTab
          data={loaderData}
          cycleStatus={cycleStatus}
          timeline={timeline}
          hasInterviews={hasInterviews}
          hasLaterInterviewRounds={laterInterviewRoundIds.size > 0}
        />
      )}

      {activeInterviewRound && (
        <InterviewsTab data={loaderData} cycleId={cycleId ?? ''} tab={tab} state={live} />
      )}

      {tab === 'review' && (
        <ReviewTab
          data={loaderData}
          cycleStatus={cycleStatus}
          members={allMembers}
          reviewers={live.reviewers}
          interviewers={live.interviewers}
          interviewWindowSet={interviewWindowSet}
          viewRoundId={viewRoundId}
          hasInterviews={hasInterviews}
          onAddReviewer={live.addReviewer}
          onRemoveReviewer={live.removeReviewer}
          onAddInterviewer={live.addInterviewer}
          onRemoveInterviewer={live.removeInterviewer}
          onReviewersAssigned={() => void revalidator.revalidate()}
        />
      )}
      {tab !== 'review' && activeInterviewRound && activeInterviewRound.index > 0 && (
        <InterviewersSection
          cycle={cycle}
          isMemberCycle={isMemberCycle}
          members={allMembers}
          interviewers={live.interviewers}
          interviewWindowSet={interviewWindowSet}
          viewRoundId={viewRoundId}
          onAdd={live.addInterviewer}
          onRemove={live.removeInterviewer}
        />
      )}
      {activeRound && (
        <NavSection id="round-boards" title={activeRound.label}>
        <DomainStatusList
          title={activeRound.label}
          description={
            isMemberCycle && activeRound.isFinal
              ? undefined
              : 'Domain leads run delibs from their domain page.'
          }
          rows={delibRows(activeRound.id)}
        />
        </NavSection>
      )}
      {activeRound?.leadsToInterviews && (
        <NavSection id="invites" title="Interview invites"><DecisionList kind="invites" decisions={decisions} ctx={decisionCtx} /></NavSection>
      )}
      {activeRound?.isFinal && isMemberCycle && (
        <NavSection id="finalize" title="Draft decisions"><DecisionList kind="finalize" decisions={decisions} ctx={decisionCtx} /></NavSection>
      )}

      {tab === 'decisions' && (
        <DecisionsTab
          cycleStatus={cycleStatus}
          showFinalize={!(activeRound?.isFinal && isMemberCycle)}
          decisions={decisions}
          ctx={decisionCtx}
          onComplete={() => setShowCompleteConfirm(true)}
          acceptAfterCycle={canAcceptAfterCycle({ applicants: cycle.applicants, status: cycleStatus }) ? loaderData.addedAfterCycle : null}
        />
      )}
      {tab === 'decisions' && !decisionCtx.confidentialityRequired && (
        <NavSection id="feedback-requests" title="Feedback requests">
          <FeedbackRequestsPanel cycleId={cycle.id} />
        </NavSection>
      )}
      </SectionNavLayout>
    </div>
  )

  const { collabToken, currentUserId, presenceUserName, presencePhotoUrl, presenceSubtitle } = loaderData
  return collabToken ? (
    <PresenceProvider
      pageId={`cycle:${cycleId}`}
      token={collabToken}
      userName={presenceUserName ?? ''}
      userId={currentUserId}
      photoUrl={presencePhotoUrl}
      subtitle={presenceSubtitle}
    >
      {page}
    </PresenceProvider>
  ) : (
    page
  )
}
