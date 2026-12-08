import type { Route } from "./+types/api.v1.public.projects.$id";
import { requirePublicKey } from "../lib/public-auth.server";
import { getPublicProject } from "../lib/public-projects.server";

// GET /api/v1/public/projects/:id — one published project plus its structured
// write-up: `details` ({ item, description } pairs, curated in the Public view)
// and `media` (image/video gallery URLs). 404s for a project that exists but
// isn't published, so an unpublished id is indistinguishable from a missing one.

export async function loader({ request, params }: Route.LoaderArgs) {
  const denied = await requirePublicKey(request);
  if (denied) return denied;

  const result = await getPublicProject(params.id!);
  if (!result) {
    return Response.json({ error: "Project not found" }, { status: 404 });
  }
  return Response.json(result);
}
