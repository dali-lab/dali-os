import type { Question } from "~/types";
import { resolveReferenceOptions, type ReferenceOption } from "./reference-sources";
import { normalizeExcludedIds } from "./reference-sources.shared";

export function resolveQuestionReferenceOptions(
  q: Pick<Question, "data">,
  userId?: string | null,
): Promise<ReferenceOption[]> {
  const excludeIds = normalizeExcludedIds(q.data.referenceExcludedProjectIds);
  return resolveReferenceOptions(q.data.referenceSource, {
    userId,
    termId: q.data.referenceTermId,
    ...(excludeIds.length > 0 ? { excludeIds } : {}),
  });
}
