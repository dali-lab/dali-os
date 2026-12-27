export type ClosedReason = "rescinded" | "archived";

export const RESCIND_NOTE_MAX = 300;

export const CLOSED_MESSAGE: Record<ClosedReason, string> = {
  rescinded: "This agreement was withdrawn, so it can't be signed.",
  archived: "This agreement is no longer accepting signatures.",
};

export function isMemberScope(scopeKey: string): boolean {
  return scopeKey === "app" || scopeKey.startsWith("term:");
}

// Archiving closes only member agreements: a reviewer gated on a hiring cycle, or a
// partner holding a sent contract, would otherwise be stuck with nothing to sign.
export function closedReason(binding: {
  scopeKey: string;
  rescindedAt: Date | null;
  document: { archivedAt: Date | null };
}): ClosedReason | null {
  if (binding.rescindedAt) return "rescinded";
  if (binding.document.archivedAt && isMemberScope(binding.scopeKey)) return "archived";
  return null;
}

export function cleanNote(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  return raw.trim().slice(0, RESCIND_NOTE_MAX).trim() || null;
}
