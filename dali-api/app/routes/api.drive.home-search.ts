import type { Route } from "./+types/api.drive.home-search";
import { requireLabMemberSession } from "~/lib/auth";
import { searchHome } from "~/drive/lib/home-data.server";
import { MODIFIED_DAYS, NO_HOME_FILTERS } from "~/drive/lib/space-ui";

const MIN_QUERY = 2;
const TYPES = new Set(["all", "doc", "whiteboard", "slides", "file", "form", "folder"]);

export async function loader({ request }: Route.LoaderArgs) {
  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return gate.response;
  const params = new URL(request.url).searchParams;
  const q = (params.get("q") ?? "").trim();
  if (q.length < MIN_QUERY) return Response.json({ rows: [] });
  const type = params.get("type") ?? NO_HOME_FILTERS.type;
  const owner = params.get("owner") ?? NO_HOME_FILTERS.owner;
  const modified = params.get("modified") ?? NO_HOME_FILTERS.modified;
  const filters = {
    type: TYPES.has(type) ? type : NO_HOME_FILTERS.type,
    space: params.get("space") ?? NO_HOME_FILTERS.space,
    owner: owner === "me" || owner === "others" ? owner : NO_HOME_FILTERS.owner,
    modified: modified in MODIFIED_DAYS ? modified : NO_HOME_FILTERS.modified,
  };
  return Response.json({ rows: await searchHome({ userId: gate.auth.user.sub, q, filters, request }) });
}
