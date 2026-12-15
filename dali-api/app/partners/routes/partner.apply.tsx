import { Link, useLoaderData, useNavigation, useSubmit } from "react-router";
import type { Route } from "./+types/partner.apply";
import { withEvents } from "~/lib/events/emit.server";
import { insertPartnerApplication } from "~/partners/lib/partner-application-create.server";
import { createFormSubmission } from "~/forms/lib/form-submission.server";
import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import { loadApplicationForm } from "~/partners/lib/application-form.server";
import { validateAnswers } from "~/forms/lib/public-form";
import { notifyFormSubmission } from "~/forms/lib/submission-notify.server";
import { logPartnerActivity } from "~/partners/lib/partner-activity.server";
import { notifyPartners } from "~/partners/lib/partner-notify.server";
import { FormFillBody } from "~/forms/components/FormFillBody";
import { FormDoneMessage } from "~/forms/components/FormDone";
import { DocEditor } from "~/components/doc";
import { isEmptyBlocks } from "~/lib/blocks";
import type { Question } from "~/types";
import { sendApplicationReceivedEmail } from "~/partners/lib/partner-emails.server";
import { buttonClasses } from "~/components/ui/Button";
import { STALE_FORM_ERROR } from "~/forms/lib/form-errors";

export const meta: Route.MetaFunction = () => [
  { title: "Apply · DALI OS" },
];

export async function loader({ request }: Route.LoaderArgs) {
  const { auth } = await requirePartnerAccount(request);
  const applicationForm = await loadApplicationForm(auth.user.sub);
  return {
    applicationForm: applicationForm
      ? {
          name: applicationForm.name,
          questions: applicationForm.questions,
          description: applicationForm.description,
          confirmationMessage: applicationForm.confirmationMessage,
          prefill: applicationForm.prefill,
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
    }, request);
    const app = await insertPartnerApplication(
      tx,
      {
        applicantContactId: ctx.contact.id,
        partnerOrgId: null,
        stage: "New",
        source: "Form",
        title,
        formSubmissionId: submission.id,
      },
      { actorUserId: auth.user.sub, request },
    );
    // actorUserId null = partner-originated (the applicant, not a Core member).
    await logPartnerActivity(tx, {
      applicationId: app.id,
      actorUserId: null,
      type: "Created",
      metadata: { source: "Form" },
    });
    return app;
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

  return { submitted: { applicationId: application.id } };
}

export default function PartnerApply({ actionData }: Route.ComponentProps) {
  const { applicationForm } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const submit = useSubmit();

  const heading = (
    <h1 className="font-heading text-3xl font-bold text-foreground mb-2">
      Apply to partner with DALI
    </h1>
  );

  if (!applicationForm) {
    return (
      <div className="max-w-2xl mx-auto">
        {heading}
        <p className="text-muted-foreground">Applications aren't open right now.</p>
      </div>
    );
  }

  if (actionData && "submitted" in actionData) {
    return (
      <div className="max-w-2xl mx-auto">
        <FormDoneMessage
          name={applicationForm.name}
          confirmationMessage={applicationForm.confirmationMessage}
        />
        <Link
          to={`/partner/applications/${actionData.submitted.applicationId}`}
          className={buttonClasses("primary", "sm", "mt-6")}
        >
          View application
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      {heading}
      <p className="text-muted-foreground mb-8">
        Submit this application first. Once the lab accepts it, you can draft a
        statement of work together with the DALI team.
      </p>
      <FormFillBody
        questions={applicationForm.questions}
        initialAnswers={applicationForm.prefill}
        submitting={navigation.state === "submitting"}
        submitLabel="Submit application"
        serverError={actionData && "error" in actionData ? actionData.error : null}
        onSubmit={(answers) =>
          submit(
            {
              formAnswers: JSON.stringify(answers),
              formVersionUpdatedAt: applicationForm.versionUpdatedAt,
            },
            { method: "post" },
          )
        }
        header={
          isEmptyBlocks(applicationForm.description) ? null : (
            <div className="text-sm text-muted-foreground">
              <DocEditor
                features="notes"
                density="compact"
                editable={false}
                initialContent={applicationForm.description}
              />
            </div>
          )
        }
      />
    </div>
  );
}
