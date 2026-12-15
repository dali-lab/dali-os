import { useSubmit, useActionData, useNavigation } from "react-router";
import { FormFillBody } from "~/forms/components/FormFillBody";
import { DocEditor, countWords } from "~/components/doc";
import type { Question } from "~/types";

export function OfferingApplyForm({
  questions,
  description,
  defaultAnswers,
  submitLabel,
  versionUpdatedAt,
}: {
  questions: Question[];
  description: unknown;
  defaultAnswers?: Record<string, string>;
  submitLabel: string;
  versionUpdatedAt?: string;
}) {
  const actionData = useActionData<{ error?: string }>();
  const navigation = useNavigation();
  const submit = useSubmit();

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
