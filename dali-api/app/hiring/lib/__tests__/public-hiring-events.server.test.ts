import { describe, it, expect, beforeEach, vi } from "vitest";

const prisma = vi.hoisted(() => ({ hiringEvent: { findMany: vi.fn() } }));
vi.mock("~/lib/db.server", () => ({ prisma }));
vi.mock("~/hiring/lib/cycles", () => ({ getOpenCycles: vi.fn() }));

import { getOpenCycles } from "~/hiring/lib/cycles";
import { listPublicHiringEvents, upcomingPublicHiringEvents } from "~/hiring/lib/public-hiring-events.server";

const row = {
  id: "e1",
  kind: "InfoSession",
  title: "Info session",
  startsAt: new Date("2026-12-20T22:00:00Z"),
  endsAt: new Date("2026-12-20T23:00:00Z"),
  location: "Sudikoff",
  applicationCycleId: "c1",
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getOpenCycles).mockResolvedValue([{ id: "c1", name: "Winter 2027" }] as never);
  prisma.hiringEvent.findMany.mockResolvedValue([row]);
});

describe("listPublicHiringEvents", () => {
  it("reads only open student cycles", async () => {
    await listPublicHiringEvents();
    expect(getOpenCycles).toHaveBeenCalledWith({ applicants: "Students" });
    expect(prisma.hiringEvent.findMany.mock.calls[0][0].where.applicationCycleId).toEqual({ in: ["c1"] });
  });

  it("defaults to events that haven't ended", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T12:00:00Z"));
    await listPublicHiringEvents();
    vi.useRealTimers();
    expect(prisma.hiringEvent.findMany.mock.calls[0][0].where).toEqual({
      applicationCycleId: { in: ["c1"] },
      endsAt: { gt: new Date("2026-12-19T12:00:00Z") },
    });
  });

  it("reads a window when given one", async () => {
    const from = new Date("2026-12-01T00:00:00Z");
    const to = new Date("2026-12-31T00:00:00Z");
    await listPublicHiringEvents({ from, to });
    expect(prisma.hiringEvent.findMany.mock.calls[0][0].where).toMatchObject({
      endsAt: { gt: from },
      startsAt: { lt: to },
    });
  });

  it("selects only applicant-safe fields and names the cycle", async () => {
    const [e] = await listPublicHiringEvents();
    expect(Object.keys(prisma.hiringEvent.findMany.mock.calls[0][0].select).sort()).toEqual(
      ["applicationCycleId", "endsAt", "id", "kind", "location", "startsAt", "title"],
    );
    expect(e).toEqual({
      id: "e1",
      kind: "InfoSession",
      title: "Info session",
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      location: "Sudikoff",
      cycleId: "c1",
      cycleName: "Winter 2027",
    });
  });

  it("skips the query when no student cycle is open", async () => {
    vi.mocked(getOpenCycles).mockResolvedValue([]);
    expect(await listPublicHiringEvents()).toEqual([]);
    expect(prisma.hiringEvent.findMany).not.toHaveBeenCalled();
  });
});

describe("upcomingPublicHiringEvents", () => {
  it("reads nothing without cycles", async () => {
    expect(await upcomingPublicHiringEvents([])).toEqual([]);
    expect(prisma.hiringEvent.findMany).not.toHaveBeenCalled();
  });

  it("reads events that haven't ended, soonest first, with applicant-safe fields only", async () => {
    const now = new Date("2026-12-19T12:00:00Z");
    await upcomingPublicHiringEvents(["c1"], now, 3);
    expect(prisma.hiringEvent.findMany).toHaveBeenCalledWith({
      where: { applicationCycleId: { in: ["c1"] }, endsAt: { gt: now } },
      orderBy: { startsAt: "asc" },
      take: 3,
      select: { id: true, kind: true, title: true, startsAt: true, endsAt: true, location: true },
    });
  });
});
