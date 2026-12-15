import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import { listMeetingsWithOccurrenceIn } from "~/calendar/lib/due-meetings.server";

const findMany = (prisma as unknown as { scheduledMeeting: { findMany: ReturnType<typeof vi.fn> } }).scheduledMeeting.findMany;

const WINDOW_START = new Date("2026-11-09T14:00:00.000Z");
const WINDOW_END = new Date("2026-11-10T06:00:00.000Z");

const args = { windowStart: WINDOW_START, windowEnd: WINDOW_END, select: { id: true } as const };

beforeEach(() => {
  vi.resetAllMocks();
});

describe("listMeetingsWithOccurrenceIn", () => {
  it("asks the database only for Confirmed one-offs near the window and series that began before it ends", async () => {
    findMany.mockResolvedValue([]);

    await listMeetingsWithOccurrenceIn({ ...args, where: { recordPrompt: true } });

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany.mock.calls[0]![0]).toMatchObject({
      where: {
        status: "Confirmed",
        recordPrompt: true,
        OR: [
          { recurrenceRule: null, selectedAt: { gte: new Date("2026-11-07T14:00:00.000Z"), lte: WINDOW_END } },
          { recurrenceRule: { not: null }, selectedAt: { not: null, lte: WINDOW_END } },
        ],
      },
      orderBy: { id: "asc" },
    });
  });

  it("drops a series whose UNTIL is before the window and keeps open-ended and still-running ones", async () => {
    findMany.mockResolvedValueOnce([
      { id: "ended", recurrenceRule: "FREQ=WEEKLY;UNTIL=20261101T045959Z" },
      { id: "running", recurrenceRule: "FREQ=WEEKLY;UNTIL=20261201T045959Z" },
      { id: "open", recurrenceRule: "FREQ=WEEKLY" },
      { id: "one-off", recurrenceRule: null },
    ]);
    findMany.mockResolvedValueOnce([{ id: "one-off" }, { id: "open" }, { id: "running" }]);

    const rows = await listMeetingsWithOccurrenceIn(args);

    expect(rows).toEqual([{ id: "one-off" }, { id: "open" }, { id: "running" }]);
    expect(findMany.mock.calls[1]![0]).toMatchObject({ where: { id: { in: ["running", "open", "one-off"] } } });
  });

  it("pages through every candidate instead of stopping at a fixed count", async () => {
    const page = (from: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `m${String(from + i).padStart(5, "0")}`, recurrenceRule: null }));
    findMany.mockResolvedValueOnce(page(0, 1000));
    findMany.mockResolvedValueOnce(page(1000, 1000));
    findMany.mockResolvedValueOnce(page(2000, 5));
    findMany.mockResolvedValue([]);

    await listMeetingsWithOccurrenceIn(args);

    const scans = findMany.mock.calls.slice(0, 3).map((c) => c[0]);
    expect(scans[0]).not.toHaveProperty("cursor");
    expect(scans[1]).toMatchObject({ cursor: { id: "m00999" }, skip: 1 });
    expect(scans[2]).toMatchObject({ cursor: { id: "m01999" }, skip: 1 });
    const loadedIds = findMany.mock.calls.slice(3).flatMap((c) => c[0].where.id.in as string[]);
    expect(loadedIds).toHaveLength(2005);
    expect(findMany.mock.calls.slice(3).every((c) => c[0].where.id.in.length <= 100)).toBe(true);
  });
});
