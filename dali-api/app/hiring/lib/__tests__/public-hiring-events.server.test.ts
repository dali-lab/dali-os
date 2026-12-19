import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { hiringEvent: { findMany: vi.fn() } } }));

import { prisma } from "~/lib/db.server";
import { upcomingPublicHiringEvents } from "../public-hiring-events.server";

const findMany = vi.mocked(prisma.hiringEvent.findMany);

beforeEach(() => {
  vi.clearAllMocks();
  findMany.mockResolvedValue([] as never);
});

describe("upcomingPublicHiringEvents", () => {
  it("reads nothing without cycles", async () => {
    expect(await upcomingPublicHiringEvents([])).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("reads events that haven't ended, soonest first, with applicant-safe fields only", async () => {
    const now = new Date("2026-12-19T12:00:00Z");
    await upcomingPublicHiringEvents(["c1"], now, 3);
    expect(findMany).toHaveBeenCalledWith({
      where: { applicationCycleId: { in: ["c1"] }, endsAt: { gt: now } },
      orderBy: { startsAt: "asc" },
      take: 3,
      select: { id: true, kind: true, title: true, startsAt: true, endsAt: true, location: true },
    });
  });
});
