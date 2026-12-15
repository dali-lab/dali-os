import { useEffect, useState } from "react";
import type { StarterIndex } from "../starters";

let pending: Promise<StarterIndex | null> | null = null;

export function loadStarterIndex(fetcher: typeof fetch = (...args) => fetch(...args)): Promise<StarterIndex | null> {
  pending ??= fetcher("/api/ask/starters", { credentials: "include" })
    .then((res) => (res.ok ? (res.json() as Promise<StarterIndex>) : null))
    .catch(() => null)
    .then((index) => {
      if (!index) pending = null;
      return index;
    });
  return pending;
}

export function resetStarterIndexCache() {
  pending = null;
}

export function useStarterIndex(enabled: boolean): StarterIndex | null {
  const [index, setIndex] = useState<StarterIndex | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void loadStarterIndex().then((loaded) => {
      if (live) setIndex(loaded);
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  return index;
}
