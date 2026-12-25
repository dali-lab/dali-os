import { LISTS } from "~/lib/page-trails";
import { PageTitle } from "~/components/PageTitle";
import { useEffect, useRef } from "react";
import { redirect, useLoaderData, useFetcher, Link } from "react-router";
import type { Route } from "./+types/portal.application";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getActiveCycleById } from "~/hiring/lib/cycles";
import { presignAnswers } from "~/hiring/lib/presign";
import type { Question } from "~/types";
import { ApplicantErrorBoundary } from "~/components/ApplicantErrorBoundary";
import { Button } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";
import { APPLICATION_TZ, formatInTimeZone } from "~/lib/timezone";
import { useDialog } from "~/components/ui/dialog";
import { QuestionList } from "~/hiring/components/ApplicationAnswers";
import {
  loadContinuedInterestView,
  type ContinuedInterestView,
} from "~/hiring/lib/continued-interest.server";
import { withdrawApplication } from "~/hiring/lib/application-status.server";
import { applicationReferenceLabels } from "~/hiring/lib/application-reference-labels.server";
import { useOsChrome } from "~/components/os-chrome";

export const handle = {
  breadcrumbTrail: [LISTS.portalApplications, { label: "Your application" }],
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
  const submittedUpdate = application?.statusUpdates.find((u: any) => u.newStatus === "Submitted");
  if (!application || !submittedUpdate) return redirect("/portal");

  const latestUpdate = application.statusUpdates[application.statusUpdates.length - 1];
  const isWithdrawn = latestUpdate?.newStatus === "Withdrawn";
  const withdrawnUpdate = isWithdrawn ? latestUpdate : null;
  const active = await getActiveCycleById(application.applicationCycleId);
  const canWithdraw = !!active && !isWithdrawn && hasUndecidedDomain(application.domainApplications);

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
      submittedAt: submittedUpdate.createdAt.toISOString(),
      withdrawnAt: withdrawnUpdate?.createdAt.toISOString() ?? null,
      canWithdraw,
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

export function formatApplicationDay(iso: string): string {
  return formatInTimeZone(iso, APPLICATION_TZ, { year: "numeric", month: "long", day: "numeric" });
}

// ─── Domain section (collapsible) ────────────────────────────────────────────

function DomainSection({
  name,
  questions,
  answers,
  continuedInterest,
  referenceLabels,
}: {
  name: string;
  questions: Question[];
  answers: Record<string, string>;
  continuedInterest: ContinuedInterestView | null;
  referenceLabels: Record<string, string>;
}) {
  return (
    <details className="group rounded-os-card border border-border overflow-hidden">
      <summary className="flex items-center justify-between px-6 py-4 bg-card cursor-pointer list-none select-none">
        <span className="text-base font-bold text-foreground">{name}</span>
        <svg
         className="size-icon-lg text-muted-foreground transition-transform group-open:rotate-180"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </summary>
      <div className="px-6 py-5">
        <QuestionList questions={questions} answers={answers} referenceLabels={referenceLabels} />
        {continuedInterest && (
          <div className="mt-5 border-t border-border pt-5">
            <p className="text-sm font-bold text-foreground mb-4">Continued interest</p>
            <QuestionList
              questions={continuedInterest.questions}
              answers={continuedInterest.answers}
              referenceLabels={referenceLabels}
            />
          </div>
        )}
      </div>
    </details>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function PortalApplication() {
  const chrome = useOsChrome();
  const { cycleId, submittedAt, withdrawnAt, canWithdraw, generalQuestions, generalAnswers, domains, referenceLabels } =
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

  const submittedDate = formatApplicationDay(submittedAt);
  const withdrawnDate = withdrawnAt ? formatApplicationDay(withdrawnAt) : null;

  async function withdraw() {
    const ok = await dialog.confirm({
      title: "Withdraw your application?",
      description:
        "Your application comes out of review. To undo this, you'd need to contact the DALI team.",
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
    <div>
      {/* Header */}
      <div className="bg-card px-6 py-10">
        <div>
          <Link
            to={`/portal/hiring?cycle=${cycleId}`}
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-os-accent-ink transition mb-4"
          >
            <svg className="size-icon" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            Back to portal
          </Link>
          <PageTitle>Your application</PageTitle>
          <p className="text-sm text-muted-foreground mt-1">
            Submitted {submittedDate}. This shows your most recently saved answers.
          </p>
        </div>
      </div>

      {/* Content */}
      <div className="px-6 py-10">
        <div className="space-y-8">
          {/* Withdrawn notice OR withdraw action */}
          {isWithdrawn ? (
            <div
              role="status"
              className="rounded-os-card border border-border bg-muted/30 px-6 py-5 flex items-start gap-3"
            >
              <svg className="size-icon-lg text-muted-foreground mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div>
                <p className="text-sm font-semibold text-foreground">
                  You withdrew this application on {withdrawnDate}.
                </p>
                <p className="text-sm text-muted-foreground mt-1">
                  Your answers are preserved below for reference. If you change your mind, contact the DALI team.
                </p>
              </div>
            </div>
          ) : canWithdraw ? (
            <div className="rounded-os-card border border-border px-6 py-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-foreground">No longer want to be considered?</p>
                <p className="text-sm text-muted-foreground mt-1">
                  Withdrawing removes your application from review. This cannot be undone from the portal.
                </p>
              </div>
              <Button
                variant="secondary"
                className="shrink-0"
                onClick={() => void withdraw()}
                pending={submittingWithdraw}
              >
                Withdraw application
              </Button>
            </div>
          ) : null}

          {/* General questions */}
          <div className="rounded-os-card bg-card px-6 py-5 border border-border">
            <h2 className="text-sm font-bold text-foreground uppercase tracking-wider mb-5">
              General questions
            </h2>
            <QuestionList questions={generalQuestions} answers={generalAnswers} referenceLabels={referenceLabels} />
          </div>

          {/* Domain sections */}
          {domains.length > 0 && (
            <div className="space-y-4">
              <h2 className="text-sm font-bold text-foreground uppercase tracking-wider">
                Domain questions
              </h2>
              {domains.map(d => (
                <DomainSection
                  key={d.id}
                  name={d.name}
                  questions={d.questions}
                  answers={d.answers}
                  continuedInterest={d.continuedInterest}
                  referenceLabels={referenceLabels}
                />
              ))}
            </div>
          )}
        </div>
      </div>

    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ApplicantErrorBoundary error={error} />;
}
