import type { Route } from "./+types/api.blog-posts";
import { requireStoriesViewer } from "~/lib/stories.server";
import { loadBlogFeedPage } from "~/blog/lib/blog-post.server";

// GET /api/blog-posts?cursor= — the next published, unpinned posts for
// the Stories front page. Same gate as that page (lab members and Core).
export async function loader({ request }: Route.LoaderArgs) {
  const { user } = await requireStoriesViewer(request);
  const cursor = new URL(request.url).searchParams.get("cursor");
  return Response.json(await loadBlogFeedPage(user.sub, cursor));
}
