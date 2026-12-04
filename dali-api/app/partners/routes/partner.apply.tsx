import { useMemo, useState } from "react";
import { Form, redirect, useLoaderData, useNavigation } from "react-router";
import type { Route } from "./+types/partner.apply";
import { withEvents } from "~/lib/events/emit.server";
import { createFormSubmission } from "~/forms/lib/form-submission.server";
import { logAuditEvent } from "~/lib/audit";
import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import { loadApplicationForm } from "~/partners/lib/application-form.server";
import { validateAnswers } from "~/forms/lib/public-form";
import { notifyFormSubmission } from "~/forms/lib/submission-notify.server";
import { logPartnerActivity } from "~/partners/lib/partner-activity.server";
import { notifyPartners } from "~/partners/lib/partner-notify.server";
import { FormFieldList } from "~/forms/components/FormField";
import {
  useFormPager,
  FormPagerNav,
  FormPageHeading,
} from "~/forms/components/FormPager";
import { visiblePages, visibleQuestions } from "~/forms/lib/form-logic";
import { FormQuestionField } from "~/components/form-builder/QuestionField";
import { DocEditor } from "~/components/doc";
import { isEmptyBlocks } from "~/lib/blocks";
import { findMissingRequired } from "~/forms/lib/form-answers";
import type { Question } from "~/types";
import { sendApplicationReceivedEmail } from "~/partners/lib/partner-emails.server";
import { buttonClasses } from "~/components/ui/Button";

export const meta: Route.MetaFunction = () => [
  { title: "Apply · DALI OS" },
];

export async function loader({ request }: Route.LoaderArgs) {
  await requirePartnerAccount(request);
  const applicationForm = await loadApplicationForm();
  return {
    applicationForm: applicationForm
      ? {
          questions: applicationForm.questions,
          description: applicationForm.description,
          versionUpdatedAt: applicationForm.versionUpdatedAt,
        }
      : null,
  };
}

// Returns the first non-empty answer to a "real" question (skips info,
// pageBreak, file). Arrays are joined with ", ". Falls back to a generic label.
function deriveApplicationTitle(
  questions: Question[],
  answers: Record<string, unknown>,
): string {
  for (const q of questions) {
    if (q.type === "info" || q.type === "pageBreak" || q.type === "file") continue;
    const raw = answers[q.key];
    if (raw === undefined || raw === null) continue;
    const text = Array.isArray(raw)
      ? raw.filter(Boolean).join(", ")
      : String(raw);
    const trimmed = text.trim();
    if (trimmed) return trimmed;
  }
  return "Partner application";
}

export async function action({ request }: Route.ActionArgs) {
  const ctx = await requirePartnerAccount(request);
  const { auth } = ctx;
  const form = await request.formData();

  const applicationForm = await loadApplicationForm(auth.user.sub);
  if (!applicationForm) return { error: "Applications aren't open right now." };

  // Version-fingerprint: if the form was edited between page load and submit,
  // reject so the partner re-reads the new questions.
  const loadedFingerprint = form.get("formVersionUpdatedAt");
  if (
    typeof loadedFingerprint === "string" &&
    loadedFingerprint &&
    loadedFingerprint !== applicationForm.versionUpdatedAt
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

  const bad = await validateAnswers(
    applicationForm.questions,
    formAnswers,
    auth.user.sub,
  );
  if (bad) return { error: bad.error };

  const title = deriveApplicationTitle(applicationForm.questions, formAnswers);

  const application = await withEvents(async (tx) => {
    const submission = await createFormSubmission(tx, {
      data: {
        formId: applicationForm.formId,
        formVersionId: applicationForm.versionId,
        userId: auth.user.sub,
        answers: formAnswers as object,
      },
      select: { id: true },
    });
    const app = await tx.partnerApplication.create({
      data: {
        applicantContactId: ctx.contact.id,
        partnerOrgId: null,
        stage: "New",
        source: "Form",
        title,
        formSubmissionId: submission.id,
      },
      select: { id: true },
    });
    // actorUserId null = partner-originated (the applicant, not a Core member).
    await logPartnerActivity(tx, {
      applicationId: app.id,
      actorUserId: null,
      type: "Created",
      metadata: { source: "Form" },
    });
    return app;
  });

  await logAuditEvent({
    action: "partner.application.submitted",
    userId: auth.user.sub,
    targetId: application.id,
    metadata: { contactId: ctx.contact.id },
    request,
  });
  await notifyFormSubmission({
    formId: applicationForm.formId,
    submitterUserId: auth.user.sub,
  });
  // The Core-side board create path fires the same event (see
  // createPartnerApplication() in partner-application-create.server.ts) —
  // mirrored here so a portal-submitted application notifies Core too.
  await notifyPartners({
    eventType: "partner.inquiry_received",
    title: `New partner opportunity: ${title}`,
    body: ctx.contact.name ? `From ${ctx.contact.name} (${ctx.contact.email})` : ctx.contact.email,
    link: `/core/partners?application=${application.id}`,
  });
  // notifyFormSubmission tells the form's creator. Confirm to the partner too —
  // submitting used to be met with silence until someone triaged them.
  // Best-effort: a failed confirmation must not lose the application.
  try {
    if (ctx.contact.email) {
      await sendApplicationReceivedEmail(
        ctx.contact.email,
        ctx.contact.name,
        application.id,
      );
    }
  } catch (err) {
    console.error("partner application confirmation failed", {
      applicationId: application.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return redirect(`/partner/applications/${application.id}`);
}

export default function PartnerApply({ actionData }: Route.ComponentProps) {
  const { applicationForm } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";
  const [formAnswers, setFormAnswers] = useState<Record<string, string>>({});
  const [clientError, setClientError] = useState<string | null>(null);

  const pages = useMemo(
    () => visiblePages(applicationForm?.questions ?? [], formAnswers),
    [applicationForm, formAnswers],
  );
  const pager = useFormPager(pages);

  const error =
    clientError ??
    (actionData && "error" in actionData ? actionData.error : null);

  function checkRequired(e: React.FormEvent<HTMLFormElement>) {
    const missing = applicationForm
      ? findMissingRequired(visibleQuestions(applicationForm.questions, formAnswers), (q) => formAnswers[q.key])
      : [];
    if (missing.length > 0) {
      e.preventDefault();
      setClientError(`"${missing[0].data.label}" is required.`);
    } else {
      setClientError(null);
    }
  }

  if (!applicationForm) {
    return (
      <div className="max-w-2xl mx-auto">
        <h1 className="font-heading text-4xl font-medium text-foreground mb-2">
          Apply to partner with DALI
        </h1>
        <p className="text-os-grey">
          Applications aren't open right now.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="font-heading text-4xl font-medium text-foreground mb-2">
        Apply to partner with DALI
      </h1>
      <p className="text-os-grey mb-8">
        Submit this application first. Once the lab accepts it, you can draft a
        statement of work together with the DALI team.
      </p>

      {error && (
        <p className="mb-4 text-sm text-destructive bg-destructive/10 rounded-lg px-4 py-3">
          {error}
        </p>
      )}

      <Form method="post" onSubmit={checkRequired} className="flex flex-col gap-6">
        <section className="flex flex-col gap-5">
          {pager.index === 0 && !isEmptyBlocks(applicationForm.description) && (
            <div className="text-sm text-os-grey">
              <DocEditor
                features="notes"
                density="compact"
                editable={false}
                initialContent={applicationForm.description}
              />
            </div>
          )}
          <FormPageHeading page={pager.page} />
          <FormFieldList
            questions={pager.page.questions}
            values={formAnswers}
            onChange={(k, v) => setFormAnswers((a) => ({ ...a, [k]: v }))}
            renderField={(q) => (
              <FormQuestionField
                question={q}
                value={formAnswers[q.key] ?? ""}
                onChange={(v) =>
                  setFormAnswers((a) => ({ ...a, [q.key]: v }))
                }
              />
            )}
          />
          <input
            type="hidden"
            name="formAnswers"
            value={JSON.stringify(formAnswers)}
          />
          <input
            type="hidden"
            name="formVersionUpdatedAt"
            value={applicationForm.versionUpdatedAt}
          />
        </section>

        <FormPagerNav
          pager={pager}
          getValue={(q) => formAnswers[q.key]}
          onInvalid={(q) => setClientError(`"${q.data.label}" is required.`)}
          onAdvance={() => setClientError(null)}
          submitSlot={
            <button
              type="submit"
              disabled={submitting}
              className={buttonClasses("primary")}
            >
              {submitting ? "Submitting…" : "Submit application"}
            </button>
          }
        />
      </Form>
    </div>
  );
}
