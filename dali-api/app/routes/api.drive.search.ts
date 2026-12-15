import type { Route } from "./+types/api.drive.search";
import { requireLabMemberSession } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { getPageAccessBulk, PAGE_ACCESS_SELECT } from "~/lib/pageAccess.server";
import { searchPageContent } from "~/lib/doc-search.server";
import { resolveTermFilter } from "~/lib/terms";
import { driveScopeIdsFor, searchDriveTitles } from "~/drive/lib/drive-search.server";

const MIN_QUERY = 2;
const LIMIT = 30;

export async function loader({ request }: Route.LoaderArgs) {
  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return gate.response;
  const userId = gate.auth.user.sub;
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim();
  if (q.length < MIN_QUERY) return Response.json({ hits: [], titles: [] });

  const termFilter = await resolveTermFilter(request);
  const termId = termFilter.isAll ? null : termFilter.termId;
  const [found, titleMatches] = await Promise.all([
    searchPageContent(q, LIMIT),
    searchDriveTitles({ userId, q, termId, request, limit: LIMIT }),
  ]);

  const pages = found.length
    ? await prisma.page.findMany({
        where: { id: { in: found.map((h) => h.pageId) }, archivedAt: null },
        select: PAGE_ACCESS_SELECT,
      })
    : [];
  const access = await getPageAccessBulk(userId, pages, request);
  const viewable = pages.filter((p) => access.get(p.id)?.canView === true);
  const scopeIds = await driveScopeIdsFor(
    userId,
    viewable.map((p) => ({ id: p.id, workspaceType: p.workspaceType, workspaceId: p.workspaceId, chainFrom: p.id })),
    termId,
  );
  const hits = found
    .filter((h) => scopeIds.has(h.pageId))
    .map((h) => ({ id: h.pageId, snippet: h.snippet, scopeId: scopeIds.get(h.pageId)! }));
  const inContent = new Set(hits.map((h) => h.id));
  return Response.json({ hits, titles: titleMatches.filter((t) => !inContent.has(t.id)) });
}
