export const STARTER_QUESTIONS_MIN = 2;
export const STARTER_QUESTIONS_MAX = 3;

export function parseQuestionList(raw: string | undefined): string[] | null {
  if (raw === undefined || !raw.trim()) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return null;
    const questions = value.map((q) => (typeof q === "string" ? q.trim() : ""));
    return questions.every(Boolean) ? questions : null;
  } catch {
    return null;
  }
}
