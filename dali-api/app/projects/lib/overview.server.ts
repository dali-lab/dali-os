import { prisma } from "~/lib/db.server";
import { getPageAccessBulk, PAGE_ACCESS_SELECT } from "~/lib/pageAccess.server";
import { fullName } from "~/lib/display";
import { resolvePhotoUrl } from "~/lib/photo";
import { USER_NAME_PHOTO_SELECT } from "~/lib/prisma-shapes";
import type { DriveItem } from "~/drive/lib/drive.server";
import { pageOpenHref } from "~/drive/lib/page-href";
import { NEWS_DAYS, NEWS_SHOWN, buildWhatsNew, type JoinRow, type NewsAdd, type NewsItem } from "~/projects/lib/overview";

export type KeyDocument = { id: string; label: string; meta: string | null; href: string };

const PINNED_SHOWN = 4;

/** The documents worth opening first: what the team pinned, then the requirements and the latest statement of work. */
export async function loadKeyDocuments({
  projectId,
  viewerId,
  prdPageId,
  sow,
  request,
}: {
  projectId: string;
  viewerId: string;
  prdPageId: string | null;
  sow: { pageId: string; termCode: string } | null;
  request?: Request;
}): Promise<KeyDocument[]> {
  const named = [prdPageId, sow?.pageId].filter((id) => id != null);
  const pages = await prisma.page.findMany({
    where: {
      archivedAt: null,
      kind: { not: "Folder" },
      OR: [
        { id: { in: named } },
        { workspaceType: "Project", workspaceId: projectId, isTemplate: false, pinnedAt: { not: null } },
      ],
    },
    orderBy: { pinnedAt: { sort: "desc", nulls: "last" } },
    select: { ...PAGE_ACCESS_SELECT, title: true, kind: true },
  });
  const access = await getPageAccessBulk(viewerId, pages, request);
  const open = pages.filter((p) => access.get(p.id)?.canView);
  const doc = (p: (typeof pages)[number], label: string, meta: string | null) => ({
    id: p.id,
    label,
    meta,
    href: pageOpenHref(p.kind, p.id),
  });
  const prd = open.find((p) => p.id === prdPageId);
  const statement = open.find((p) => p.id === sow?.pageId);
  return [
    ...open.filter((p) => !named.includes(p.id)).slice(0, PINNED_SHOWN).map((p) => doc(p, p.title, null)),
    ...(prd ? [doc(prd, "Product requirements", null)] : []),
    ...(statement ? [doc(statement, "Statement of work", sow!.termCode)] : []),
  ];
}

/** What was added in the last month, from the documents and files this viewer can already see in Drive. */
export async function loadWhatsNew({
  items,
  joins,
  overviewPageId,
  now = new Date(),
}: {
  items: readonly DriveItem[];
  joins: readonly JoinRow[];
  overviewPageId: string | null;
  now?: Date;
}): Promise<NewsItem[]> {
  const since = new Date(now.getTime() - NEWS_DAYS * 24 * 60 * 60_000);
  const docs = new Map(items.filter((i) => i.type === "doc" && i.id !== overviewPageId).map((i) => [i.id, i]));
  const files = new Map(items.filter((i) => i.type === "file").map((i) => [i.id, i]));
  const [pageRows, fileRows] = await Promise.all([
    docs.size
      ? prisma.page.findMany({
          where: {
            id: { in: [...docs.keys()] },
            createdAt: { gte: since },
            isTemplate: false,
            kind: { not: "Notebook" },
            OR: [{ meetingOccurrenceStart: null }, { meetingOccurrenceStart: { lte: now } }],
          },
          orderBy: { createdAt: "desc" },
          take: NEWS_SHOWN,
          select: {
            id: true,
            kind: true,
            createdAt: true,
            meetingNoteId: true,
            createdBy: { select: USER_NAME_PHOTO_SELECT },
          },
        })
      : [],
    files.size
      ? prisma.projectFile.findMany({
          where: { id: { in: [...files.keys()] }, createdAt: { gte: since } },
          orderBy: { createdAt: "desc" },
          take: NEWS_SHOWN,
          select: {
            id: true,
            createdAt: true,
            versions: {
              orderBy: { createdAt: "asc" },
              take: 1,
              select: { uploadedBy: { select: USER_NAME_PHOTO_SELECT } },
            },
          },
        })
      : [],
  ]);
  const added: NewsAdd[] = [
    ...pageRows.map((p) => ({
      item: docs.get(p.id)!,
      what: p.meetingNoteId
        ? "meeting notes"
        : p.kind === "Whiteboard"
          ? "a whiteboard"
          : p.kind === "Slides"
            ? "slides"
            : "a document",
      by: p.createdBy,
      at: p.createdAt,
    })),
    ...fileRows.map((f) => ({
      item: files.get(f.id)!,
      what: "a file",
      by: f.versions[0]?.uploadedBy ?? null,
      at: f.createdAt,
    })),
  ].map(({ item, what, by, at }) => ({
    id: item.id,
    title: item.title,
    href: item.href,
    what,
    by: by ? { id: by.id, name: fullName(by), photoUrl: by.photoUrl } : null,
    at: at.toISOString(),
  }));
  const news = buildWhatsNew({ added, joins, now });
  return Promise.all(
    news.map(async (n) => (n.person ? { ...n, person: { ...n.person, photoUrl: await resolvePhotoUrl(n.person.photoUrl) } } : n)),
  );
}
