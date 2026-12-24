import { useState } from "react";
import { Form } from "react-router";
import { FormBindingRow } from "~/forms/components/FormBindingRow";
import { Select, type SelectOption } from "~/components/ui/floating";
import { Toggle } from "~/components/ui/Toggle";
import { useOsChrome } from "~/components/os-chrome";
import { buttonClasses } from "~/components/ui/Button";
import { DomainSubRow, SubRowEmpty, SubRowVersion } from "~/hiring/components/cycle-setup/DomainSubRow";
import { Pill } from "~/components/ui/Pill";
import { SetupCard, rowTrigger } from "~/hiring/components/cycle-setup/SetupCard";
import { formatVersionLabel } from "~/lib/formatVersion";
import type { RubricVersionOption } from "~/hiring/lib/lead-cycle-types";

export function BlindReviewToggle({ anonymizeReview }: { anonymizeReview: boolean }) {
  return (
    <SetupCard
      title="Blind review"
    >
      <Form method="post" preventScrollReset>
        <input type="hidden" name="intent" value="set-anonymize-review" />
        <Toggle
          name="anonymizeReview"
          tone="os"
          defaultChecked={anonymizeReview}
          onChange={(e) => e.currentTarget.form?.requestSubmit()}
          className="w-full rounded-os-item bg-os-raised px-4 py-3 border border-os-container"
          label={anonymizeReview ? "On" : "Off"}
          description={anonymizeReview ? "Everyone sees “Applicant N” until their domain releases interviews or closes its first delib." : "Everyone sees real names."}
        />
      </Form>
    </SetupCard>
  );
}

// A form bound to the cycle itself (the general application, the continued
// interest form), through the shared binding row.
export function CycleFormRow({
  form,
  allForms,
  swappable,
  createIntent,
  setIntent,
  title,
  description,
}: {
  form: { id: string; name: string } | null;
  allForms: { id: string; name: string; published: boolean }[];
  swappable: boolean;
  createIntent: string;
  setIntent: string;
  title: string;
  description: string;
}) {
  return (
    <FormBindingRow
      title={title}
      description={description}
      binding={form ? { formId: form.id, published: true, hasVersion: true } : null}
      forms={allForms}
      bindIntent={setIntent}
      clearIntent={setIntent}
      create={{ intent: createIntent, label: "Create form" }}
      locked={swappable ? undefined : "The form can only change while the cycle is a draft."}
      removeDescription="Applicants will have no form to fill in until another is chosen. Submitted answers are kept."
    />
  );
}

// The general application: the form every applicant fills and the rubric
// every application is scored on, as two rows shaped like a domain row (label,
// what's bound, then small actions).
export function GeneralApplicationSection({
  cycleStatus,
  applicationForm,
  allForms,
  currentRubricVersionId,
  rubricVersionOptions,
  rubricLocked,
}: {
  cycleStatus: string;
  applicationForm: { id: string; name: string } | null;
  allForms: { id: string; name: string; published: boolean }[];
  currentRubricVersionId: string | null;
  rubricVersionOptions: RubricVersionOption[];
  rubricLocked: boolean;
}) {
  const os = useOsChrome();
  // Opens on demand only: an auto-open editor under an empty value repeated
  // "Rubric" / "No rubric" twice.
  const [editingRubric, setEditingRubric] = useState(false);

  const rubricVersion = (rv: RubricVersionOption) => ({
    name: rv.rubric?.name ?? "Rubric",
    versionNumber: rv.versionNumber,
    createdAt: rv.createdAt,
    createdBy: rv.createdBy,
  });
  const currentRubric = rubricVersionOptions.find((rv) => rv.id === currentRubricVersionId);
  const small = buttonClasses("secondary", "sm");

  return (
    <SetupCard title="General application">
      {/* Same line anatomy as a domain's Challenge and Rubric lines. */}
      <div className="flex flex-col gap-3 rounded-os-item bg-os-raised p-4 border border-os-container">
        <CycleFormRow
          form={applicationForm}
          allForms={allForms}
          swappable={cycleStatus === "Draft"}
          createIntent="create-application-form"
          setIntent="set-application-form"
          title="Application form"
          description="The questions every applicant answers."
        />
        <DomainSubRow
          label="Rubric"
          value={
            currentRubric ? (
              <SubRowVersion version={rubricVersion(currentRubric)} />
            ) : (
              <SubRowEmpty>None yet</SubRowEmpty>
            )
          }
          action={
            rubricLocked ? (
              <Pill>Locked, reviews started</Pill>
            ) : (
              !editingRubric && (
                <button type="button" onClick={() => setEditingRubric(true)} className={small}>
                  {currentRubric ? "Change" : "Set rubric"}
                </button>
              )
            )
          }
          editor={
            !rubricLocked &&
            editingRubric && (
              <Form
                method="post"
                preventScrollReset
                className="flex flex-wrap items-center gap-2"
                onSubmit={() => setEditingRubric(false)}
              >
                <input type="hidden" name="intent" value="set-general-rubric" />
                <div className="min-w-[14rem] flex-1">
                  <Select
                    name="rubricVersionId"
                    ariaLabel="General application rubric"
                    defaultValue={currentRubricVersionId ?? ""}
                    placeholder="Pick a rubric"
                    options={[
                      { value: "", label: "No rubric" },
                      ...rubricVersionOptions.map((rv): SelectOption => ({ value: rv.id, label: formatVersionLabel(rubricVersion(rv)) })),
                    ]}
                    buttonClassName={rowTrigger(os.formTrigger)}
                  />
                </div>
                <button type="submit" className={buttonClasses("primary", "sm")}>
                  Save
                </button>
                <button type="button" onClick={() => setEditingRubric(false)} className={small}>
                  Cancel
                </button>
              </Form>
            )
          }
        />
      </div>
    </SetupCard>
  );
}
