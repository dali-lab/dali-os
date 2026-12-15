import type { Route } from "./+types/api.help.articles.$slug";
import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { findHelpArticle } from "~/help/library.server";

export type HelpPanelArticle = { slug: string; title: string; summary: string; body: string; url: string };

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const userId = auth.user.sub;
  const roles = await getUserRoles(userId, request);
  const article = await findHelpArticle({ userId, roles, request }, params.slug);
  if (!article) return Response.json({ error: "Not found" }, { status: 404 });
  const { slug, title, summary, body, url } = article;
  const payload: HelpPanelArticle = { slug, title, summary, body, url };
  return Response.json(payload, { headers: { "Cache-Control": "private, no-store" } });
}
