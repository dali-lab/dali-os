import { LISTS } from "~/lib/page-trails";
import { useEffect, useRef } from "react";
import { Link, redirect, useLoaderData, useFetcher } from "react-router";
import type { Route } from "./+types/portal.application";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getActiveCycleById } from "~/hiring/lib/cycles";
import { isOpenStudentsCycle } from "~/hiring/lib/portal-apply.server";
import { presignAnswers } from "~/hiring/lib/presign";
import type { Question } from "~/types";
import { ApplicantErrorBoundary } from "~/components/ApplicantErrorBoundary";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";
import { useDialog } from "~/components/ui/dialog";
import { QuestionList } from "~/hiring/components/ApplicationAnswers";
import {
  loadContinuedInterestView,
  type ContinuedInterestView,
} from "~/hiring/lib/continued-interest.server";
import { withdrawApplication } from "~/hiring/lib/application-status.server";
import { applicationReferenceLabels } from "~/hiring/lib/application-reference-labels.server";
import { ApplicationHeader } from "~/components/portal/ApplicationHeader";
import { DeadlineLine } from "~/hiring/components/ApplicationTracker";
import { applicationState } from "~/hiring/lib/application-pipeline-filter";
import { submittedEditAction } from "~/hiring/lib/tracker-stage";
import { applicantDeadline, isDomainClosed } from "~/hiring/lib/domain-windows";
import { SectionHeading } from "~/components/SectionHeading";
import { Notice } from "~/components/ui/Notice";
import { formatDeadline } from "~/lib/display";

export const handle = {
  breadcrumbTrail: (data: unknown) => [
    LISTS.portalApplications,
    { label: (data as { cycleName?: string } | undefined)?.cycleName ?? "Your application" },
  ],
};

export const meta: Route.MetaFunction = () => [{ title: "My application · DALI OS" }];

// ─── Loader ──────────────────────────────────────────────────────────────────

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  // ?cycle=<id> names which of my applications to show (several cycles can be
  // active at once); without it, my most recent one.
  const requested = new URL(request.url).searchParams.get("cycle");
  const application = await prisma.application.findFirst({
    where: { userId: auth.user.sub, ...(requested && { applicationCycleId: requested }) },
    orderBy: { createdAt: "desc" },
    include: {
      statusUpdates: { orderBy: { createdAt: "asc" } },
      applicationFormVersion: { select: { questions: true } },
      applicationCycle: { select: { name: true } },
      domainApplications: {
        where: { selected: true },
        include: {
          challengeFormVersion: { select: { questions: true } },
          domain: true,
          decisions: { where: { stage: "Released" }, select: { id: true }, take: 1 },
        },
      },
    },
  });

  // Need at least one Submitted update to render this page. Withdrawn is allowed
  // (and renders the withdrawn-state view); Draft alone redirects back to /portal.
  const submittedUpdate = [...(application?.statusUpdates ?? [])].reverse().find((u) => u.newStatus === "Submitted");
  if (!application || !submittedUpdate) return redirect("/portal");

  const state = applicationState(application.statusUpdates);
  const withdrawnUpdate =
    state === "Withdrawn" ? [...application.statusUpdates].reverse().find((u) => u.newStatus === "Withdrawn") : null;
  const active = await getActiveCycleById(application.applicationCycleId);
  const canWithdraw = !!active && state === "Submitted" && hasUndecidedDomain(application.domainApplications);

  const selectedIds = application.domainApplications.filter((da) => !da.closureReason).map((da) => da.domainId);
  const openDomains = (active?.domains ?? []).filter((d) => !isDomainClosed(d, active!));
  const deadline = active ? applicantDeadline(active.domains ?? [], active, selectedIds) : null;
  const edit = submittedEditAction({
    cycleStatus: active?.currentStatus ?? null,
    applicationStatus: state,
    hasOpenSelectedDomain: openDomains.some((d) => selectedIds.includes(d.domainId)),
    addableDomainNames: [],
  });

  const generalQuestions =
    (application.applicationFormVersion?.questions as unknown as Question[]) ?? [];
  const rawGeneralAnswers = application.answers as Record<string, string>;
  const generalAnswers = await presignAnswers(generalQuestions, rawGeneralAnswers);

  const domains = await Promise.all(
    application.domainApplications.map(async (da: any) => {
      const questions = (da.challengeFormVersion?.questions ?? []) as unknown as Question[];
      const rawAnswers = da.answers as Record<string, string>;
      const answers = await presignAnswers(questions, rawAnswers);
      return {
        id: da.id,
        name: da.domain?.name ?? "Unknown domain",
        questions,
        answers,
        continuedInterest: await loadContinuedInterestView(da),
      };
    }),
  );

  const referenceLabels = await applicationReferenceLabels({
    answers: rawGeneralAnswers,
    generalChallengeVersion: { questions: generalQuestions },
    domainApplications: domains.map((d) => ({
      answers: d.answers,
      challengeVersion: { questions: d.questions },
      continuedInterest: d.continuedInterest,
    })),
  });

  return {
      cycleId: application.applicationCycleId,
      cycleName: application.applicationCycle.name,
      canEdit: edit !== null,
      deadline: deadline?.toISOString() ?? null,
      originalDeadline:
        deadline && deadline.getTime() === active?.closeDate?.getTime()
          ? (active.originalCloseDate?.toISOString() ?? null)
          : null,
      submittedAt: submittedUpdate.createdAt.toISOString(),
      withdrawnAt: withdrawnUpdate?.createdAt.toISOString() ?? null,
      reopened: state === "Draft",
      canWithdraw,
      canReopen: !!active && isOpenStudentsCycle(active),
      generalQuestions,
      generalAnswers,
      domains,
      referenceLabels,
    };
}

export function hasUndecidedDomain(
  domainApplications: { closureReason: string | null; decisions: unknown[] }[],
): boolean {
  return domainApplications.some((da) => !da.closureReason && da.decisions.length === 0);
}

// ─── Action ──────────────────────────────────────────────────────────────────

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const formData = await request.formData();
  const intent = formData.get("intent");

  if (intent !== "withdraw") {
    return Response.json({ error: "Unknown intent" }, { status: 400 });
  }

  // Withdrawal targets the posted cycle, and only while that cycle is active.
  const active = await getActiveCycleById(String(formData.get("cycleId") ?? ""));
  if (!active) {
    return Response.json(
      { error: "This cycle is closed, so you can't withdraw here. Contact the DALI team." },
      { status: 400 },
    );
  }

  const application = await prisma.application.findFirst({
    where: { userId: auth.user.sub, applicationCycleId: active.id },
    include: {
      statusUpdates: { orderBy: { createdAt: "desc" }, take: 1 },
      domainApplications: {
        where: { selected: true },
        select: {
          closureReason: true,
          decisions: { where: { stage: "Released" }, select: { id: true }, take: 1 },
        },
      },
    },
  });

  if (!application) {
    return Response.json({ error: "We couldn't find your application for this cycle." }, { status: 404 });
  }

  const latest = application.statusUpdates[0]?.newStatus;
  if (latest !== "Submitted") {
    return Response.json(
      {
        error:
          latest === "Withdrawn"
            ? "This application is already withdrawn."
            : "Only a submitted application can be withdrawn.",
      },
      { status: 400 },
    );
  }

  if (!hasUndecidedDomain(application.domainApplications)) {
    return Response.json(
      { error: "Every domain on this application has a decision, so there's nothing left to withdraw." },
      { status: 400 },
    );
  }

  await withdrawApplication({
    applicationId: application.id,
    cycleId: active.id,
    userId: auth.user.sub,
    request,
  });

  return Response.json({ ok: true });
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function PortalApplication() {
  const { cycleId, cycleName, canEdit, deadline, originalDeadline, submittedAt, withdrawnAt, reopened, canWithdraw, canReopen, generalQuestions, generalAnswers, domains, referenceLabels } =
    useLoaderData<typeof loader>();

  const isWithdrawn = withdrawnAt !== null;
  const dialog = useDialog();
  const toast = useToast();
  const withdrawFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const submittingWithdraw = withdrawFetcher.state !== "idle";
  const handled = useRef<unknown>(null);
  useEffect(() => {
    const data = withdrawFetcher.data;
    if (withdrawFetcher.state !== "idle" || !data || handled.current === data) return;
    handled.current = data;
    if (data.ok) toast.success("Application withdrawn.");
    else toast.error(data.error ?? "Couldn't withdraw your application. Try again.");
  }, [withdrawFetcher.state, withdrawFetcher.data, toast]);

  async function withdraw() {
    const ok = await dialog.confirm({
      title: "Withdraw your application?",
      description: canReopen
        ? "Your application comes out of review. Until applications close, you can reopen it and submit it again."
        : "Your application comes out of review. To undo this, contact the DALI team.",
      confirmLabel: "Withdraw",
      cancelLabel: "Keep it in review",
      tone: "destructive",
    });
    if (!ok) return;
    const form = new FormData();
    form.set("intent", "withdraw");
    form.set("cycleId", cycleId);
    withdrawFetcher.submit(form, { method: "post" });
  }

  return (
    <div className="flex flex-col gap-6 px-4 py-10 sm:px-6">
      <ApplicationHeader
        cycleId={cycleId}
        cycleName={cycleName}
        tab="answers"
        edit={canEdit ? { label: "Edit application", href: `/portal/apply/${cycleId}` } : null}
      >
        {!reopened && <span>Submitted {formatDeadline(submittedAt)}.</span>}
        {canEdit && deadline && (
          <DeadlineLine lead="You can change it until" closeDate={deadline} originalCloseDate={originalDeadline} />
        )}
      </ApplicationHeader>

      <div className="flex max-w-reading flex-col gap-6">
        {withdrawnAt && (
          <Notice
            action={
              canReopen && (
                <Link to={`/portal/apply/${cycleId}`} className={buttonClasses("secondary", "sm")}>
                  Reopen application
                </Link>
              )
            }
          >
            <span className="font-semibold">You withdrew this application on {formatDeadline(withdrawnAt)}.</span> Your answers stay here for you to read.{" "}
            {canReopen
              ? "If you change your mind, reopen it and submit it again before applications close."
              : "If you change your mind, contact the DALI team."}
          </Notice>
        )}

        {reopened && (
          <Notice
            action={
              canReopen && (
                <Link to={`/portal/apply/${cycleId}`} className={buttonClasses("secondary", "sm")}>
                  Continue application
                </Link>
              )
            }
          >
            {canReopen
              ? "This application isn't in review until you submit it again."
              : "You reopened this application and didn't submit it again, so it wasn't reviewed."}
          </Notice>
        )}

        <AnswerSection title="General" questions={generalQuestions} answers={generalAnswers} referenceLabels={referenceLabels} />
        {domains.map((d) => (
          <AnswerSection
            key={d.id}
            title={d.name}
            questions={d.questions}
            answers={d.answers}
            referenceLabels={referenceLabels}
            continuedInterest={d.continuedInterest}
          />
        ))}

        {!isWithdrawn && canWithdraw && (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-os-card border border-border bg-card px-5 py-5">
            <div className="min-w-0 flex-1 basis-[260px]">
              <h2 className="text-base font-semibold text-foreground">No longer want to be considered?</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Withdrawing takes your application out of review.{" "}
                {canReopen
                  ? "Until applications close, you can reopen it and submit it again."
                  : "To undo it, you'd need to contact the DALI team."}
              </p>
            </div>
            <Button variant="secondary" tone="danger" onClick={() => void withdraw()} pending={submittingWithdraw}>
              Withdraw application
            </Button>
          </section>
        )}
      </div>
    </div>
  );
}

function AnswerSection({
  title,
  questions,
  answers,
  referenceLabels,
  continuedInterest,
}: {
  title: string;
  questions: Question[];
  answers: Record<string, string>;
  referenceLabels: Record<string, string>;
  continuedInterest?: ContinuedInterestView | null;
}) {
  return (
    <section>
      <SectionHeading title={title} className="mb-2" />
      <div className="rounded-os-card border border-border bg-card px-5 py-5">
        <QuestionList questions={questions} answers={answers} referenceLabels={referenceLabels} />
        {continuedInterest && (
          <div className="mt-5 border-t border-border pt-5">
            <SectionHeading level={3} title="Continued interest" className="mb-3" />
            <QuestionList
              questions={continuedInterest.questions}
              answers={continuedInterest.answers}
              referenceLabels={referenceLabels}
             
            />
          </div>
        )}
      </div>
    </section>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ApplicantErrorBoundary error={error} />;
}
