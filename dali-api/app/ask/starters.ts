import { STARTER_QUESTIONS_MAX } from "~/lib/starter-questions";

export type StarterAudience = "member" | "core" | "alumni" | "new";

export type StarterArticle = { slug: string; title: string; paths: string[]; questions: string[] };
export type StarterDoc = { slug: string; title: string; questions: string[] };
export type StarterIndex = { audience: StarterAudience; articles: StarterArticle[]; docs: StarterDoc[] };

export type AskPage = { path: string; articleSlug?: string; title?: string };

export type Starters = {
  page: AskPage | null;
  reading: string | null;
  topic: string | null;
  questions: string[];
  also: string | null;
};

export const FALLBACK_STARTERS: Record<StarterAudience, { questions: string[]; also: string }> = {
  member: {
    questions: [
      "What am I on the hook for this week?",
      "What did we decide in my last meeting?",
      "Is a room free this afternoon?",
    ],
    also: "What's on my calendar tomorrow?",
  },
  new: {
    questions: [
      "How do I get started in DALI OS?",
      "How does staffing work for new members?",
      "How do I log my hours?",
    ],
    also: "What meetings do I have this week?",
  },
  core: {
    questions: [
      "Where are we in the current hiring cycle?",
      "Which members still need to be placed on a project?",
      "Which partner applications are waiting on a decision?",
    ],
    also: "What am I on the hook for this week?",
  },
  alumni: {
    questions: [
      "What can I do as an alum?",
      "Where can I find alumni events?",
      "How do I update what I'm open to?",
    ],
    also: "How do I find other alumni?",
  },
};

const TOPIC_OVERRIDES: Record<string, string> = {
  "ai-assistants": "connecting an AI assistant",
  "form-prefill": "prefilled form answers",
  "refer-a-partner": "referring a partner",
};

const KEEP_CAPITAL = new Set(["Core", "Ask", "DALI"]);

export function topicLabel(slug: string, title: string): string {
  const override = TOPIC_OVERRIDES[slug];
  if (override) return override;
  const adding = /^Add (an? .+)$/.exec(title);
  if (adding) return `adding ${adding[1]}`;
  const first = title.split(/\s+/)[0] ?? "";
  if (KEEP_CAPITAL.has(first) || /[A-Z]/.test(first.slice(1))) return title;
  return title.charAt(0).toLowerCase() + title.slice(1);
}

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

export function bestArticleFor(pathname: string, articles: StarterArticle[]): StarterArticle | null {
  let best: { article: StarterArticle; score: number; position: number } | null = null;
  for (const article of articles) {
    if (article.questions.length === 0) continue;
    article.paths.forEach((pattern, position) => {
      const score = matchLength(pattern, pathname);
      if (score === 0) return;
      const better =
        !best ||
        score > best.score ||
        (score === best.score && (position < best.position || (position === best.position && article.paths.length < best.article.paths.length)));
      if (better) best = { article, score, position };
    });
  }
  return (best as { article: StarterArticle } | null)?.article ?? null;
}

const cap = (questions: string[]) => questions.slice(0, STARTER_QUESTIONS_MAX);

function forArticle(path: string, slug: string, title: string, questions: string[], audience: StarterAudience): Starters {
  return {
    page: { path, articleSlug: slug, title },
    reading: title,
    topic: topicLabel(slug, title),
    questions: cap(questions),
    also: FALLBACK_STARTERS[audience].also,
  };
}

export function pickStarters(pathname: string, index: StarterIndex | null): Starters {
  const audience = index?.audience ?? "member";
  const fallback: Starters = {
    page: { path: pathname },
    reading: null,
    topic: null,
    questions: FALLBACK_STARTERS[audience].questions,
    also: null,
  };
  if (!index) return fallback;

  const help = /^\/help\/articles\/([^/]+)\/?$/.exec(pathname);
  if (help) {
    const article = index.articles.find((a) => a.slug === help[1] && a.questions.length > 0);
    return article ? forArticle(pathname, article.slug, article.title, article.questions, audience) : fallback;
  }
  const docs = /^\/docs\/(.+?)\/?$/.exec(pathname);
  if (docs) {
    const page = index.docs.find((d) => d.slug === docs[1] && d.questions.length > 0);
    return page ? forArticle(pathname, `docs/${page.slug}`, page.title, page.questions, audience) : fallback;
  }
  const article = bestArticleFor(pathname, index.articles);
  return article ? forArticle(pathname, article.slug, article.title, article.questions, audience) : fallback;
}
