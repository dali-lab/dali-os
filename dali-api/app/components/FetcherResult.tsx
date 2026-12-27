import { useEffect, useRef } from "react";
import { useFetcher } from "react-router";

/** Hears a keyed fetcher's answer from a part of the page that outlives the one that sent it. Mount it when sending. */
export function FetcherResult<T>({ fetcherKey, onResult }: { fetcherKey: string; onResult: (result: T) => void }) {
  const fetcher = useFetcher({ key: fetcherKey });
  const data = fetcher.data as T | undefined;
  const heard = useRef<T | undefined>(undefined);
  useEffect(() => {
    if (fetcher.state !== "idle" || data === undefined || data === heard.current) return;
    heard.current = data;
    onResult(data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, data]);
  return null;
}
