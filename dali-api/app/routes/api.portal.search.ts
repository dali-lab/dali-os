import type { Route } from "./+types/api.portal.search";
import { requireAuth } from "~/lib/auth";
import { runPortalSearch } from "~/lib/portal-search.server";

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const q = new URL(request.url).searchParams.get("q") ?? "";
  const results = await runPortalSearch({ userId: auth.user.sub, q });
  return Response.json({ results });
}
