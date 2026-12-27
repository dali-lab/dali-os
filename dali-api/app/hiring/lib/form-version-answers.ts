import type { Question } from "~/types";

export function answersForQuestions(answers: unknown, questions: Question[]): Record<string, unknown> {
  if (!answers || typeof answers !== "object") return {};
  const keys = new Set(questions.map((q) => q.key));
  return Object.fromEntries(Object.entries(answers as Record<string, unknown>).filter(([key]) => keys.has(key)));
}
