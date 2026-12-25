import { LISTS } from "~/lib/page-trails";
import { PageTitle } from "~/components/PageTitle";
import { useCallback, useEffect, useRef } from "react";
import { useFetcher, useLoaderData, useRevalidator, useSearchParams, Link } from "react-router";
import type { ReactNode } from "react";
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
import { Select } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { withdrawDomainApplication } from "~/hiring/lib/domain-withdraw.server";
import { resolveUserTimeZone } from "~/lib/timezone";
import { loadApplicationTracker } from "~/hiring/lib/application-tracker.server";
import { submittedEditBanner, trackerTopLevelStage } from "~/hiring/lib/tracker-stage";
import {
  ApplicationDraftView,
  ApplicationOpenView,
  DeadlineLine,
  DomainApplicationCard,
  PendingView,
  WithdrawnView,
  type DomainAppData,
} from "~/hiring/components/ApplicationTracker";
import { useOsChrome } from "~/components/os-chrome";

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const { cycleName } = data as { cycleName?: string | null };
    return [LISTS.portalApplications, { label: cycleName ? `${cycleName} application portal` : "Application portal" }];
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
    hasOpenSelectedDomain: false,
    addableDomainNames: [] as string[],
    viewerTimeZone,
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

  return {
      cycleName,
      cycleId,
      cycleStatus,
      cycleChoices,
      closeDate,
      originalCloseDate,
      ...tracker,
      viewerTimeZone,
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
  const chrome = useOsChrome();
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
    hasOpenSelectedDomain,
    addableDomainNames,
    viewerTimeZone,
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
  const withdrawingId =
    withdrawFetcher.state !== "idle" ? String(withdrawFetcher.formData?.get("domainApplicationId") ?? "") : null;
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
        className="py-16"
        actions={<ElsewhereActions />}
      >
        DALI Lab applications open at the start of a term. In the meantime, you can browse workshops and miniseries.
      </EmptyState>
    );
  }

  const das = domainApplications as DomainAppData[];

  async function withdrawDomain(da: DomainAppData) {
    const last = das.every((other) => other.id === da.id || other.inferredStatus === "Withdrawn");
    const ok = await dialog.confirm({
      title: last ? "Withdraw your application?" : `Withdraw from ${da.domainName}?`,
      description: last
        ? `${da.domainName} is the only domain left on your application, so this withdraws your whole application. To undo this, contact the DALI team.`
        : `Your ${da.domainName} application comes out of review. Your other domains stay in review. To undo this, contact the DALI team.`,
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

  const editBanner = submittedEditBanner({
    cycleStatus,
    applicationStatus,
    hasOpenSelectedDomain: !!hasOpenSelectedDomain,
    addableDomainNames: addableDomainNames ?? [],
  });

  const topLevelStage = trackerTopLevelStage({
    applicationStatus,
    domainApplicationCount: das.length,
    hasApplication,
    allDomainsClosed,
    cycleStatus,
  });

  return (
    <div>
      <Confetti trigger={justSubmitted} onFire={handleConfettiFire} />
      {/* Header */}
      <div className="bg-card px-6 py-10">
        <div>
          <PageTitle>
            {cycleName} application portal
          </PageTitle>
          {cycleStatus === "Open" && deadline && <DeadlineLine closeDate={deadline} originalCloseDate={deadlineOriginal} timeZone={viewerTimeZone} />}
          {cycleChoices.length > 1 && (
            <div className="mt-4 w-64 max-w-full">
              <Select
                ariaLabel="Cycle"
                value={cycleId ?? ""}
                onChange={(id) => setSearchParams({ cycle: id })}
                options={cycleChoices.map((c) => ({ value: c.id, label: c.name }))}
              />
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="px-6 py-10">
        {topLevelStage === "ApplicationsClosed" && (
          <EmptyState art="door" title="Applications are closed" className="py-16" actions={<ElsewhereActions />}>
            The {cycleName} application window has closed. The next cycle opens at the start of a term.
          </EmptyState>
        )}
        {topLevelStage === "ApplicationOpen" && (
          <>
            <ApplicationOpenView cycleName={cycleName} applyHref={applyHref} />
            {openDomainsNote && (
              <p className="max-w-reading mx-auto -mt-8 text-center text-sm text-muted-foreground">{openDomainsNote}</p>
            )}
          </>
        )}
        {topLevelStage === "Pending" && (
          <>
            <PendingView />
            {editBanner && (
              <EditBanner className="max-w-reading mx-auto mt-4" href={applyHref} cta={editBanner.cta}>
                {editBanner.message}
              </EditBanner>
            )}
          </>
        )}
        {topLevelStage === "Draft" && <ApplicationDraftView cycleName={cycleName} applyHref={applyHref} />}
        {topLevelStage === "Withdrawn" && <WithdrawnView
            cycleName={cycleName}
            submissionHref={submissionHref}
            reopenHref={cycleStatus === "Open" ? applyHref : undefined}
          />}

        {das.length > 0 && applicationStatus !== "Draft" && applicationStatus !== "Withdrawn" && (
          <div className="space-y-8">
            {editBanner && (
              <EditBanner href={applyHref} cta={editBanner.cta}>
                {editBanner.message}
              </EditBanner>
            )}
            <div className="flex justify-end">
              <Link to={submissionHref} className="text-sm text-os-accent-ink hover:underline">
                View your submission →
              </Link>
            </div>
            {das.map(da => (
              <DomainApplicationCard
                key={da.id}
                da={da}
                cycleId={cycleId}
                cycleName={cycleName}
                slotDurationMinutes={slotDurationMinutes}
                submissionHref={submissionHref}
                defaultExpanded={das.length === 1}
                onWithdraw={cycleStatus === "Open" || cycleStatus === "UnderReview" ? () => void withdrawDomain(da) : undefined}
                withdrawing={withdrawingId === da.id}
                viewerTimeZone={viewerTimeZone}
                onRevalidate={handleRevalidate}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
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

function EditBanner({
  href,
  cta,
  className,
  children,
}: {
  href: string;
  cta: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`rounded-os-item border border-os-accent-ink/35 bg-os-accent-ink/15 px-5 py-4 flex items-center justify-between gap-4 ${className ?? ""}`}
    >
      <p className="text-sm text-os-accent-ink">{children}</p>
      <Link to={href} className={buttonClasses("primary", "md", "shrink-0")}>
        {cta}
      </Link>
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ApplicantErrorBoundary error={error} secondaryAction={{ kind: "reload" }} />;
}
