import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { getNewMemberCohortIds, getNewMemberIdsForTerm, isNewMemberCohort } from "~/hiring/lib/new-member-cohort.server";

const mockPrisma = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const ACCEPTED = {
  applicationCycle: { applicants: { in: ["Students", "Interns"] } },
  domainApplications: {
    some: { selected: true, decisions: { some: { stage: "Released", type: "Accepted" } } },
  },
};

const earlierThan = (sortKey: number) => ({
  OR: [
    {
      projectAssignments: {
        some: { term: { sortKey: { lt: sortKey } }, domain: { isInternProgram: false } },
      },
    },
    { coreAssignments: { some: { term: { sortKey: { lt: sortKey } } } } },
  ],
});

beforeEach(() => {
  vi.resetAllMocks();
  mockPrisma.term!.findUnique.mockResolvedValue({ sortKey: 20264 });
  vi.mocked(currentTerm).mockResolvedValue({ id: "t-now", sortKey: 20271 } as never);
});

describe("getNewMemberCohortIds", () => {
  it("counts every Students or Interns hire, from any cycle, with a released acceptance", async () => {
    mockPrisma.application!.findMany.mockResolvedValue([]);

    await getNewMemberCohortIds("t-26F");

    expect(mockPrisma.application!.findMany).toHaveBeenCalledWith({
      where: ACCEPTED,
      select: { userId: true },
      distinct: ["userId"],
    });
  });

  it("drops hires with Core or non-intern project staffing before the term", async () => {
    mockPrisma.application!.findMany.mockResolvedValue([
      { userId: "started-this-term" },
      { userId: "earlier-cycle-starting-now" },
      { userId: "staffed-last-term" },
    ]);
    mockPrisma.user!.findMany.mockResolvedValue([{ id: "staffed-last-term" }]);

    const ids = await getNewMemberCohortIds("t-26F");

    expect(ids).toEqual(new Set(["started-this-term", "earlier-cycle-starting-now"]));
    expect(mockPrisma.term!.findUnique).toHaveBeenCalledWith({
      where: { id: "t-26F" },
      select: { sortKey: true },
    });
    expect(mockPrisma.user!.findMany).toHaveBeenCalledWith({
      where: {
        id: { in: ["started-this-term", "earlier-cycle-starting-now", "staffed-last-term"] },
        ...earlierThan(20264),
      },
      select: { id: true },
    });
  });

  it("uses the current term when none is given", async () => {
    mockPrisma.application!.findMany.mockResolvedValue([{ userId: "u1" }]);
    mockPrisma.user!.findMany.mockResolvedValue([]);

    await getNewMemberCohortIds();

    expect(mockPrisma.user!.findMany.mock.calls[0]![0].where).toMatchObject(earlierThan(20271));
  });

  it("counts any earlier staffing when there are no terms", async () => {
    vi.mocked(currentTerm).mockResolvedValue(null as never);
    mockPrisma.application!.findMany.mockResolvedValue([{ userId: "u1" }]);
    mockPrisma.user!.findMany.mockResolvedValue([]);

    await getNewMemberCohortIds();

    expect(mockPrisma.user!.findMany.mock.calls[0]![0].where.OR).toEqual([
      { projectAssignments: { some: { domain: { isInternProgram: false } } } },
      { coreAssignments: { some: {} } },
    ]);
  });

  it("is empty, without the staffing read, when nobody has been accepted", async () => {
    mockPrisma.application!.findMany.mockResolvedValue([]);

    expect(await getNewMemberCohortIds("t-26F")).toEqual(new Set());
    expect(mockPrisma.user!.findMany).not.toHaveBeenCalled();
  });
});

describe("getNewMemberIdsForTerm", () => {
  const app = (userId: string, startTermId: string | null, termId: string | null = "t-26S", startTermIds: string[] = []) => ({
    userId,
    startTermId,
    applicationCycle: { termId, startTermIds },
  });

  it("takes new hires who start in the term or are staffed in it, once each", async () => {
    mockPrisma.application!.findMany.mockResolvedValue([
      app("picked", "t-26F"),
      app("picked", "t-26F"),
      app("cycle-term", null, "t-26F"),
      app("only-option", null, "t-26S", ["t-26F"]),
      app("deferred", "t-27W", "t-26F"),
      app("staffed-early", "t-27W"),
      app("core", null),
    ]);
    mockPrisma.user!.findMany.mockResolvedValue([]);
    mockPrisma.projectAssignment!.findMany.mockResolvedValue([{ userId: "staffed-early" }, { userId: "picked" }]);
    mockPrisma.coreAssignment!.findMany.mockResolvedValue([{ userId: "core" }]);

    expect((await getNewMemberIdsForTerm("t-26F")).sort()).toEqual([
      "core",
      "cycle-term",
      "only-option",
      "picked",
      "staffed-early",
    ]);
  });

  it("only looks at people in the new member cohort", async () => {
    mockPrisma.application!.findMany
      .mockResolvedValueOnce([{ userId: "new" }, { userId: "returning" }])
      .mockResolvedValueOnce([app("new", "t-26F")]);
    mockPrisma.user!.findMany.mockResolvedValue([{ id: "returning" }]);
    mockPrisma.projectAssignment!.findMany.mockResolvedValue([]);
    mockPrisma.coreAssignment!.findMany.mockResolvedValue([]);

    expect(await getNewMemberIdsForTerm("t-26F")).toEqual(["new"]);
    const userId = { in: ["new"] };
    expect(mockPrisma.application!.findMany.mock.calls[1]![0].where).toEqual({ userId, ...ACCEPTED });
    expect(mockPrisma.projectAssignment!.findMany.mock.calls[0]![0].where).toEqual({ termId: "t-26F", userId });
    expect(mockPrisma.coreAssignment!.findMany.mock.calls[0]![0].where).toEqual({ termId: "t-26F", userId });
  });

  it("is empty when nobody is new", async () => {
    mockPrisma.application!.findMany.mockResolvedValue([]);
    expect(await getNewMemberIdsForTerm("t-26F")).toEqual([]);
    expect(mockPrisma.projectAssignment!.findMany).not.toHaveBeenCalled();
  });
});

describe("isNewMemberCohort", () => {
  it("is true for a hire with no earlier non-intern staffing", async () => {
    mockPrisma.application!.findFirst.mockResolvedValue({ id: "app" });
    mockPrisma.user!.findFirst.mockResolvedValue(null);

    expect(await isNewMemberCohort("u1", "t-26F")).toBe(true);
    expect(mockPrisma.application!.findFirst).toHaveBeenCalledWith({
      where: { userId: "u1", ...ACCEPTED },
      select: { id: true },
    });
    expect(mockPrisma.user!.findFirst).toHaveBeenCalledWith({
      where: { id: "u1", ...earlierThan(20264) },
      select: { id: true },
    });
  });

  it("is false for a hire staffed in an earlier term", async () => {
    mockPrisma.application!.findFirst.mockResolvedValue({ id: "app" });
    mockPrisma.user!.findFirst.mockResolvedValue({ id: "u1" });

    expect(await isNewMemberCohort("u1", "t-26F")).toBe(false);
  });

  it("is false, without the staffing read, for someone never accepted", async () => {
    mockPrisma.application!.findFirst.mockResolvedValue(null);

    expect(await isNewMemberCohort("u1", "t-26F")).toBe(false);
    expect(mockPrisma.user!.findFirst).not.toHaveBeenCalled();
  });
});
