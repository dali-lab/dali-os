import { useCallback, useEffect, useRef, useState } from "react";
import { useRevalidator } from "react-router";
import { useToast } from "~/components/ui/toast";

export type SaveMethod = "PATCH" | "POST" | "PUT" | "DELETE";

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
      revalidate();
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

export function toDayIso(day: string): string | null {
  return day ? `${day}T00:00:00.000Z` : null;
}

export function dayOf(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "";
}
