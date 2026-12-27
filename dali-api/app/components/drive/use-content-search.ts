import { useEffect, useState } from "react";
import type { ContentHit } from "~/components/drive/browser-items";

export const CONTENT_SEARCH_DEBOUNCE_MS = 300;

const MIN_QUERY = 2;

/** Matches for a query from the server, fetched after the typing pauses: body matches with their snippets, then titles in any drive (empty snippet), each naming its drive. */
export function useContentSearch(query: string): ContentHit[] {
  const q = query.trim();
  const [hits, setHits] = useState<{ q: string; hits: ContentHit[] }>({ q: "", hits: [] });

  useEffect(() => {
    if (q.length < MIN_QUERY) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q });
      const term = new URLSearchParams(window.location.search).get("term");
      if (term) params.set("term", term);
      fetch(`/api/drive/search?${params}`, { credentials: "include", signal: controller.signal })
        .then((res) => (res.ok ? (res.json() as Promise<{ hits: ContentHit[]; titles?: Array<{ id: string; scopeId: string }> }>) : { hits: [], titles: [] }))
        .then((body) =>
          setHits({ q, hits: [...body.hits, ...(body.titles ?? []).map((t) => ({ id: t.id, snippet: "", scopeId: t.scopeId }))] }),
        )
        .catch(() => {});
    }, CONTENT_SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  return q.length >= MIN_QUERY && hits.q === q ? hits.hits : [];
}
