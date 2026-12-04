import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { ledDomainIds, resourcesViewer } from "~/resources/lib/resources.server";
import { buildUrl, rankResults, type SearchResult } from "~/lib/search";
import { wordClauses } from "~/lib/search-words";

type Budget = { rawTake: number; cap: number };
type Opts = { userId: string; request?: Request };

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

export async function searchResourcesPages(opts: Opts, q: string, b: Budget): Promise<SearchResult[]> {
  const visible = await visibleHubWhere(opts);
  if (!visible) return [];
  const rows = await prisma.resourcesPage.findMany({
    where: { AND: [visible, ...wordClauses(q, (l) => [{ title: l }, { domain: { displayName: l } }])] },
    select: { id: true, title: true, publishedAt: true, updatedAt: true, domain: { select: { displayName: true } } },
    take: b.rawTake,
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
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
      text: [r.title],
      secondary: [r.domain?.displayName ?? ""],
      recency: r.updatedAt,
    })),
    q,
    b.cap,
  );
}
