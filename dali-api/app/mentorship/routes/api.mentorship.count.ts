import type { Route } from "./+types/api.mentorship.count";
import { requireAuth } from "~/lib/auth";
import { canViewMentorship } from "../lib/visibility";
import { overdueNoteCount } from "../lib/overdue.server";

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await canViewMentorship(auth.user.sub))) return Response.json({ count: 0 });
  return Response.json({ count: await overdueNoteCount(auth.user.sub, request) });
}
