import { useEffect, useMemo, useRef, useState } from "react";
import { FormFieldList } from "~/forms/components/FormField";
import { useFormPager, FormPagerNav, FormPageHeading } from "~/forms/components/FormPager";
import { useFormProgress } from "~/forms/components/useFormProgress";
import { Button } from "~/components/ui/Button";
import { pruneHiddenAnswers, visiblePages, visibleQuestions } from "~/forms/lib/form-logic";
import { findMissingRequired, validateAnswerFormats } from "~/forms/lib/form-answers";
import type { Question } from "~/types";

export type FillDraft =
  | {
      kind: "local";
      token: string;
      versionId: string;
      versionUpdatedAt: string;
      userId: string | null;
    }
  | { kind: "external"; onChange: (answers: Record<string, string>, pageIndex: number) => void };

export function FormFillBody({
  questions,
  initialAnswers,
  uploadUrl,
  header,
  submitLabel = "Submit",
  submittingLabel = "Submitting…",
  submitting = false,
  serverError = null,
  draft,
  disableFiles = false,
  onSubmit,
}: {
  questions: Question[];
  initialAnswers?: Record<string, string>;
  uploadUrl?: string;
  header?: React.ReactNode;
  submitLabel?: string;
  submittingLabel?: string;
  submitting?: boolean;
  serverError?: string | null;
  draft?: FillDraft;
  disableFiles?: boolean;
  onSubmit: (answers: Record<string, string>) => Promise<string | void> | string | void;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>(initialAnswers ?? {});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pages = useMemo(() => visiblePages(questions, answers), [questions, answers]);
  const pager = useFormPager(pages);
  const { goTo } = pager;

  const local = draft?.kind === "local" ? draft : null;
  const progress = useFormProgress({
    enabled: local !== null,
    token: local?.token ?? "",
    versionId: local?.versionId ?? "",
    versionUpdatedAt: local?.versionUpdatedAt ?? "",
    userId: local?.userId ?? null,
    answers,
    pageIndex: pager.index,
    onRestore: (saved) => {
      setAnswers(saved.answers);
      goTo(saved.pageIndex);
    },
  });

  const external = draft?.kind === "external" ? draft.onChange : null;
  const externalRef = useRef(external);
  externalRef.current = external;
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    externalRef.current?.(answers, pager.index);
  }, [answers, pager.index]);

  function startOver() {
    progress.clear();
    setAnswers(initialAnswers ?? {});
    setError(null);
    pager.reset();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const visible = visibleQuestions(questions, answers);
    const missing = findMissingRequired(visible, (q) => answers[q.key]);
    if (missing.length > 0) {
      setError(`"${missing[0].data.label}" is required.`);
      return;
    }
    const formatErrors = validateAnswerFormats(visible, answers);
    if (formatErrors.length > 0) {
      setError(formatErrors[0].message);
      return;
    }
    setBusy(true);
    try {
      const failure = await onSubmit(pruneHiddenAnswers(questions, answers));
      if (typeof failure === "string") setError(failure);
      else progress.clear();
    } finally {
      setBusy(false);
    }
  }

  const pending = busy || submitting;
  const shownError = error ?? serverError;

  return (
    <>
      {header}

      {shownError && (
        <div
          role="alert"
          className="mt-4 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {shownError}
        </div>
      )}

      {progress.restored && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-os-item bg-os-raised px-3 py-2 text-sm text-muted-foreground border border-os-container">
          <span>Your answers from last time are filled in</span>
          <Button type="button" variant="secondary" size="sm" onClick={startOver}>
            Start over
          </Button>
        </div>
      )}

      <form onSubmit={submit} className="mt-6 flex flex-col gap-5">
        <FormPageHeading page={pager.page} />
        <FormFieldList
          questions={pager.page.questions}
          values={answers}
          onChange={(key, v) => setAnswers((a) => ({ ...a, [key]: v }))}
          uploadUrl={uploadUrl}
          disabled={disableFiles ? (q) => q.type === "file" : undefined}
        />
        <FormPagerNav
          pager={pager}
          getValue={(q) => answers[q.key]}
          onInvalid={(q) => setError(`"${q.data.label}" is required.`)}
          onAdvance={() => setError(null)}
          submitSlot={
            <Button type="submit" variant="primary" size="sm" disabled={pending} className="self-start">
              {pending ? submittingLabel : submitLabel}
            </Button>
          }
        />
      </form>
    </>
  );
}
