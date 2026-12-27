import { LISTS, personLabel } from "~/lib/page-trails";
import { Notice } from "~/components/ui/Notice";
import { PageTitle } from "~/components/PageTitle";
import { Link, useLoaderData } from "react-router";
import { applicationReferenceLabels } from "~/hiring/lib/application-reference-labels.server";
import { ArrowLeft } from "lucide-react";
import { useOsChrome } from "~/components/os-chrome";
import { reviewHref } from "~/hiring/lib/review-href";
import { prisma } from "~/lib/db.server";
import { HIRING_APPLICANT_USER_SELECT } from "~/hiring/lib/user-shapes";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { hasCycleAccess } from "~/lib/roles";
import { requirePageSignedOrRedirect } from "~/hiring/lib/confidentiality";
import { presignAnswers } from "~/hiring/lib/presign";
import { applicationBlindLabel, blindApplication } from "~/hiring/lib/anonymization.server";
import { loadBlindView } from "~/hiring/lib/blind-review.server";
import { maskProse } from "~/hiring/lib/blind-answers";
import { applicationState, submittedDomainApplicationFilter } from "~/hiring/lib/application-pipeline-filter";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import { safeParseJsonString } from "~/forms/lib/forms-data";
import { ApplicationViewer } from "~/hiring/components/ApplicationViewer";
import { formatDateShort } from "~/lib/display";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import type { Route } from "./+types/reviewer.application.$id.prior.$priorId";
import type { Question } from "~/types";

// A reviewer's read-only look at the same applicant's earlier, already-decided
// application — surfaced from the "Prior applications" panel on
// reviewer.application.$id. Reviews, scores, decisions and interviews from
// that prior cycle are never loaded here, let alone rendered: this is the
// applicant's submission only. Blind review still applies, keyed to the
// *current* application the reviewer is assigned to review.

const LEADS_ONLY = { interviewPrepNote: null, closureReason: null, closedAt: null };

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const d = data as { application?: { user?: { firstName?: string; lastName?: string } }; currentApplicationId: string; currentDomainId?: string | null };
    return [
      LISTS.hiringWork,
      { label: personLabel(d.application?.user, "Applicant"), to: reviewHref(d.currentApplicationId, d.currentDomainId) },
      { label: "Prior application" },
    ];
  },
};

export const meta: Route.MetaFunction = ({ data }) => {
  const user = (data as { application?: { user?: { firstName?: string; lastName?: string } } } | undefined)
    ?.application?.user;
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim();
  return [{ title: `${name || "Applicant"} · Prior application · DALI OS` }];
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  const current = await prisma.application.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      userId: true,
      applicationCycleId: true,
    },
  });
  if (!current) throw new Response("Not found", { status: 404 });

  if (!(await hasCycleAccess(auth.user.sub, current.applicationCycleId)))
    throw redirectToLogin(request);

  const confRedirect = await requirePageSignedOrRedirect(
    auth.user.sub,
    current.applicationCycleId,
    request,
  );
  if (confRedirect) return confRedirect;

  const prior = await prisma.application.findUnique({
    where: { id: params.priorId },
    include: {
      user: { select: HIRING_APPLICANT_USER_SELECT },
      applicationFormVersion: true,
      applicationCycle: { select: { name: true } },
      statusUpdates: true,
      domainApplications: {
        where: { selected: true, ...submittedDomainApplicationFilter },
        include: {
          challengeFormVersion: {
            select: { questions: true, intro: true, form: { select: { name: true } } },
          },
          domain: true,
        },
      },
    },
  });

  if (
    !prior ||
    prior.userId !== current.userId ||
    prior.id === current.id ||
    applicationState(prior.statusUpdates) === "Draft"
  ) {
    throw new Response("Not found", { status: 404 });
  }

  const reviewerRows = await prisma.cycleReviewer.findMany({
    where: { applicationCycleId: current.applicationCycleId, userId: auth.user.sub },
    select: { domainId: true },
  });
  const blindLabel = await applicationBlindLabel({
    cycleId: current.applicationCycleId,
    applicationId: current.id,
    domainIds: reviewerRows.map((r) => r.domainId),
  });
  const blind = blindLabel
    ? await loadBlindView({ applicantUserId: current.userId, applicationId: current.id, priorId: prior.id })
    : null;
  if (blindLabel) blindApplication(prior, blindLabel);

  // Presign file-type answers and synthesize the viewer's challenge-version
  // shape, exactly as reviewer.application.$id's loader does.
  const formQuestions = (prior.applicationFormVersion?.questions as unknown as Question[]) ?? [];
  const general = blind
    ? blind.answers("general", formQuestions, prior.answers)
    : {
        questions: formQuestions,
        answers: await presignAnswers(formQuestions, prior.answers as Record<string, string>),
      };
  const presignedDomainApplications = await Promise.all(
    prior.domainApplications.map(async (da: any) => {
      const challengeVersion = da.challengeFormVersion
        ? {
            questions: da.challengeFormVersion.questions,
            description: ensureBlocks(safeParseJsonString(da.challengeFormVersion.intro)),
            domain: da.domain ?? { name: "Domain" },
            challenge: { name: da.challengeFormVersion.form?.name ?? "Challenge" },
          }
        : null;
      const questions = (da.challengeFormVersion?.questions ?? []) as Question[];
      if (blind) {
        const shown = blind.answers({ domainApplicationId: da.id }, questions, da.answers);
        return {
          ...da,
          challengeFormVersion: da.challengeFormVersion && { ...da.challengeFormVersion, questions: shown.questions },
          challengeVersion: challengeVersion && { ...challengeVersion, questions: shown.questions },
          answers: shown.answers,
          continuedInterestAnswers: null,
          ...LEADS_ONLY,
        };
      }
      return {
        ...da,
        challengeVersion,
        answers: await presignAnswers(questions, da.answers as Record<string, string>),
        ...LEADS_ONLY,
      };
    }),
  );

  const application = {
    ...prior,
    ...(blind ? { hiringNote: null, statusUpdates: [] } : {}),
    applicationFormVersion: prior.applicationFormVersion && {
      ...prior.applicationFormVersion,
      questions: general.questions,
    },
    answers: general.answers,
    generalChallengeVersion: prior.applicationFormVersion
      ? {
          id: prior.applicationFormVersion.id,
          questions: general.questions,
          description: ensureBlocks(safeParseJsonString(prior.applicationFormVersion.intro)),
        }
      : null,
    domainApplications: presignedDomainApplications,
  };

  const questionLabels: Record<string, string> = {};
  for (const q of general.questions) {
    questionLabels[q.key] = q.data.label;
  }
  for (const da of presignedDomainApplications) {
    const qs = (da.challengeVersion?.questions as unknown as Question[] | undefined) ?? [];
    for (const q of qs) {
      questionLabels[q.key] = q.data.label;
    }
  }

  const submitted = prior.statusUpdates
    .filter((u) => u.newStatus === "Submitted")
    .sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime())[0];

  const referenceLabels = await applicationReferenceLabels(application);

  return {
    application,
    questionLabels,
    referenceLabels: blind ? maskProse(referenceLabels, blind.mask) : referenceLabels,
    currentApplicationId: current.id,
    currentDomainId: new URL(request.url).searchParams.get("domain"),
    priorCycleName: prior.applicationCycle.name,
    submittedAt: submitted?.createdAt ?? null,
    applicationType: prior.applicationType,
    blinded: blindLabel != null,
  };
}

export default function ReviewerPriorApplicationView() {
  const { application, questionLabels, referenceLabels, currentApplicationId, currentDomainId, priorCycleName, submittedAt, applicationType } =
    useLoaderData<typeof loader>();
  const { pageTitle, bodyText, heading } = useOsChrome();
  const tz = useUserTimeZone();

  const name = `${application.user.firstName} ${application.user.lastName}`.trim();

  return (
    <div className="flex flex-col gap-6 pb-12">
      <div className="flex flex-col gap-2">
        <Link
          to={reviewHref(currentApplicationId, currentDomainId)}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-icon" />
          Back to current application
        </Link>
        <div className="flex flex-col gap-1">
          <p className={heading}>Prior application · read-only</p>
          <PageTitle>{name}</PageTitle>
          <p className={bodyText}>
            {priorCycleName}
            {submittedAt ? ` · Submitted ${formatDateShort(submittedAt, tz)}` : ""} · {applicationType}
          </p>
        </div>
      </div>

      <Notice tone="info">
        This is a previous application from {priorCycleName}. Reviews, scores and decisions from
        that cycle aren&apos;t shown.
      </Notice>

      <ApplicationViewer application={application} questionLabels={questionLabels} referenceLabels={referenceLabels} readOnly />
    </div>
  );
}
