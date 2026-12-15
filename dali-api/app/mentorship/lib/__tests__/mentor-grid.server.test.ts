import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    mentorshipPair: { findMany: vi.fn() },
    mentorNote: { findMany: vi.fn() },
    project: { findMany: vi.fn() },
    domain: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async () => null) }));

import { prisma } from "~/lib/db.server";
import { buildGrid } from "../mentor-grid.server";
import { isUnfilled } from "../grid-cell";
import { weekStartForNumber } from "../week";

const m = prisma as any;
const term = { id: "t1", startDate: new Date("2026-09-14"), endDate: new Date("2026-11-20") };
const user = (id: string) => ({ id, firstName: id, lastName: "X", photoUrl: null });

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  m.mentorshipPair.findMany.mockResolvedValue([
    { id: "pair1", manual: false, mentorUserId: "m1", menteeUserId: "e1", projectId: "p1", domainId: "d1", mentor: user("m1"), mentee: user("e1") },
  ]);
  m.mentorNote.findMany.mockResolvedValue([]);
  m.project.findMany.mockResolvedValue([{ id: "p1", name: "Proj" }]);
  m.domain.findMany.mockResolvedValue([{ id: "d1", code: "DEV" }]);
});

afterEach(() => vi.useRealTimers());

async function cells(viewerId = "m1") {
  const grid = await buildGrid({ term, pairScope: {}, noteScope: {}, viewerId });
  return grid.mentors[0].rows[0].cells;
}

describe("buildGrid week states", () => {
  it("treats only weeks before the current one as missing", async () => {
    vi.setSystemTime(new Date("2026-09-30T12:00:00Z"));
    const row = await cells();

    expect(row.slice(0, 4).map((c) => [c.state, c.due])).toEqual([
      ["missing", true],
      ["missing", true],
      ["future", false],
      ["future", false],
    ]);
    expect(row.filter(isUnfilled).map((c) => c.week)).toEqual([1, 2]);
  });

  it("lets the mentor start the current week's note but not a future one", async () => {
    vi.setSystemTime(new Date("2026-09-30T12:00:00Z"));
    const row = await cells();

    expect(row.slice(0, 4).map((c) => c.canCreate)).toEqual([true, true, true, false]);
    expect((await cells("someone-else")).some((c) => c.canCreate)).toBe(false);
  });

  it("does not flag the current week's unrated note", async () => {
    vi.setSystemTime(new Date("2026-09-30T12:00:00Z"));
    m.mentorNote.findMany.mockResolvedValue([
      { id: "n3", mentorId: "m1", menteeId: "e1", projectId: "p1", domainId: "d1", weekOf: weekStartForNumber(term.startDate, 3), vibe: null },
    ]);
    const week3 = (await cells())[2];

    expect(week3).toMatchObject({ state: "submitted", due: false });
    expect(isUnfilled(week3)).toBe(false);
  });

  it("counts the last week as overdue once the term runs past it", async () => {
    vi.setSystemTime(new Date("2026-11-25T12:00:00Z"));
    const row = await cells();

    expect(row).toHaveLength(10);
    expect(row.every((c) => c.due && c.state === "missing")).toBe(true);
  });
});
