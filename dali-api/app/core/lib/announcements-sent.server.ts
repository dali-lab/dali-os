import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { decodeCursor, keysetAfter, keysetPage } from "~/lib/pagination";

export const SENT_PAGE_SIZE = 30;

export type AnnouncementStatus = "scheduled" | "sent" | "failed";
export type AnnouncementFilter = { status: AnnouncementStatus | null; q: string };

export function announcementFilter(params: URLSearchParams): AnnouncementFilter {
  const status = params.get("view");
  return {
    status: status === "scheduled" || status === "sent" || status === "failed" ? status : null,
    q: (params.get("q") ?? "").trim(),
  };
}

export const NO_ANNOUNCEMENT_FILTER: AnnouncementFilter = { status: null, q: "" };

export function announcementWhere({ status, q }: AnnouncementFilter): Prisma.ScheduledAnnouncementWhereInput {
  return {
    canceledAt: null,
    ...(status === "scheduled" ? { sentAt: null, lastError: null } : {}),
    ...(status === "sent" ? { sentAt: { not: null }, lastError: null } : {}),
    ...(status === "failed" ? { lastError: { not: null } } : {}),
    ...(q
      ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { body: { contains: q, mode: "insensitive" } }] }
      : {}),
  };
}

const statusOf = (r: { sentAt: Date | null; lastError: string | null }): AnnouncementStatus =>
  r.lastError ? "failed" : r.sentAt ? "sent" : "scheduled";

type AudienceRow = { allMembers: boolean; groupIds: string[]; userIds: string[] };

export function audienceLabel(r: AudienceRow, groupById: Map<string, { name: string }>): string {
  if (r.allMembers) return "Whole lab";
  const parts = r.groupIds.map((id) => groupById.get(id)?.name ?? "A group");
  if (r.userIds.length > 0) {
    parts.push(`${r.userIds.length} ${r.userIds.length === 1 ? "person" : "people"}`);
  }
  return parts.join(", ") || "No one";
}

export function countAnnouncements(filter: AnnouncementFilter = NO_ANNOUNCEMENT_FILTER) {
  return prisma.scheduledAnnouncement.count({ where: announcementWhere(filter) });
}

type AnnouncementRow = Awaited<ReturnType<typeof prisma.scheduledAnnouncement.findMany>>[number];

async function authorNames(rows: AnnouncementRow[]) {
  const authors = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.createdByUserId))] } },
    select: { id: true, firstName: true, lastName: true },
  });
  return new Map(authors.map((a) => [a.id, fullName(a) || "Core"]));
}

const describe = (r: AnnouncementRow, authorById: Map<string, string>, groupById: Map<string, { name: string }>) => ({
  id: r.id,
  title: r.title,
  body: r.body,
  status: statusOf(r),
  lastError: r.lastError,
  author: authorById.get(r.createdByUserId) ?? "Core",
  audience: audienceLabel(r, groupById),
  sendAt: r.sendAt.toISOString(),
  dueAt: r.dueAt?.toISOString() ?? null,
  ccDartmouth: r.ccDartmouth,
});

/** Who a scheduled send would reach if it went out now. Groups can change before it fires. */
export function estimateRecipients(
  r: AudienceRow,
  memberIds: string[],
  groupById: Map<string, { memberIds: string[] }>,
): number {
  const ids = new Set(r.userIds);
  if (r.allMembers) memberIds.forEach((id) => ids.add(id));
  for (const gid of r.groupIds) groupById.get(gid)?.memberIds.forEach((id) => ids.add(id));
  return ids.size;
}

/** Everything still to go out, newest first. It sits above the sent pages, so it isn't paged. */
export async function loadPendingAnnouncements(
  memberIds: string[],
  groupById: Map<string, { name: string; memberIds: string[] }>,
  filter: AnnouncementFilter,
) {
  if (filter.status === "sent") return [];
  const rows = await prisma.scheduledAnnouncement.findMany({
    where: { AND: [announcementWhere(filter), { sentAt: null }] },
    orderBy: [{ sendAt: "desc" }, { id: "desc" }],
  });
  const authorById = await authorNames(rows);
  return rows.map((r) => ({
    ...describe(r, authorById, groupById),
    recipients: estimateRecipients(r, memberIds, groupById),
    completed: 0,
  }));
}

/** What has gone out, or tried to, a page at a time. */
export async function loadSentAnnouncements(
  rawCursor: string | null,
  groupById: Map<string, { name: string }>,
  filter: AnnouncementFilter = NO_ANNOUNCEMENT_FILTER,
) {
  if (filter.status === "scheduled") return { nextCursor: null, items: [] };
  const rows = await prisma.scheduledAnnouncement.findMany({
    where: { AND: [announcementWhere(filter), { sentAt: { not: null } }, keysetAfter("sentAt", decodeCursor(rawCursor))] },
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    take: SENT_PAGE_SIZE + 1,
  });
  const { items: page, nextCursor } = keysetPage(rows, SENT_PAGE_SIZE, (r) => ({
    at: r.sentAt!.toISOString(),
    id: r.id,
  }));
  const sentIds = page.map((r) => r.id);
  const [totals, cleared, authorById] = await Promise.all([
    prisma.notification.groupBy({
      by: ["announcementId"],
      where: { announcementId: { in: sentIds } },
      _count: { _all: true },
    }),
    prisma.notification.groupBy({
      by: ["announcementId"],
      where: { announcementId: { in: sentIds }, readAt: { not: null } },
      _count: { _all: true },
    }),
    authorNames(page),
  ]);
  const totalById = new Map(totals.map((t) => [t.announcementId, t._count._all]));
  const clearedById = new Map(cleared.map((t) => [t.announcementId, t._count._all]));

  return {
    nextCursor,
    items: page.map((r) => ({
      ...describe(r, authorById, groupById),
      // Pre-tracking sends have no linked rows; fall back to the stored count.
      recipients: totalById.get(r.id) ?? r.sentCount ?? 0,
      completed: clearedById.get(r.id) ?? 0,
    })),
  };
}
