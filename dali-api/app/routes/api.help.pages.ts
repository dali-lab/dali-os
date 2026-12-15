import type { Route } from "./+types/api.help.pages";
import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { visibleHelpArticles } from "~/help/library.server";
import type { PageHelpArticle } from "~/help/page-match";

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const userId = auth.user.sub;
  const roles = await getUserRoles(userId, request);
  const articles: PageHelpArticle[] = (await visibleHelpArticles({ userId, roles, request }))
    .filter((a) => a.paths.length > 0)
    .map(({ slug, title, paths }) => ({ slug, title, paths }));
  return Response.json({ articles }, { headers: { "Cache-Control": "private, no-store" } });
}
