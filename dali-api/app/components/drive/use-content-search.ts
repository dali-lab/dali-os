import { useEffect, useState } from "react";
import type { ContentHit } from "~/components/drive/browser-items";

export const CONTENT_SEARCH_DEBOUNCE_MS = 300;

const MIN_QUERY = 2;

/** Body matches for a query from the server's search index, fetched after the typing pauses. */
export function useContentSearch(query: string): ContentHit[] {
  const q = query.trim();
  const [hits, setHits] = useState<{ q: string; hits: ContentHit[] }>({ q: "", hits: [] });

  useEffect(() => {
    if (q.length < MIN_QUERY) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/drive/search?q=${encodeURIComponent(q)}`, { credentials: "include", signal: controller.signal })
        .then((res) => (res.ok ? (res.json() as Promise<{ hits: ContentHit[] }>) : { hits: [] }))
        .then((body) => setHits({ q, hits: body.hits }))
        .catch(() => {});
    }, CONTENT_SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  return q.length >= MIN_QUERY && hits.q === q ? hits.hits : [];
}
