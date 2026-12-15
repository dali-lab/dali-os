import { visibleHelpArticles, type HelpViewer } from "~/help/library.server";
import { docPages } from "~/docs/library";
import { DEVELOPER_DOCS_ACCESS } from "~/lib/developer-access";
import type { StarterAudience, StarterIndex } from "./starters";

export const NEW_MEMBER_DAYS = 45;

export function starterAudience(
  roles: { isCore: boolean; hasAlumniView: boolean },
  createdAt: Date | null,
  now: Date = new Date(),
): StarterAudience {
  if (roles.isCore) return "core";
  if (roles.hasAlumniView) return "alumni";
  if (createdAt && now.getTime() - createdAt.getTime() < NEW_MEMBER_DAYS * 86_400_000) return "new";
  return "member";
}

export async function buildStarterIndex(viewer: HelpViewer, createdAt: Date | null): Promise<StarterIndex> {
  const articles = await visibleHelpArticles(viewer);
  const docs = DEVELOPER_DOCS_ACCESS.allow(viewer.roles) ? [...docPages().values()] : [];
  return {
    audience: starterAudience(viewer.roles, createdAt),
    articles: articles
      .filter((a) => a.questions.length > 0)
      .map(({ slug, title, paths, questions }) => ({ slug, title, paths, questions })),
    docs: docs.filter((d) => d.questions.length > 0).map(({ slug, title, questions }) => ({ slug, title, questions })),
  };
}
