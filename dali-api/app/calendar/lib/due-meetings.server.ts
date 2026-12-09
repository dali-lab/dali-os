import { prisma } from "~/lib/db.server";
import { ruleEndedBefore } from "~/calendar/lib/meeting-occurrences";
import type { Prisma } from "~/generated/prisma/client";

const SCAN_PAGE = 1000;
const LOAD_CHUNK = 100;
// A one-off that started before the window can still be under way inside it.
const ONE_OFF_LOOKBACK_MS = 48 * 3_600_000;

/**
 * Confirmed meetings that can have an occurrence inside [windowStart, windowEnd],
 * in id order. Reads every candidate, so a growing table never truncates the
 * set: a first pass pages through ids and rules only, and the full rows load
 * in chunks for the meetings that survive.
 */
export async function listMeetingsWithOccurrenceIn<S extends Prisma.ScheduledMeetingSelect>(args: {
  windowStart: Date;
  windowEnd: Date;
  where?: Prisma.ScheduledMeetingWhereInput;
  select: S;
}): Promise<Prisma.ScheduledMeetingGetPayload<{ select: S }>[]> {
  const { windowStart, windowEnd, select } = args;
  const lookback = new Date(windowStart.getTime() - ONE_OFF_LOOKBACK_MS);
  const where: Prisma.ScheduledMeetingWhereInput = {
    status: "Confirmed",
    ...args.where,
    OR: [
      { recurrenceRule: null, selectedAt: { gte: lookback, lte: windowEnd } },
      { recurrenceRule: { not: null }, selectedAt: { not: null, lte: windowEnd } },
    ],
  };

  const ids: string[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page: { id: string; recurrenceRule: string | null }[] = await prisma.scheduledMeeting.findMany({
      where,
      select: { id: true, recurrenceRule: true },
      orderBy: { id: "asc" },
      take: SCAN_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const row of page) {
      if (!row.recurrenceRule || !ruleEndedBefore(row.recurrenceRule, windowStart)) ids.push(row.id);
    }
    if (page.length < SCAN_PAGE) break;
    cursor = page[page.length - 1]!.id;
  }

  const rows: Prisma.ScheduledMeetingGetPayload<{ select: S }>[] = [];
  for (let i = 0; i < ids.length; i += LOAD_CHUNK) {
    const chunk = await prisma.scheduledMeeting.findMany({
      where: { id: { in: ids.slice(i, i + LOAD_CHUNK) } },
      select,
      orderBy: { id: "asc" },
    });
    rows.push(...(chunk as Prisma.ScheduledMeetingGetPayload<{ select: S }>[]));
  }
  return rows;
}
