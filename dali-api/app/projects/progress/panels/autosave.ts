import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import { useRevalidator } from "react-router";
import { useToast } from "~/components/ui/toast";

export type SaveMethod = "GET" | "PATCH" | "POST" | "PUT" | "DELETE";

export async function sendJson(
  url: string,
  method: SaveMethod,
  body?: unknown,
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, {
      method,
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: (data as { error?: string }).error ?? `Request failed: ${res.status}` };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Could not reach the server." };
  }
}

export function useSave() {
  const toast = useToast();
  const { revalidate } = useRevalidator();
  return useCallback(
    async (url: string, method: SaveMethod, body?: unknown): Promise<boolean> => {
      const result = await sendJson(url, method, body);
      if (!result.ok) {
        toast.error(result.error);
        return false;
      }
      await revalidate();
      return true;
    },
    [toast, revalidate],
  );
}

export function useDraft<T>(source: T, key: string = JSON.stringify(source)) {
  const [draft, setDraft] = useState<T>(source);
  const seen = useRef(key);
  useEffect(() => {
    if (seen.current !== key) {
      seen.current = key;
      setDraft(source);
    }
  }, [key, source]);
  return [draft, setDraft] as const;
}

/** A pick that saves at once, one save at a time so they reach the server in order; the latest value goes next. Reloads wait for its last save, and a refused save puts the stored value back. */
export function useSavedDraft<T>(source: T) {
  const key = JSON.stringify(source);
  const [draft, setDraft] = useState<T>(source);
  const [settled, setSettled] = useState(0);
  const seen = useRef(key);
  const saves = useRef<{ running: boolean; next: (() => Promise<boolean>) | null; refused: boolean }>({ running: false, next: null, refused: false });
  useEffect(() => {
    const s = saves.current;
    if (s.running || (seen.current === key && !s.refused)) return;
    seen.current = key;
    s.refused = false;
    setDraft(source);
  }, [key, source, settled]);
  const commit = useCallback((next: T, save: () => Promise<boolean>) => {
    const s = saves.current;
    s.next = save;
    s.refused = false;
    setDraft(next);
    if (s.running) return;
    s.running = true;
    void (async () => {
      let saved = true;
      while (s.next) {
        const send = s.next;
        s.next = null;
        saved = await send().catch(() => false);
      }
      s.running = false;
      s.refused = !saved;
      // The router renders reloaded data in a transition, so this lands with it and not before.
      startTransition(() => setSettled((n) => n + 1));
    })();
  }, []);
  return [draft, commit] as const;
}

export function toDayIso(day: string): string | null {
  return day ? `${day}T00:00:00.000Z` : null;
}

export function dayOf(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "";
}
