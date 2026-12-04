import type { VisibilityRule } from "./types";

export function keyedBy(keyFields: readonly string[], rule: VisibilityRule): VisibilityRule {
  return Object.assign(rule, { keyFields });
}

export function visibilityCacheKey(rule: string, check: VisibilityRule, row: { entityType: string; entityId: string; actorId: string | null; data: unknown }): string {
  const data = (row.data ?? {}) as Record<string, unknown>;
  const fields = (check.keyFields ?? []).map((f) => JSON.stringify(data[f] ?? null));
  return [rule, row.entityType, row.entityId, row.actorId ?? "", ...fields].join("|");
}
