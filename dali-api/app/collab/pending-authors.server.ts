/** User ids that edited each doc since its last version, kept per process. */
const pendingAuthors = new Map<string, Set<string>>();

export function recordAuthor(documentName: string, userId: string | undefined): void {
  if (!userId) return;
  const set = pendingAuthors.get(documentName) ?? new Set<string>();
  set.add(userId);
  pendingAuthors.set(documentName, set);
}

export function recordAuthors(documentName: string, userIds: readonly string[]): void {
  for (const id of userIds) recordAuthor(documentName, id);
}

export function drainAuthors(documentName: string): string[] {
  const set = pendingAuthors.get(documentName);
  pendingAuthors.delete(documentName);
  return set ? [...set] : [];
}

export function forgetAuthor(documentName: string, userId: string): void {
  const set = pendingAuthors.get(documentName);
  set?.delete(userId);
  if (set?.size === 0) pendingAuthors.delete(documentName);
}

export function hasPendingAuthors(documentName: string): boolean {
  return pendingAuthors.has(documentName);
}
