import type { Route } from "./+types/api.drive.home-search";
import { requireLabMemberSession } from "~/lib/auth";
import { searchHome } from "~/drive/lib/home-data.server";
import { hasHomeFilter, HOME_MIN_QUERY, MODIFIED_DAYS, NO_HOME_FILTERS } from "~/drive/lib/space-ui";

const TYPES = new Set(["all", "doc", "whiteboard", "slides", "file", "form", "folder"]);

export async function loader({ request }: Route.LoaderArgs) {
  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return gate.response;
  const params = new URL(request.url).searchParams;
  const typed = (params.get("q") ?? "").trim();
  const q = typed.length < HOME_MIN_QUERY ? "" : typed;
  const type = params.get("type") ?? NO_HOME_FILTERS.type;
  const owner = params.get("owner") ?? NO_HOME_FILTERS.owner;
  const modified = params.get("modified") ?? NO_HOME_FILTERS.modified;
  const filters = {
    type: TYPES.has(type) ? type : NO_HOME_FILTERS.type,
    space: params.get("space") ?? NO_HOME_FILTERS.space,
    owner,
    modified: modified in MODIFIED_DAYS ? modified : NO_HOME_FILTERS.modified,
  };
  if (!q && !hasHomeFilter(filters)) return Response.json({ rows: [] });
  return Response.json({ rows: await searchHome({ userId: gate.auth.user.sub, q, filters, request }) });
}
