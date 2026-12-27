import { prisma } from "~/lib/db.server";
import { getOpenCycles } from "~/hiring/lib/cycles";
import type { HiringEventKind } from "~/generated/prisma/enums";

export type PublicHiringEvent = {
  id: string;
  kind: HiringEventKind;
  title: string;
  startsAt: Date;
  endsAt: Date;
  location: string | null;
  cycleId: string;
  cycleName: string;
};

/** Hiring events (info sessions, help hours, socials) of student cycles taking
 *  applications, with only the fields any signed-in student may see. Defaults to
 *  events that haven't ended; pass a window to read a calendar range instead. */
export async function listPublicHiringEvents(
  window: { from?: Date; to?: Date } = {},
): Promise<PublicHiringEvent[]> {
  const cycles = await getOpenCycles({ applicants: "Students" });
  if (cycles.length === 0) return [];
  const names = new Map(cycles.map((c) => [c.id, c.name]));
  const rows = await prisma.hiringEvent.findMany({
    where: {
      applicationCycleId: { in: [...names.keys()] },
      endsAt: { gt: window.from ?? new Date() },
      ...(window.to ? { startsAt: { lt: window.to } } : {}),
    },
    orderBy: { startsAt: "asc" },
    select: {
      id: true,
      kind: true,
      title: true,
      startsAt: true,
      endsAt: true,
      location: true,
      applicationCycleId: true,
    },
  });
  return rows.map(({ applicationCycleId, ...e }) => ({
    ...e,
    cycleId: applicationCycleId,
    cycleName: names.get(applicationCycleId) ?? "",
  }));
}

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
