import type { Question } from "~/types";
import { visibleKeys } from "~/forms/lib/form-logic";

/** A part of the application: the general questions, one domain, or anything else. */
export type ApplyPart = {
  id: string;
  /** Its questions in order, page breaks included. */
  questions: Question[];
};

export type ApplySegment = {
  partId: string;
  /** The part starts here, so its title, picker and intro show. */
  first: boolean;
  title?: string;
  subtitle?: string;
  questions: Question[];
};

export type ApplyPage = { segments: ApplySegment[] };

/** The general form's visible questions either side of the domains. A page break goes with the question after it. */
export function generalPartsWithBreaks(
  formQuestions: Question[],
  answers: Record<string, string>,
): { before: Question[]; after: Question[] } {
  const visible = visibleKeys(formQuestions, answers);
  const before: Question[] = [];
  const after: Question[] = [];
  let breaks: Question[] = [];
  for (const q of formQuestions) {
    if (!visible.has(q.key)) continue;
    if (q.type === "pageBreak") {
      breaks.push(q);
      continue;
    }
    (q.data.afterDomains ? after : before).push(...breaks, q);
    breaks = [];
  }
  return { before, after };
}

function segmentsOf(part: ApplyPart): (ApplySegment & { afterBreak: boolean })[] {
  const segments: (ApplySegment & { afterBreak: boolean })[] = [
    { partId: part.id, first: true, questions: [], afterBreak: false },
  ];
  for (const q of part.questions) {
    if (q.type !== "pageBreak") {
      segments[segments.length - 1].questions.push(q);
      continue;
    }
    segments.push({
      partId: part.id,
      first: false,
      afterBreak: true,
      title: q.data.label?.trim() || undefined,
      subtitle: q.data.description?.trim() || undefined,
      questions: [],
    });
  }
  const filled = segments.filter((s) => s.questions.length > 0);
  const kept = filled.length > 0 ? filled : [segments[0]];
  kept[0].first = true;
  return kept;
}

/**
 * The whole application as pages. It is one page unless the form's author added
 * page breaks; a break starts a new page wherever it falls, except one that
 * opens the very first part, which only titles it.
 */
export function applyPages(parts: ApplyPart[]): ApplyPage[] {
  const pages: ApplyPage[] = [{ segments: [] }];
  for (const part of parts) {
    for (const { afterBreak, ...segment } of segmentsOf(part)) {
      const current = pages[pages.length - 1];
      if (afterBreak && current.segments.length > 0) pages.push({ segments: [segment] });
      else current.segments.push(segment);
    }
  }
  return pages;
}

export function pageOfPart(pages: ApplyPage[], partId: string): number {
  return pages.findIndex((p) => p.segments.some((s) => s.partId === partId));
}

export function pageOfQuestion(pages: ApplyPage[], partId: string, key: string): number {
  const exact = pages.findIndex((p) => p.segments.some((s) => s.partId === partId && s.questions.some((q) => q.key === key)));
  return exact >= 0 ? exact : Math.max(0, pageOfPart(pages, partId));
}
