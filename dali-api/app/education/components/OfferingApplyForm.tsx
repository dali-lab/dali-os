import { Link, useSubmit, useActionData, useNavigation } from "react-router";
import { FormFillBody } from "~/forms/components/FormFillBody";
import { FormDoneMessage } from "~/forms/components/FormDone";
import { DocEditor, countWords } from "~/components/doc";
import { buttonClasses } from "~/components/ui/Button";
import type { Question } from "~/types";

export function OfferingApplyForm({
  questions,
  description,
  defaultAnswers,
  submitLabel,
  versionUpdatedAt,
  formName,
  confirmationMessage,
  backHref,
}: {
  questions: Question[];
  description: unknown;
  defaultAnswers?: Record<string, string>;
  submitLabel: string;
  versionUpdatedAt?: string;
  formName: string;
  confirmationMessage?: unknown;
  backHref: string;
}) {
  const actionData = useActionData<{ error?: string; ok?: boolean }>();
  const navigation = useNavigation();
  const submit = useSubmit();

  if (actionData?.ok) {
    return (
      <div>
        <FormDoneMessage name={formName} confirmationMessage={confirmationMessage} />
        <Link to={backHref} className={buttonClasses("primary", "sm", "mt-6")}>
          Back to offering
        </Link>
      </div>
    );
  }

  return (
    <FormFillBody
      questions={questions}
      initialAnswers={defaultAnswers}
      submitting={navigation.state !== "idle"}
      submitLabel={submitLabel}
      serverError={actionData?.error ?? null}
      onSubmit={(answers) => {
        const fd = new FormData();
        fd.set("answers", JSON.stringify(answers));
        if (versionUpdatedAt) fd.set("versionUpdatedAt", versionUpdatedAt);
        submit(fd, { method: "post" });
      }}
      header={
        countWords(description) > 0 ? (
          <div className="text-sm text-muted-foreground">
            <DocEditor features="notes" editable={false} initialContent={description} />
          </div>
        ) : null
      }
    />
  );
}
