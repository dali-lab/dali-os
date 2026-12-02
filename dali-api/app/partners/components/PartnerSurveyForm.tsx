import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import type { Question } from "~/types";
import { FormFieldList } from "~/forms/components/FormField";
import { useFormPager, FormPagerNav, FormPageHeading } from "~/forms/components/FormPager";
import { visiblePages, visibleQuestions } from "~/forms/lib/form-logic";
import { FormQuestionField } from "~/components/form-builder/QuestionField";
import { DocEditor } from "~/components/doc";
import { Button } from "~/components/ui/Button";
import { isEmptyBlocks } from "~/lib/blocks";
import { findMissingRequired } from "~/forms/lib/form-answers";

export type PartnerSurveyFormData = {
  questions: Question[];
  description: unknown;
  versionUpdatedAt: string;
};

type FormShell = (props: {
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  className: string;
  children: ReactNode;
}) => ReactNode;

export function PartnerSurveyForm({
  surveyForm,
  submitting,
  serverError,
  renderForm,
  inline = false,
}: {
  surveyForm: PartnerSurveyFormData;
  submitting: boolean;
  serverError?: string | null;
  renderForm: FormShell;
  /** Asks the survey action to answer in place instead of redirecting to the thank-you page. */
  inline?: boolean;
}) {
  const [formAnswers, setFormAnswers] = useState<Record<string, string>>({});
  const [clientError, setClientError] = useState<string | null>(null);

  const pages = useMemo(() => visiblePages(surveyForm.questions, formAnswers), [surveyForm, formAnswers]);
  const pager = useFormPager(pages);
  const error = clientError ?? serverError;

  function checkRequired(e: FormEvent<HTMLFormElement>) {
    const missing = findMissingRequired(visibleQuestions(surveyForm.questions, formAnswers), (q) => formAnswers[q.key]);
    if (missing.length > 0) {
      e.preventDefault();
      setClientError(`"${missing[0].data.label}" is required.`);
    } else {
      setClientError(null);
    }
  }

  return (
    <>
      {error && <p className="mb-4 rounded-lg bg-os-red/10 px-4 py-3 text-sm text-os-red">{error}</p>}
      {renderForm({
        onSubmit: checkRequired,
        className: "flex flex-col gap-6",
        children: (
          <>
            <section className="flex flex-col gap-5">
              {pager.index === 0 && !isEmptyBlocks(surveyForm.description as never) && (
                <div className="text-sm text-muted-foreground">
                  <DocEditor
                    features="notes"
                    density="compact"
                    editable={false}
                    initialContent={surveyForm.description as never}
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
                    onChange={(v) => setFormAnswers((a) => ({ ...a, [q.key]: v }))}
                  />
                )}
              />
              <input type="hidden" name="formAnswers" value={JSON.stringify(formAnswers)} />
              <input type="hidden" name="formVersionUpdatedAt" value={surveyForm.versionUpdatedAt} />
              {inline && <input type="hidden" name="inline" value="1" />}
            </section>
            <FormPagerNav
              pager={pager}
              getValue={(q) => formAnswers[q.key]}
              onInvalid={(q) => setClientError(`"${q.data.label}" is required.`)}
              onAdvance={() => setClientError(null)}
              submitSlot={
                <Button type="submit" size="md" disabled={submitting}>
                  {submitting ? "Submitting…" : "Submit feedback"}
                </Button>
              }
            />
          </>
        ),
      })}
    </>
  );
}
