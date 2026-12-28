import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ projectAssignment: { findMany: vi.fn() }, term: { findMany: vi.fn() } }));
vi.mock("~/lib/db.server", () => ({ prisma: db }));

import { loadActivityHistory } from "../activity-history.server";

beforeEach(() => {
  db.projectAssignment.findMany.mockResolvedValue([]);
  db.term.findMany.mockResolvedValue([
    { code: "26S", sortKey: 20262, startDate: new Date("2026-03-30"), endDate: new Date("2026-06-05") },
  ]);
});

const course = (status: string, startsAt: string | null = "2026-04-08T00:00:00Z") => ({
  offeringId: `${status}-${startsAt}`,
  title: `${status} course`,
  type: "Workshop" as const,
  startsAt: startsAt ? new Date(startsAt) : null,
  status,
});

const titles = async (...attended: ReturnType<typeof course>[]) => {
  const groups = await loadActivityHistory({
    targetId: "u1",
    onboardedAt: null,
    education: { attended, taught: [] },
    now: new Date("2026-05-01T00:00:00Z"),
  });
  return groups.flatMap((g) => g.events.map((e) => `${e.verb} ${e.title}`));
};

describe("courses in a member's history", () => {
  it("says they took a course they were approved for", async () => {
    expect(await titles(course("Approved"))).toEqual(["Took Approved course"]);
  });

  it.each(["Submitted", "Rejected", "Waitlisted", "Withdrawn"])("leaves out a course whose application is %s", async (status) => {
    expect(await titles(course(status))).toEqual([]);
  });

  it("leaves out an approved course that hasn't started or has no date", async () => {
    expect(await titles(course("Approved", "2026-05-20T00:00:00Z"), course("Approved", null))).toEqual([]);
  });
});
