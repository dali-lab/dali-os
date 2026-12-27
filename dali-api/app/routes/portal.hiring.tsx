import { CyclePicker } from "~/components/TermPicker";
import { LISTS } from "~/lib/page-trails";
import { useCallback, useEffect, useRef } from "react";
import { useFetcher, useLoaderData, useRevalidator, useSearchParams, Link } from "react-router";
import { Undo2 } from "lucide-react";
import type { Route } from "./+types/portal.hiring";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getActiveCycles } from "~/hiring/lib/cycles";
import type { ApplicationCycleStatus } from "~/generated/prisma/enums";
import { ApplicantErrorBoundary } from "~/components/ApplicantErrorBoundary";
import { Confetti } from "~/components/Confetti";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { buttonClasses } from "~/components/ui/Button";
import { Notice } from "~/components/ui/Notice";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { withdrawDomainApplication } from "~/hiring/lib/domain-withdraw.server";
import { resolveUserTimeZone } from "~/lib/timezone";
import { loadApplicationTracker } from "~/hiring/lib/application-tracker.server";
import { joinNames, submittedEditAction, trackerTopLevelStage } from "~/hiring/lib/tracker-stage";
import {
  DeadlineLine,
  DomainApplicationCard,
  type DomainAppData,
} from "~/hiring/components/ApplicationTracker";
import { AfterSubmit } from "~/components/portal/AfterSubmit";
import { applyConfirmationKey } from "~/lib/outbound-keys.server";
import { FIRST_INTERVIEW_ROUND_ID } from "~/hiring/lib/cycle-timeline";
import { ApplicationHeader } from "~/components/portal/ApplicationHeader";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import { formatDeadline } from "~/lib/display";

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const { cycleName } = data as { cycleName?: string | null };
    return [LISTS.portalApplications, { label: cycleName ?? "Apply to DALI" }];
  },
};

export const meta: Route.MetaFunction = () => [{ title: "Apply to DALI · DALI OS" }];

// ─── Loader ──────────────────────────────────────────────────────────────────

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  // The applicant's own zone, used to show interview times as a dual (ET anchor
  // + their local time). Null/unset resolves to ET, so those applicants see the
  // ET-only rendering — the safe default for in-person Dartmouth interviews.
  const viewer = await prisma.user.findUnique({
    where: { id: auth.user.sub },
    select: { timeZone: true },
  });
  const viewerTimeZone = resolveUserTimeZone(viewer);

  const emptyResult = {
    cycleName: null as string | null,
    cycleId: null as string | null,
    cycleStatus: null as string | null,
    cycleChoices: [] as { id: string; name: string }[],
    closeDate: null as string | null,
    originalCloseDate: null as string | null,
    deadline: null as string | null,
    allDomainsClosed: false,
    openDomainsNote: null as string | null,
    domainApplications: [] as any[],
    slotDurationMinutes: 30,
    hasApplication: false,
    applicationStatus: null as string | null,
    submittedAt: null as string | null,
    hasOpenSelectedDomain: false,
    addableDomainNames: [] as string[],
    viewerTimeZone,
    afterSubmit: null as AfterSubmitData | null,
  };

  // Every Students cycle the applicant can look at: the ones they applied to
  // (newest first) plus any active cycle they haven't. Several can be active at
  // once, and an older application must stay reachable after a new cycle opens,
  // so ?cycle=<id> picks one and the header offers the others.
  const [activeCycles, myApplications] = await Promise.all([
    getActiveCycles({ applicants: "Students" }),
    prisma.application.findMany({
      where: { userId: auth.user.sub, applicationCycle: { applicants: "Students" } },
      select: { applicationCycle: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const appliedIds = new Set(myApplications.map((a) => a.applicationCycle.id));
  const cycleChoices = [
    ...myApplications.map((a) => a.applicationCycle),
    ...activeCycles.filter((c) => !appliedIds.has(c.id)).map((c) => ({ id: c.id, name: c.name })),
  ];
  const requested = new URL(request.url).searchParams.get("cycle");
  // Default: an active cycle I applied to, else any active cycle, else my most
  // recent application's cycle (keeps the portal visible after Completed).
  const selectedId =
    (requested && cycleChoices.some((c) => c.id === requested) ? requested : null) ??
    activeCycles.find((c) => appliedIds.has(c.id))?.id ??
    activeCycles[0]?.id ??
    myApplications[0]?.applicationCycle.id;
  if (!selectedId) return emptyResult;

  const selected = await prisma.applicationCycle.findUniqueOrThrow({
    where: { id: selectedId },
    include: { statusUpdates: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  const active = activeCycles.find((c) => c.id === selectedId);
  const cycleId = selected.id;
  const cycleName = selected.name;
  // Active cycles carry the derived status (Open past its close date reads as
  // UnderReview); others use their latest status row.
  const cycleStatus = (active?.currentStatus ??
    selected.statusUpdates[0]?.newStatus ??
    "Draft") as ApplicationCycleStatus;
  const closeDate = selected.closeDate ? selected.closeDate.toISOString() : null;
  const originalCloseDate = selected.originalCloseDate ? selected.originalCloseDate.toISOString() : null;
  const tracker = await loadApplicationTracker(auth.user.sub, cycleId, cycleStatus);
  const sentDomains = tracker.domainApplications.filter((da) => da.submittedAt);
  const showAfterSubmit =
    new URL(request.url).searchParams.get("submitted") === "1" &&
    tracker.applicationStatus === "Submitted" &&
    sentDomains.every((da) => da.inferredStatus === "Pending");
  const lastSent = [tracker.submittedAt, ...sentDomains.map((da) => da.submittedAt)]
    .filter((iso): iso is string => !!iso)
    .sort()
    .at(-1);

  return {
      cycleName,
      cycleId,
      cycleStatus,
      cycleChoices,
      closeDate,
      originalCloseDate,
      ...tracker,
      viewerTimeZone,
      afterSubmit: showAfterSubmit ? await loadAfterSubmit(auth.user.sub, cycleId, lastSent) : null,
    };
}

type AfterSubmitData = { firstName: string | null; confirmationTo: string | null; interviewMinutes: number | null };

async function loadAfterSubmit(userId: string, cycleId: string, lastSent: string | undefined): Promise<AfterSubmitData> {
  const [user, confirmation, firstRound] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { firstName: true } }),
    prisma.outboundMessage.findUnique({
      where: { channel_dedupKey: { channel: "email", dedupKey: applyConfirmationKey(cycleId, userId) } },
      select: { target: true, status: true, createdAt: true },
    }),
    prisma.interviewConfig.findFirst({
      where: { applicationCycleId: cycleId, interviewRoundId: FIRST_INTERVIEW_ROUND_ID },
      select: { slotDurationMinutes: true },
    }),
  ]);
  const confirmsThisSend =
    confirmation?.status === "Sent" && (!lastSent || confirmation.createdAt >= new Date(lastSent));
  return {
    firstName: user?.firstName ?? null,
    confirmationTo: confirmsThisSend ? confirmation.target : null,
    interviewMinutes: firstRound?.slotDurationMinutes ?? null,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const form = await request.formData();
  if (form.get("intent") !== "withdraw-domain") {
    return Response.json({ error: "Unknown intent" }, { status: 400 });
  }
  const result = await withdrawDomainApplication({
    domainApplicationId: String(form.get("domainApplicationId") ?? ""),
    userId: auth.user.sub,
    request,
  });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, scope: result.scope, domainName: String(form.get("domainName") ?? "") });
}

type WithdrawResponse = { ok?: boolean; scope?: "domain" | "application"; domainName?: string; error?: string };

// ─── Main Component ──────────────────────────────────────────────────────────

export default function Portal() {
  const data = useLoaderData<typeof loader>();
  const {
    cycleName,
    cycleId,
    cycleStatus,
    cycleChoices,
    closeDate,
    originalCloseDate,
    deadline,
    allDomainsClosed,
    openDomainsNote,
    domainApplications,
    slotDurationMinutes,
    hasApplication,
    applicationStatus,
    submittedAt,
    hasOpenSelectedDomain,
    addableDomainNames,
    viewerTimeZone,
    afterSubmit,
  } = data;
  // The strikethrough "extended from" copy only makes sense when the
  // applicant's deadline is the cycle's own close — a domain with its own
  // closeDate was never extended by the cycle-level Extend control.
  const deadlineOriginal = deadline && deadline === closeDate ? originalCloseDate : null;
  const applyHref = `/portal/apply/${cycleId}`;
  const submissionHref = `/portal/application?cycle=${cycleId}`;

  const revalidator = useRevalidator();
  const handleRevalidate = useCallback(() => {
    revalidator.revalidate();
  }, [revalidator]);

  const dialog = useDialog();
  const toast = useToast();
  const withdrawFetcher = useFetcher<WithdrawResponse>();
  const withdrawing = withdrawFetcher.state !== "idle";
  const handledWithdraw = useRef<unknown>(null);
  useEffect(() => {
    const result = withdrawFetcher.data;
    if (withdrawFetcher.state !== "idle" || !result || handledWithdraw.current === result) return;
    handledWithdraw.current = result;
    if (!result.ok) toast.error(result.error ?? "Couldn't withdraw. Try again.");
    else if (result.scope === "application") toast.success("Application withdrawn.");
    else toast.success(`You withdrew from ${result.domainName}.`);
  }, [withdrawFetcher.state, withdrawFetcher.data, toast]);

  const [searchParams, setSearchParams] = useSearchParams();
  const justSubmitted = searchParams.get("just-submitted") === "1";
  const handleConfettiFire = useCallback(() => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete("just-submitted");
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  if (!cycleId || !cycleName) {
    return (
      <EmptyState
        art="application-stack"
        title="No application cycle is open"
        className="px-6 py-16"
        actions={<ElsewhereActions />}
      >
        DALI Lab applications open at the start of a term. In the meantime, you can browse workshops and miniseries.
      </EmptyState>
    );
  }

  const das = domainApplications as DomainAppData[];

  async function withdrawDomain(da: DomainAppData) {
    const others = das.filter((other) => other.id !== da.id);
    const last = others.every((other) => other.withdrawnByApplicant);
    const ok = await dialog.confirm({
      title: last ? "Withdraw your application?" : `Withdraw from ${da.domainName}?`,
      description: last
        ? `${da.domainName} is the only domain left on your application, so this withdraws your whole application. ${cycleStatus === "Open" ? "Until applications close, you can reopen it and submit it again." : "To undo this, contact the DALI team."}`
        : `Your ${da.domainName} application comes out of review. ${whatStays(others)} To undo this, contact the DALI team.`,
      confirmLabel: "Withdraw",
      cancelLabel: "Keep it in review",
      tone: "destructive",
    });
    if (!ok) return;
    withdrawFetcher.submit(
      { intent: "withdraw-domain", domainApplicationId: da.id, domainName: da.domainName },
      { method: "post" },
    );
  }

  const nothingToFinish = !das.some((da) => da.inferredStatus === "ApplicationOpen" && da.open);
  const addable = addableDomainNames ?? [];

  const edit = submittedEditAction({
    cycleStatus,
    applicationStatus,
    hasOpenSelectedDomain: !!hasOpenSelectedDomain,
    addableDomainNames: addable,
  });

  const topLevelStage = trackerTopLevelStage({
    applicationStatus,
    domainApplicationCount: das.length,
    hasApplication,
    allDomainsClosed,
    cycleStatus,
  });

  if (afterSubmit) {
    return (
      <div className="px-4 py-10 sm:px-6">
        <Confetti trigger={justSubmitted} onFire={handleConfettiFire} />
        <AfterSubmit
          firstName={afterSubmit.firstName}
          confirmationTo={afterSubmit.confirmationTo}
          interviewMinutes={afterSubmit.interviewMinutes}
          cycleId={cycleId}
          domainApplications={das}
        />
      </div>
    );
  }

  const canStillWithdraw = cycleStatus === "Open" || cycleStatus === "UnderReview";
  const withdrawable =
    applicationStatus === "Submitted" && canStillWithdraw ? das.filter((da) => da.inferredStatus === "Pending") : [];

  return (
    <div className="flex flex-col gap-6 px-4 py-10 sm:px-6">
      <Confetti trigger={justSubmitted} onFire={handleConfettiFire} />
      <PageBarMenuItems
        items={withdrawable.map((da) => ({
          key: `withdraw-${da.id}`,
          label: `Withdraw from ${da.domainName}`,
          icon: Undo2,
          group: "end" as const,
          destructive: true,
          safety: "asks" as const,
          disabled: withdrawing,
          onSelect: () => void withdrawDomain(da),
        }))}
      />
      <ApplicationHeader
        cycleId={cycleId}
        cycleName={cycleName}
        tab={submittedAt ? "status" : null}
        edit={edit ? { label: edit.label, adds: edit.adds, href: applyHref } : null}
        picker={
          cycleChoices.length > 1 && (
            <CyclePicker
              fullNames
              cycles={cycleChoices}
              selected={cycleId ?? ""}
              onChange={(id) => setSearchParams({ cycle: id })}
            />
          )
        }
      >
        {applicationStatus === "Submitted" && submittedAt && <span>Submitted {formatDeadline(submittedAt)}.</span>}
        {edit?.note ? (
          <span>{edit.note}</span>
        ) : (
          cycleStatus === "Open" &&
          deadline &&
          applicationStatus !== "Withdrawn" && (
            <DeadlineLine
              lead={edit ? "You can change it until" : "Closes"}
              closeDate={deadline}
              originalCloseDate={deadlineOriginal}
            />
          )
        )}
      </ApplicationHeader>

      <div className="flex max-w-reading flex-col gap-4">
        {topLevelStage === "ApplicationsClosed" && (
          <EmptyState art="door" title="Applications are closed" className="py-16" actions={<ElsewhereActions />}>
            The {cycleName} application window has closed. The next cycle opens at the start of a term.
          </EmptyState>
        )}
        {topLevelStage === "ApplicationOpen" && (
          <EmptyState
            art="signed-page"
            title="Applications are open"
            className="py-16"
            actions={
              <Link to={applyHref} className={buttonClasses("primary")}>
                Start application
              </Link>
            }
          >
            {openDomainsNote ?? "Pick the domains you want to join and answer their questions. Your answers save as you type."}
          </EmptyState>
        )}
        {topLevelStage === "Pending" && (
          <EmptyState art="application-stack" title="Your application is in" className="py-16">
            The DALI team reads it after applications close. Its status shows up here.
          </EmptyState>
        )}
        {topLevelStage === "Draft" && das.length === 0 && (
          <EmptyState
            art="signed-page"
            title="Your application isn't finished"
            className="py-16"
            actions={
              <Link to={applyHref} className={buttonClasses("primary")}>
                Continue application
              </Link>
            }
          >
            Pick a domain and submit before the deadline to be considered.
          </EmptyState>
        )}
        {topLevelStage === "Withdrawn" && (
          <Notice
            action={
              cycleStatus === "Open" && (
                <Link to={applyHref} className={buttonClasses("secondary", "sm")}>
                  Reopen application
                </Link>
              )
            }
          >
            You withdrew your application for {cycleName}.{" "}
            {cycleStatus === "Open"
              ? "If you change your mind, reopen it and submit it again before applications close."
              : "If you change your mind, contact the DALI team."}
          </Notice>
        )}

        {topLevelStage === "Draft" && das.length > 0 && nothingToFinish && (
          <Notice
            action={
              <Link to={applyHref} className={buttonClasses("secondary", "sm")}>
                Continue application
              </Link>
            }
          >
            {das.some((da) => da.submittedAt && !da.withdrawnByApplicant)
              ? "This application isn't in review until you submit it again."
              : "Your application isn't submitted, and the domains you picked have closed."}
            {addable.length > 0 &&
              ` ${joinNames(addable)} ${addable.length === 1 ? "is still open, so you can add it" : "are still open, so you can add them"}.`}
          </Notice>
        )}

        {das.length > 0 && (topLevelStage === null || topLevelStage === "Draft") && (
          <>
            {das.map(da => (
              <DomainApplicationCard
                key={da.id}
                da={da}
                cycleId={cycleId}
                cycleName={cycleName}
                slotDurationMinutes={slotDurationMinutes}
                viewerTimeZone={viewerTimeZone}
                onRevalidate={handleRevalidate}
              />
            ))}
          </>
        )}
      </div>
    </div>
  );
}

const IN_REVIEW = ["Pending", "InvitedToInterview", "InterviewScheduled", "PostInterviewPending"];

function whatStays(others: DomainAppData[]): string {
  const names = (das: DomainAppData[]) => joinNames(das.map((da) => da.domainName));
  const inReview = others.filter((da) => IN_REVIEW.includes(da.inferredStatus));
  const unfinished = others.filter((da) => da.inferredStatus === "ApplicationOpen" && da.open);
  const lines = [
    inReview.length > 0 && `${names(inReview)} ${inReview.length === 1 ? "stays" : "stay"} in review.`,
    unfinished.length > 0 && `You can still finish ${names(unfinished)}.`,
  ].filter(Boolean);
  return lines.join(" ") || "Nothing else on your application is in review.";
}

function ElsewhereActions() {
  return (
    <>
      <Link to="/portal/education?tab=browse" className={buttonClasses("primary")}>
        Browse courses
      </Link>
      <Link to="/portal/applications" className={buttonClasses("secondary")}>
        My applications
      </Link>
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ApplicantErrorBoundary error={error} secondaryAction={{ kind: "reload" }} />;
}
