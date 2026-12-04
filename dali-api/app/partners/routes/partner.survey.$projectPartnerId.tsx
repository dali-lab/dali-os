// Post-project survey fill page (specs/partner-crm.md §11), reached from the
// link sendPartnerSurvey emails. Renders the bound PartnerSurveyFormBinding
// form the same way /partner/apply renders the bound application form.

import { Form, redirect, useLoaderData, useNavigation } from "react-router";
import { PartnerSurveyForm } from "~/partners/components/PartnerSurveyForm";
import type { Route } from "./+types/partner.survey.$projectPartnerId";
import { prisma } from "~/lib/db.server";
import { withEvents } from "~/lib/events/emit.server";
import { createFormSubmission } from "~/forms/lib/form-submission.server";
import { requirePartnerOrgAccess } from "~/partners/lib/partner-auth.server";
import { loadSurveyForm } from "~/partners/lib/partner-survey.server";
import { validateAnswers } from "~/forms/lib/public-form";
import { logPartnerActivity } from "~/partners/lib/partner-activity.server";
import { notifyPartners } from "~/partners/lib/partner-notify.server";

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
  await requirePartnerOrgAccess(request, link.partnerOrgId);

  if (link.surveySubmissionId) {
    return { projectName: link.project.name, alreadySubmitted: true, surveyForm: null };
  }

  const surveyForm = await loadSurveyForm();
  return {
    projectName: link.project.name,
    alreadySubmitted: false,
    surveyForm: surveyForm
      ? {
          questions: surveyForm.questions,
          description: surveyForm.description,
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
    return { error: "This form was just updated. Reload and re-submit." };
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

  await withEvents(async (tx) => {
    const submission = await createFormSubmission(tx, {
      data: {
        formId: surveyForm.formId,
        formVersionId: surveyForm.versionId,
        userId: ctx.auth.user.sub,
        answers: formAnswers as object,
      },
      select: { id: true },
    });
    await tx.projectPartner.update({
      where: { id: link.id },
      data: { surveySubmissionId: submission.id },
    });
    // actorUserId null = partner-originated, mirroring the apply flow's Created row.
    await logPartnerActivity(tx, {
      orgId: link.partnerOrgId,
      contactId: ctx.contact.id,
      actorUserId: null,
      type: "SurveyReceived",
      body: link.project.name,
      metadata: { projectPartnerId: link.id },
    });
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
  const submitting = navigation.state === "submitting";
  const serverError = actionData && "error" in actionData ? actionData.error : null;

  if (alreadySubmitted) {
    return (
      <div className="max-w-2xl mx-auto">
        <h1 className="font-heading text-3xl font-bold text-dark-blue mb-2">Thanks for the feedback</h1>
        <p className="text-muted-foreground">
          We already have your answers for {projectName}.
        </p>
      </div>
    );
  }

  if (!surveyForm) {
    return (
      <div className="max-w-2xl mx-auto">
        <h1 className="font-heading text-3xl font-bold text-dark-blue mb-2">How did {projectName} go?</h1>
        <p className="text-muted-foreground">There's no survey to fill out right now.</p>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="font-heading text-3xl font-bold text-dark-blue mb-2">How did {projectName} go?</h1>
      <p className="text-muted-foreground mb-8">
        Your project with the DALI Lab has wrapped up. A few questions to help us improve.
      </p>
      <PartnerSurveyForm
        surveyForm={surveyForm}
        submitting={submitting}
        serverError={serverError}
        renderForm={({ children, ...props }) => (
          <Form method="post" {...props}>
            {children}
          </Form>
        )}
      />
    </div>
  );
}
