import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { ledDomainIds, resourcesViewer } from "~/resources/lib/resources.server";
import { buildUrl, rankResults, type SearchResult } from "~/lib/search";

type Like = { contains: string; mode: "insensitive" };
type Budget = { rawTake: number; cap: number; ordered: boolean };
type Opts = { userId: string; request?: Request };

// Published hubs for everyone; drafts only for Core, their creator and their domain's leads.
async function visibleHubWhere(opts: Opts): Promise<Prisma.ResourcesPageWhereInput | null> {
  const viewer = await resourcesViewer(opts.userId, opts.request);
  if (!viewer) return null;
  if (viewer.core) return {};
  const led = await ledDomainIds(opts.userId);
  return {
    OR: [
      { publishedAt: { not: null } },
      { createdById: opts.userId },
      ...(led.length ? [{ domainId: { in: led } }] : []),
    ],
  };
}

export async function searchResourcesPages(opts: Opts, q: string, like: Like, b: Budget): Promise<SearchResult[]> {
  const visible = await visibleHubWhere(opts);
  if (!visible) return [];
  const rows = await prisma.resourcesPage.findMany({
    where: { AND: [visible, { OR: [{ title: like }, { domain: { displayName: like } }] }] },
    select: { id: true, title: true, publishedAt: true, domain: { select: { displayName: true } } },
    take: b.rawTake,
    orderBy: b.ordered ? { id: "asc" } : undefined,
  });
  return rankResults(
    rows.map((r) => ({
      result: {
        type: "resources" as const,
        id: r.id,
        title: r.title,
        subtitle: [r.domain?.displayName, r.publishedAt ? null : "Draft"].filter(Boolean).join(" · ") || "Resources",
        url: buildUrl.resources(r.id),
      },
      text: [r.title, r.domain?.displayName ?? ""],
    })),
    q,
    b.cap,
  );
}
