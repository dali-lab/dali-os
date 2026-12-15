import type { Question } from "~/types";
import { FormFillBody } from "~/forms/components/FormFillBody";
import { FormDoneMessage } from "~/forms/components/FormDone";
import { DocEditor } from "~/components/doc";
import { isEmptyBlocks } from "~/lib/blocks";

export type PartnerSurveyFormData = {
  name: string;
  questions: Question[];
  description: unknown;
  confirmationMessage: unknown;
  prefill: Record<string, string>;
  versionUpdatedAt: string;
};

export type SurveySubmission = {
  formAnswers: string;
  formVersionUpdatedAt: string;
  inline: "1";
};

export function PartnerSurveyForm({
  surveyForm,
  submitting,
  serverError,
  done,
  onSubmit,
}: {
  surveyForm: PartnerSurveyFormData;
  submitting: boolean;
  serverError?: string | null;
  done: boolean;
  onSubmit: (submission: SurveySubmission) => void;
}) {
  if (done) {
    return (
      <FormDoneMessage name={surveyForm.name} confirmationMessage={surveyForm.confirmationMessage} />
    );
  }
  return (
    <FormFillBody
      questions={surveyForm.questions}
      initialAnswers={surveyForm.prefill}
      submitting={submitting}
      serverError={serverError}
      submitLabel="Submit feedback"
      onSubmit={(answers) =>
        onSubmit({
          formAnswers: JSON.stringify(answers),
          formVersionUpdatedAt: surveyForm.versionUpdatedAt,
          inline: "1",
        })
      }
      header={
        isEmptyBlocks(surveyForm.description) ? null : (
          <div className="text-sm text-muted-foreground">
            <DocEditor
              features="notes"
              density="compact"
              editable={false}
              initialContent={surveyForm.description}
            />
          </div>
        )
      }
    />
  );
}
