import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ currentTerm: vi.fn(), term: vi.fn(), milestones: vi.fn() }));
vi.mock("~/lib/roles", () => ({ currentTerm: m.currentTerm }));
vi.mock("~/lib/db.server", () => ({
  prisma: { term: { findUnique: m.term }, coreMilestone: { findMany: m.milestones } },
}));

import { loadThisWeek } from "~/core/lib/this-week.server";

const request = new Request("http://x/core");

beforeEach(() => {
  vi.resetAllMocks();
  m.currentTerm.mockResolvedValue({ id: "t1" });
  m.term.mockResolvedValue({ code: "26S", startDate: new Date("2026-11-09"), endDate: new Date("2027-02-07") });
  m.milestones.mockResolvedValue([{ id: "m1", title: "Demo day" }]);
});

describe("loadThisWeek", () => {
  it("returns the current week's milestones, not plans", async () => {
    const result = await loadThisWeek(request, Date.UTC(2026, 11, 16));
    expect(result).toMatchObject({ termCode: "26S", week: 6, startsOnMs: Date.UTC(2026, 11, 14) });
    expect(result!.milestones).toEqual([{ id: "m1", title: "Demo day" }]);
    expect(m.milestones.mock.calls[0]![0].where).toEqual({ termId: "t1", week: 6, kind: "Milestone" });
  });

  it("returns nothing outside the term's weeks or with no term", async () => {
    expect(await loadThisWeek(request, Date.UTC(2027, 5, 1))).toBeNull();
    m.currentTerm.mockResolvedValue(null);
    expect(await loadThisWeek(request, Date.UTC(2026, 11, 16))).toBeNull();
  });
});
