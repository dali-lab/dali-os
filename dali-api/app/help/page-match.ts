export type PageHelpArticle = { slug: string; title: string; paths: string[] };

function matchLength(pattern: string, pathname: string): number {
  if (pattern === "/") return pathname === "/" ? 1 : 0;
  const want = pattern.split("/").filter(Boolean);
  const have = pathname.split("/").filter(Boolean);
  if (want.length > have.length) return 0;
  let length = 0;
  for (let i = 0; i < want.length; i++) {
    if (want[i].startsWith(":")) length += 1;
    else if (want[i] === have[i]) length += want[i].length + 1;
    else return 0;
  }
  return length;
}

/** Every article whose paths match the page, most specific first. */
export function helpArticlesFor<T extends PageHelpArticle>(pathname: string, articles: readonly T[]): T[] {
  const ranked: { article: T; score: number; position: number }[] = [];
  for (const article of articles) {
    let best: { score: number; position: number } | null = null;
    article.paths.forEach((pattern, position) => {
      const score = matchLength(pattern, pathname);
      if (score > 0 && (!best || score > best.score)) best = { score, position };
    });
    if (best) ranked.push({ article, ...(best as { score: number; position: number }) });
  }
  return ranked
    .sort((a, b) => b.score - a.score || a.position - b.position || a.article.paths.length - b.article.paths.length)
    .map((r) => r.article);
}

/** Help and developer pages are already help; they don't get a Help button. */
export function isHelpPage(pathname: string): boolean {
  return /^\/(help|docs)(\/|$)/.test(pathname);
}
