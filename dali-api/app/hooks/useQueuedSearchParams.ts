import { useCallback, useEffect, useRef } from "react";
import { useLocation, useSearchParams, type Location, type NavigateOptions } from "react-router";

type Update = URLSearchParams | ((prev: URLSearchParams) => URLSearchParams);

// What the last write at a location asked for. React Router hands every
// functional update the params from the last render, so without this the second
// of two writes in one tick (clear the filters, clear the search) undoes the first.
const queued = new WeakMap<Location, URLSearchParams>();

/** `useSearchParams` whose functional updates build on writes still on their way to the URL. */
export function useQueuedSearchParams(): [URLSearchParams, (next: Update, options?: NavigateOptions) => void] {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const latest = useRef({ location, searchParams, setSearchParams });
  useEffect(() => {
    latest.current = { location, searchParams, setSearchParams };
  });

  const set = useCallback((next: Update, options?: NavigateOptions) => {
    const now = latest.current;
    const base = queued.get(now.location) ?? now.searchParams;
    const params = typeof next === "function" ? next(new URLSearchParams(base)) : next;
    queued.set(now.location, params);
    now.setSearchParams(params, options);
  }, []);

  return [searchParams, set];
}
