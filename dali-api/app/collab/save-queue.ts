import type { Hocuspocus } from "@hocuspocus/server";

type Save = () => unknown;
type SaveQueue = Hocuspocus["debouncer"];

export const SAVE_RETRY_DELAYS_MS = [2_000, 5_000, 10_000, 30_000, 60_000, 120_000, 300_000];

/**
 * Stands in for Hocuspocus's own debouncer, which rejects from a timer when a save fails (ending
 * the process) and never saves that document again. A document waiting for a retry counts as
 * debounced, so Hocuspocus keeps it in memory with its unsaved edits.
 */
export function createSaveQueue(retryDelays: readonly number[] = SAVE_RETRY_DELAYS_MS): SaveQueue {
  const waiting = new Map<string, { since: number; timer: ReturnType<typeof setTimeout>; save: Save }>();
  const running = new Map<string, Promise<unknown>>();
  const failures = new Map<string, number>();

  const cancel = (id: string) => {
    clearTimeout(waiting.get(id)?.timer);
    waiting.delete(id);
  };

  const run = async (id: string, save: Save) => {
    cancel(id);
    while (running.has(id)) await running.get(id)!.catch(() => {});
    const saving = Promise.resolve().then(save);
    running.set(id, saving);
    try {
      const result = await saving;
      failures.delete(id);
      return result;
    } catch (err) {
      retryLater(id, save, err);
      throw err;
    } finally {
      running.delete(id);
    }
  };

  const runInBackground = (id: string, save: Save) => run(id, save).catch(() => {});

  const retryLater = (id: string, save: Save, err: unknown) => {
    const failed = failures.get(id) ?? 0;
    const delay = retryDelays[failed];
    if (delay === undefined && !waiting.has(id)) {
      failures.delete(id);
      console.error(`[collab:server] save failed ${failed + 1} times, giving up until the next edit: ${id}`, err);
      return;
    }
    console.error(`[collab:server] save failed, will retry: ${id}`, err);
    if (waiting.has(id)) return;
    failures.set(id, failed + 1);
    waiting.set(id, { since: Infinity, timer: setTimeout(() => void runInBackground(id, save), delay), save });
  };

  return {
    async debounce(id, save, delay, maxDelay) {
      const since = Math.min(waiting.get(id)?.since ?? Infinity, Date.now());
      cancel(id);
      failures.delete(id);
      if (delay === 0) return run(id, save);
      if (Date.now() - since >= maxDelay) return runInBackground(id, save);
      waiting.set(id, { since, timer: setTimeout(() => void runInBackground(id, save), delay), save });
    },
    executeNow(id) {
      const next = waiting.get(id);
      return next && runInBackground(id, next.save);
    },
    isDebounced: (id) => waiting.has(id),
    isCurrentlyExecuting: (id) => running.has(id),
  };
}
