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

export function storyTargetEpic(
  selected: { type: string; id: string } | null,
  epics: readonly { id: string; children: readonly { id: string }[] }[],
  tasks: readonly { id?: string; epicId: string | null; storyId: string | null }[],
): string | null {
  const has = (id: string | null | undefined): id is string => !!id && epics.some((e) => e.id === id);
  if (selected?.type === "epic" && has(selected.id)) return selected.id;
  if (selected?.type === "story") return epics.find((e) => e.children.some((c) => c.id === selected.id))?.id ?? null;
  if (selected?.type === "task") {
    const task = tasks.find((t) => t.id === selected.id);
    if (task && has(task.epicId)) return task.epicId;
    const viaStory = task?.storyId ? epics.find((e) => e.children.some((c) => c.id === task.storyId))?.id : null;
    if (viaStory) return viaStory;
  }
  return epics.length === 1 ? epics[0]!.id : null;
}
