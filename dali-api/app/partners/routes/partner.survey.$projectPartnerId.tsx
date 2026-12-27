import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { buttonClasses } from "~/components/ui/Button";
// Post-project survey fill page (specs/partner-crm.md §11), reached from the
// link sendPartnerSurvey emails. Renders the bound PartnerSurveyFormBinding
// form the same way /partner/apply renders the bound application form.

import { LISTS } from "~/lib/page-trails";
import { PageTitle } from "~/components/PageTitle";
import { redirect, useLoaderData, useNavigation, useSubmit, Link } from "react-router";
import { STALE_FORM_ERROR } from "~/forms/lib/form-errors";
import { PartnerSurveyForm } from "~/partners/components/PartnerSurveyForm";
import type { Route } from "./+types/partner.survey.$projectPartnerId";
import { prisma } from "~/lib/db.server";
import { requirePartnerOrgAccess } from "~/partners/lib/partner-auth.server";
import { loadSurveyForm } from "~/partners/lib/partner-survey.server";
import { validateAnswers } from "~/forms/lib/public-form";
import { recordSurveyResponse } from "~/partners/lib/partner-survey-response.server";
import { notifyPartners } from "~/partners/lib/partner-notify.server";

export const handle = {
  breadcrumbTrail: (data: unknown) => [LISTS.partnerHome, { label: `${(data as { projectName?: string }).projectName ?? "Project"} survey` }],
};

export const meta: Route.MetaFunction = () => [{ title: "Project survey · DALI OS" }];

export async function loader({ request, params }: Route.LoaderArgs) {
  const link = await prisma.projectPartner.findUnique({
    where: { id: params.projectPartnerId },
    select: {
      id: true,
      surveySubmissionId: true,
      partnerOrgId: true,
      project: { select: { name: true } },
    },
  });
  if (!link) throw new Response("Not found", { status: 404 });
  const ctx = await requirePartnerOrgAccess(request, link.partnerOrgId);

  if (link.surveySubmissionId) {
    return { projectName: link.project.name, alreadySubmitted: true, surveyForm: null };
  }

  const surveyForm = await loadSurveyForm(ctx.auth.user.sub);
  return {
    projectName: link.project.name,
    alreadySubmitted: false,
    surveyForm: surveyForm
      ? {
          name: surveyForm.name,
          questions: surveyForm.questions,
          description: surveyForm.description,
          confirmationMessage: surveyForm.confirmationMessage,
          prefill: surveyForm.prefill,
          versionUpdatedAt: surveyForm.versionUpdatedAt,
        }
      : null,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const link = await prisma.projectPartner.findUnique({
    where: { id: params.projectPartnerId },
    select: { id: true, surveySubmissionId: true, partnerOrgId: true, project: { select: { name: true } } },
  });
  if (!link) throw new Response("Not found", { status: 404 });
  const ctx = await requirePartnerOrgAccess(request, link.partnerOrgId);
  if (link.surveySubmissionId) return { error: "This survey was already submitted." };

  const form = await request.formData();
  const surveyForm = await loadSurveyForm(ctx.auth.user.sub);
  if (!surveyForm) return { error: "There's no survey to fill out right now." };

  const loadedFingerprint = form.get("formVersionUpdatedAt");
  if (
    typeof loadedFingerprint === "string" &&
    loadedFingerprint &&
    loadedFingerprint !== surveyForm.versionUpdatedAt
  ) {
    return { error: STALE_FORM_ERROR };
  }

  let formAnswers: Record<string, unknown> = {};
  const rawAnswers = form.get("formAnswers");
  if (typeof rawAnswers === "string" && rawAnswers) {
    try {
      const parsed: unknown = JSON.parse(rawAnswers);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        formAnswers = parsed as Record<string, unknown>;
      }
    } catch {
      // Unparseable answers fall through to validation below.
    }
  }

  const bad = await validateAnswers(surveyForm.questions, formAnswers, ctx.auth.user.sub);
  if (bad) return { error: bad.error };

  await recordSurveyResponse({
    link: { id: link.id, partnerOrgId: link.partnerOrgId, projectName: link.project.name },
    survey: { formId: surveyForm.formId, versionId: surveyForm.versionId },
    answers: formAnswers,
    userId: ctx.auth.user.sub,
    contactId: ctx.contact.id,
    request,
  });

  await notifyPartners({
    eventType: "partner.survey_received",
    title: "Post-project survey received",
    body: link.project.name,
    link: `/core/partners/orgs/${link.partnerOrgId}`,
    dedupKey: `partner.survey.received:${link.id}`,
  });

  if (form.get("inline") === "1") return { ok: true };
  return redirect(`/partner/survey/${link.id}`);
}

export default function PartnerSurvey({ actionData }: Route.ComponentProps) {
  const { projectName, alreadySubmitted, surveyForm } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const submit = useSubmit();
  const submitting = navigation.state === "submitting";
  const serverError = actionData && "error" in actionData ? actionData.error : null;

  if (alreadySubmitted) {
    return (
      <div className="max-w-reading">
        <PageTitle className="mb-2">Thanks for the feedback</PageTitle>
        <p className="text-muted-foreground">
          We already have your answers for {projectName}.
        </p>
      </div>
    );
  }

  if (!surveyForm) {
    return (
      <div className="max-w-reading">
        <PageTitle className="mb-2">How did {projectName} go?</PageTitle>
        <EmptyState
          art="checkboxes"
          title="No survey to fill out"
          className="py-16"
          actions={
            <Link to="/partner" className={buttonClasses("secondary")}>
              Go to Home
            </Link>
          }
        >
          When the lab sends you a survey, it shows up here.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="max-w-reading">
      <PageTitle className="mb-2">How did {projectName} go?</PageTitle>
      <p className="text-muted-foreground mb-8">
        Your project with the DALI Lab has wrapped up. A few questions to help us improve.
      </p>
      <PartnerSurveyForm
        surveyForm={surveyForm}
        submitting={submitting}
        serverError={serverError}
        done={actionData !== undefined && "ok" in actionData}
        onSubmit={(submission) => submit(submission, { method: "post" })}
      />
    </div>
  );
}
