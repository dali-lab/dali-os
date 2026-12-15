import { useEffect, useMemo, useState } from "react";
import { helpArticlesFor, isHelpPage, type PageHelpArticle } from "~/help/page-match";

let pending: Promise<PageHelpArticle[] | null> | null = null;

export function loadPageHelpIndex(fetcher: typeof fetch = (...args) => fetch(...args)): Promise<PageHelpArticle[] | null> {
  pending ??= fetcher("/api/help/pages", { credentials: "include" })
    .then((res) => (res.ok ? (res.json() as Promise<{ articles: PageHelpArticle[] }>) : null))
    .then((body) => body?.articles ?? null)
    .catch(() => null)
    .then((articles) => {
      if (!articles) pending = null;
      return articles;
    });
  return pending;
}

export function resetPageHelpIndexCache() {
  pending = null;
}

/** The help articles about a page, most specific first. */
export function usePageHelp(pathname: string): PageHelpArticle[] {
  const [index, setIndex] = useState<PageHelpArticle[] | null>(null);
  useEffect(() => {
    let live = true;
    void loadPageHelpIndex().then((loaded) => {
      if (live) setIndex(loaded);
    });
    return () => {
      live = false;
    };
  }, []);
  return useMemo(() => (index && !isHelpPage(pathname) ? helpArticlesFor(pathname, index) : []), [index, pathname]);
}
