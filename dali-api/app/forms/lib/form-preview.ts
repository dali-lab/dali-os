import { clip, type PreviewQuestion } from "~/drive/lib/card-preview";
import { previewDescription } from "~/drive/lib/note-preview";
import { isLayoutOnly } from "~/forms/lib/form-answers";
import { formatDateShort } from "~/lib/display";
import type { Question } from "~/types";

const MAX_QUESTIONS = 4;
const MAX_OPTIONS = 3;

/** The line under a form's name in a link preview: when it closes, then how it starts. */
export function formPreviewText(description: unknown, closesAt?: Date | null): string {
  const intro = Array.isArray(description) ? previewDescription(description) : null;
  const closes = closesAt && `Open until ${formatDateShort(closesAt)}.`;
  return [closes, intro].filter(Boolean).join(" ") || "Fill out this form for DALI Lab.";
}

/** A form's first questions, leaving out the ones that depend on an earlier answer. */
export function previewQuestions(questions: unknown): PreviewQuestion[] {
  if (!Array.isArray(questions)) return [];
  return (questions as Question[])
    .filter((q) => !isLayoutOnly(q.type) && !q.data?.showIf && typeof q.data?.label === "string" && q.data.label.trim())
    .slice(0, MAX_QUESTIONS)
    .map((q) => {
      const options = (q.type === "radio" || q.type === "checkbox") && Array.isArray(q.data.options) ? q.data.options.slice(0, MAX_OPTIONS) : [];
      return { label: clip(q.data.label), ...(options.length ? { options: options.map((o) => clip(String(o))) } : {}) };
    });
}
