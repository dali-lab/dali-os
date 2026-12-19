import { prisma } from "~/lib/db.server";

export const PUBLIC_HIRING_EVENT_LIMIT = 5;

export async function upcomingPublicHiringEvents(
  cycleIds: string[],
  now = new Date(),
  limit = PUBLIC_HIRING_EVENT_LIMIT,
) {
  if (cycleIds.length === 0) return [];
  return prisma.hiringEvent.findMany({
    where: { applicationCycleId: { in: cycleIds }, endsAt: { gt: now } },
    orderBy: { startsAt: "asc" },
    take: limit,
    select: { id: true, kind: true, title: true, startsAt: true, endsAt: true, location: true },
  });
}
