import type { ReactNode } from "react";
import { Link, useFetcher } from "react-router";
import { FormBindingRow } from "~/forms/components/FormBindingRow";
import { NavSection, SectionNavLayout } from "~/hiring/components/cycle-setup/SectionNav";
import { SectionHeading } from "~/components/SectionHeading";
import { Select } from "~/components/ui/floating";
import { SaveBar } from "~/components/ui/SaveBar";
import { useFormDirty } from "~/hooks/useFormDirty";
import { CertificateFields, DetailsFields, SignUpFields } from "~/education/components/OfferingFields";
import { DECISION_EMAIL_SLOTS, decisionSlot } from "~/education/lib/education-emails";
import type { ManageOfferingData } from "~/education/lib/manage-offering.server";
import { isMultiSession, issuesCertificates } from "~/education/lib/offering-type";

const FEEDBACK_SLOTS = [
  { slot: "session-feedback", label: "After each session", description: "Sent to everyone marked present." },
  { slot: "instructor-exit", label: "For instructors, at the end", description: "Sent when the course closes out." },
] as const;

const EMAIL_LABELS = { Approved: "Accepted", Waitlisted: "Waitlisted", Rejected: "Rejected", Withdrawn: "Withdrawn" } as const;

function Card({ id, title, link, children }: { id: string; title: string; link?: { label: string; to: string }; children: ReactNode }) {
  return (
    <NavSection id={id} title={title}>
      <div className="flex flex-col gap-4 rounded-os-card border border-border bg-card p-5">
        <SectionHeading title={title} link={link} />
        {children}
      </div>
    </NavSection>
  );
}

export function SettingsTab({ data }: { data: ManageOfferingData }) {
  const { offering, isCore, educationEmails, questionCount, certificateTemplates, certificateBinding, feedbackBindings, bindableForms } = data;
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const saving = fetcher.state !== "idle";
  const { dirty, changed, discard, error, formRef, formKey } = useFormDirty({
    saving,
    error: fetcher.state === "idle" ? (fetcher.data?.error ?? null) : null,
  });
  const certificates = issuesCertificates(offering.type);

  return (
    <div className="flex flex-col gap-6">
      <SectionNavLayout label="Course settings" side="right">
        <fetcher.Form method="post" ref={formRef} key={formKey} tabIndex={-1} className="flex flex-col gap-6 outline-none">
          <input type="hidden" name="intent" value="save-course-settings" />
          <Card id="details" title="Details">
            <DetailsFields values={offering} typeLocked />
          </Card>
          <Card id="sign-up" title="Sign-up">
            <SignUpFields values={offering} reviewed={offering.requiresReview} />
            {offering.applicationFormId && (
              <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
                <div>
                  <p className="text-sm font-medium text-foreground">Application form</p>
                  <p className="text-xs text-muted-foreground">
                    {questionCount === null ? "Being set up" : `${questionCount} ${questionCount === 1 ? "question" : "questions"}`}
                  </p>
                </div>
                <Link to={`/forms/edit/${offering.applicationFormId}`} className="text-sm font-semibold text-os-accent-ink hover:underline">
                  Open form
                </Link>
              </div>
            )}
          </Card>
          {certificates && (
            <Card
              id="certificate"
              title="Certificate"
              link={isCore ? { label: "Certificate templates", to: "/education/certificate-templates" } : undefined}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                {isMultiSession(offering.type) && <CertificateFields values={offering} />}
                {isCore && (
                  <div>
                    <span className="os-field-label">Template</span>
                    <span className="mt-1.5 block">
                      <Select
                        name="templateId"
                        ariaLabel="Template"
                        defaultValue={certificateBinding ?? ""}
                        options={[
                          { value: "", label: "Lab default" },
                          ...certificateTemplates.map((t) => ({ value: t.id, label: t.isDefault ? `${t.name} (lab default)` : t.name })),
                        ]}
                        buttonClassName="w-full"
                      />
                    </span>
                  </div>
                )}
              </div>
            </Card>
          )}
        </fetcher.Form>

        {isCore && (
          <Card id="emails" title="Decision emails" link={{ label: "Edit in Communications", to: "/core/communications/email" }}>
            <p className="-mt-2 text-sm text-muted-foreground">Every course sends the same four emails.</p>
            <ul className="-mx-5 -mb-5 border-t border-border">
              {DECISION_EMAIL_SLOTS.map((slot) => {
                const email = educationEmails[decisionSlot(slot.status)];
                return (
                  <li key={slot.status} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-border px-5 py-3 text-sm last:border-0">
                    <span className="font-medium text-foreground">{EMAIL_LABELS[slot.status]}</span>
                    <span className="min-w-0 truncate text-muted-foreground">{email ? email.subject : "Not written, so nothing sends"}</span>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}

        <Card id="feedback" title="Feedback">
          {FEEDBACK_SLOTS.map(({ slot, label, description }) => {
            const formId = feedbackBindings.find((b) => b.slot === slot)?.formId;
            const bound = bindableForms.find((f) => f.id === formId);
            return (
              <FormBindingRow
                key={slot}
                title={label}
                description={description}
                binding={formId ? { formId, published: bound?.published ?? false, hasVersion: true } : null}
                forms={bindableForms}
                bindIntent="set-form-binding"
                clearIntent="set-form-binding"
                fields={{ slot }}
                removeDescription="Nobody gets this form until you pick another. Answers people already sent are kept."
                unpublishedNote={bound && !bound.published ? "Publish the form so people can fill it in." : undefined}
              />
            );
          })}
        </Card>
      </SectionNavLayout>
      <div className="max-w-reading">
        <SaveBar
          dirty={dirty}
          changed={changed}
          saving={saving}
          error={error}
          onDiscard={discard}
          onSave={() => formRef.current?.requestSubmit()}
        />
      </div>
    </div>
  );
}
