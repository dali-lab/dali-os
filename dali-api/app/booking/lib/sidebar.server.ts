import { prisma } from "~/lib/db.server";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { linkUrl } from "~/booking/lib/links.server";

export type SidebarBookingLink = {
  id: string;
  title: string;
  artSalt: string | null;
  paused: boolean;
  url: string;
};

export async function loadSidebarBookingLinks(
  userId: string,
  request: Request,
): Promise<SidebarBookingLink[] | undefined> {
  const roles = await getUserRoles(userId, request);
  if (!(await isFeatureEnabled("booking-links", userId, roles, request))) return undefined;
  const [rows, owner] = await Promise.all([
    prisma.bookingLink.findMany({
      where: { ownerId: userId, deletedAt: null },
      orderBy: { createdAt: "asc" },
      select: { id: true, slug: true, title: true, artSalt: true, pausedAt: true },
    }),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, handle: true } }),
  ]);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    artSalt: r.artSalt,
    paused: r.pausedAt !== null,
    url: linkUrl(owner, r.slug),
  }));
}
