import { SkeletonText } from "~/components/ui/Skeleton";
import { useEffect, useState } from "react";
import { formatDateShort } from "~/lib/display";
import { StatusDot } from "~/projects/progress/PropertyChip";
import { TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";

// Status/assignee/due-date resolution for a taskMention chip (mention.tsx
// renders the chip + hover card via the shared Tooltip primitive, passing
// this module's hook/content builder in). Mirrors MentionHoverCard's
// module-level cache — a document can repeat the same task many times, and
// re-fetching per chip would be needless traffic.
//
// taskId/projectId/label are the only bits stored on the node itself (see
// taskMentionConfig) — status, assignee, and due date are live task state,
// so they're fetched here rather than snapshotted into the document.

export type CardTask = {
  id: string;
  title: string;
  status: TaskStatus;
  assignee: { name: string } | null;
  assignees: { id: string; name: string }[];
  projectName: string;
  projectId?: string;
  projectKind?: string;
  sprintNumber?: number | null;
  offeringName?: string | null;
  dueAt: string | null;
};

const cache = new Map<string, CardTask | null>();
const inflight = new Map<string, Promise<CardTask | null>>();
const listeners = new Map<string, Set<() => void>>();
const readAt = new Map<string, number>();
// BlockNote rebuilds a block on any change to it, so a mount isn't a new view.
const FRESH_MS = 30_000;

function publish(id: string) {
  for (const listener of listeners.get(id) ?? []) listener();
}

async function loadTask(id: string, fresh = false): Promise<CardTask | null> {
  if (!fresh && cache.has(id)) return cache.get(id)!;
  const existing = inflight.get(id);
  if (existing) return existing;

  const p = (async () => {
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(id)}`, {
        credentials: "include",
      });
      if (!res.ok) return null;
      return (await res.json()) as CardTask;
    } catch {
      return null;
    } finally {
      inflight.delete(id);
    }
  })();
  inflight.set(id, p);
  const task = await p;
  cache.set(id, task);
  return task;
}

/** Seeds the cache with a task that was just created, so its block paints
 *  without a loading flash. */
export function primeTaskCard(task: CardTask) {
  cache.set(task.id, task);
  readAt.set(task.id, Date.now());
  publish(task.id);
}

/** Applies an optimistic edit to every block showing this task. Returns the
 *  undo for a failed save. */
export function updateTaskCard(id: string, patch: Partial<CardTask>): () => void {
  const previous = cache.get(id);
  if (!previous) return () => {};
  cache.set(id, { ...previous, ...patch });
  publish(id);
  return () => {
    cache.set(id, previous);
    publish(id);
  };
}

/** Like useTaskMentionCard, for a block that edits the task: re-reads the task
 *  on mount, because the cache outlives the page, and follows later edits. */
export function useFreshTaskCard(taskId: string): CardTask | null | "loading" {
  const [state, setState] = useState<CardTask | null | "loading">(() =>
    cache.has(taskId) ? cache.get(taskId)! : "loading",
  );

  useEffect(() => {
    if (!taskId) {
      setState(null);
      return;
    }
    const sync = () => setState(cache.has(taskId) ? cache.get(taskId)! : "loading");
    const subscribed = listeners.get(taskId) ?? new Set();
    listeners.set(taskId, subscribed);
    subscribed.add(sync);
    sync();
    if (Date.now() - (readAt.get(taskId) ?? 0) > FRESH_MS) {
      readAt.set(taskId, Date.now());
      void loadTask(taskId, true).then(() => publish(taskId));
    }
    return () => {
      subscribed.delete(sync);
    };
  }, [taskId]);

  return state;
}

/** Resolves a task's live card data, lazily (only once a chip for that
 *  taskId actually renders) and cached module-wide so repeat chips — in this
 *  document or another — are instant. Returns "loading" until the first
 *  fetch for `taskId` settles, then the result (null on error/no-access).
 *  Call once per chip — both the status dot and the hover card read off the
 *  same instance so only one fetch fires per chip. */
export function useTaskMentionCard(taskId: string): CardTask | null | "loading" {
  const [state, setState] = useState<CardTask | null | "loading">(() =>
    taskId && cache.has(taskId) ? cache.get(taskId)! : "loading",
  );

  useEffect(() => {
    if (!taskId) {
      setState(null);
      return;
    }
    if (cache.has(taskId)) {
      setState(cache.get(taskId)!);
      return;
    }
    let active = true;
    setState("loading");
    void loadTask(taskId).then((task) => {
      if (active) setState(task);
    });
    return () => {
      active = false;
    };
  }, [taskId]);

  return state;
}

/** The hover card's body, built from whatever useTaskMentionCard currently
 *  has — loading placeholder, the stored label on error/no-access, or the
 *  full status/assignee/due-date panel. */
export function taskMentionHoverContent(task: CardTask | null | "loading", fallbackLabel: string) {
  if (task === "loading") {
    return <SkeletonText lines={2} label="Loading task" className="w-40 py-1" />;
  }
  if (!task) {
    return <span className="font-medium text-foreground">{fallbackLabel}</span>;
  }
  return (
    <span className="flex flex-col gap-1">
      <span className="flex items-center gap-1.5 font-medium text-foreground">
        <StatusDot status={task.status} size="sm" />
        {task.title || fallbackLabel}
      </span>
      <span className="text-muted-foreground">{TASK_STATUS_LABELS[task.status]}</span>
      {task.assignee && (
        <span className="text-muted-foreground">Assigned to {task.assignee.name}</span>
      )}
      {task.dueAt && (
        <span className="text-muted-foreground">Due {formatDateShort(task.dueAt, "UTC")}</span>
      )}
    </span>
  );
}
