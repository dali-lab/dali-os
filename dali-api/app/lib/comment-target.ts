export type CommentTarget = "doc" | "file";

/** A stored comment whose target still exists as a feature, or null. */
export function liveComment<T extends { targetType: string }>(
  row: T | null,
): (Omit<T, "targetType"> & { targetType: CommentTarget }) | null {
  if (!row || (row.targetType !== "doc" && row.targetType !== "file")) return null;
  return { ...row, targetType: row.targetType };
}
