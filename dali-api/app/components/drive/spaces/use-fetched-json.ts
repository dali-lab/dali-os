import { useEffect, useState } from "react";

export type Fetched<T> = { status: "loading" } | { status: "error" } | { status: "ready"; data: T };

const LOADING = { status: "loading" } as const;

/** A GET of a JSON resource route, refetched when the URL or `version` changes. A new version keeps the old answer up until the next one lands. `null` skips the fetch. */
export function useVersionedJson<T>(url: string | null, version: number): { fetched: Fetched<T>; refreshing: boolean } {
  const [state, setState] = useState<{ url: string | null; version: number; result: Fetched<T> }>({ url: null, version, result: LOADING });
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    fetch(url, { credentials: "include", signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<T>) : Promise.reject(new Error(String(res.status)))))
      .then((data) => setState({ url, version, result: { status: "ready", data } }))
      .catch(() => {
        if (controller.signal.aborted) return;
        setState((prev) => ({ url, version, result: prev.url === url && prev.result.status === "ready" ? prev.result : { status: "error" } }));
      });
    return () => controller.abort();
  }, [url, version]);
  const current = !!url && state.url === url;
  return { fetched: current ? state.result : LOADING, refreshing: !!url && (!current || state.version !== version) };
}

export function useFetchedJson<T>(url: string | null): Fetched<T> {
  return useVersionedJson<T>(url, 0).fetched;
}
