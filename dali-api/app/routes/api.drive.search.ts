import type { Route } from "./+types/api.drive.search";
import { requireMemberSession } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { getPageAccessBulk, PAGE_ACCESS_SELECT } from "~/lib/pageAccess.server";
import { searchPageContent } from "~/lib/doc-search.server";

const MIN_QUERY = 2;
const LIMIT = 30;

export async function loader({ request }: Route.LoaderArgs) {
  const gate = await requireMemberSession(request);
  if (!gate.ok) return gate.response;
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim();
  if (q.length < MIN_QUERY) return Response.json({ hits: [] });

  const found = await searchPageContent(q, LIMIT);
  if (found.length === 0) return Response.json({ hits: [] });
  const pages = await prisma.page.findMany({
    where: { id: { in: found.map((h) => h.pageId) }, archivedAt: null },
    select: PAGE_ACCESS_SELECT,
  });
  const access = await getPageAccessBulk(gate.auth.user.sub, pages, request);
  const hits = found
    .filter((h) => access.get(h.pageId)?.canView === true)
    .map((h) => ({ id: h.pageId, snippet: h.snippet }));
  return Response.json({ hits });
}
