import { useCallback, useSyncExternalStore } from "react";

export type CreateRequest = { kind: "epic" | "story"; projectId: string; nonce: number };

let current: CreateRequest | null = null;
let nonce = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function requestCreate(kind: CreateRequest["kind"], projectId: string): void {
  nonce += 1;
  current = { kind, projectId, nonce };
  emit();
}

export function clearCreateRequest(): void {
  if (!current) return;
  current = null;
  emit();
}

export function useCreateRequest(projectId: string): [CreateRequest | null, () => void] {
  const req = useSyncExternalStore(subscribe, () => current, () => null);
  const clear = useCallback(() => clearCreateRequest(), []);
  return [req && req.projectId === projectId ? req : null, clear];
}

export function isPlanShortcut(e: KeyboardEvent): "story" | "epic" | null {
  if (e.defaultPrevented || e.repeat || !e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (key === "s") return "story";
  if (key === "e") return "epic";
  return null;
}

export function previousTermCode(
  terms: readonly { code: string; startsAt: string }[],
  term: { code: string } | null,
): string | null {
  if (!term) return null;
  const sorted = [...terms].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const at = sorted.findIndex((t) => t.code === term.code);
  return at > 0 ? sorted[at - 1]!.code : null;
}
