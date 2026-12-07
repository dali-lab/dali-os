import { useEffect, useState } from "react";

export type Fetched<T> = { status: "loading" } | { status: "error" } | { status: "ready"; data: T };

/** A GET of a JSON resource route, refetched when the URL changes. `null` skips the fetch. */
export function useFetchedJson<T>(url: string | null): Fetched<T> {
  const [state, setState] = useState<{ url: string | null; result: Fetched<T> }>({ url: null, result: { status: "loading" } });
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    fetch(url, { credentials: "include", signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<T>) : Promise.reject(new Error(String(res.status)))))
      .then((data) => setState({ url, result: { status: "ready", data } }))
      .catch((err) => {
        if (!controller.signal.aborted) setState({ url, result: { status: "error" } });
        void err;
      });
    return () => controller.abort();
  }, [url]);
  return url && state.url === url ? state.result : { status: "loading" };
}
