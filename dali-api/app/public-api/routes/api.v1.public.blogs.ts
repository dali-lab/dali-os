import type { Route } from "./+types/api.v1.public.blogs";
import { requirePublicKey } from "../lib/public-auth.server";
import { listPublicBlogs } from "../lib/public-blogs.server";

// GET /api/v1/public/blogs — blog posts published with Public visibility, newest
// first. Internal posts and drafts never appear here.

export async function loader({ request }: Route.LoaderArgs) {
  const denied = await requirePublicKey(request);
  if (denied) return denied;

  const blogs = await listPublicBlogs();
  return Response.json({ blogs, total: blogs.length });
}
