import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({
  currentTerm: vi.fn(),
  getCoreAccessTermIds: vi.fn(),
  isLabMentor: vi.fn(),
  activeDomainLeadWhere: async () => ({}),
}));
vi.mock("~/hiring/lib/new-member-cohort.server", () => ({
  getNewMemberCohortIds: vi.fn(),
  isNewMemberCohort: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { currentTerm, getCoreAccessTermIds } from "~/lib/roles";
import { getNewMemberCohortIds, isNewMemberCohort } from "~/hiring/lib/new-member-cohort.server";
import {
  resolveDynamicQuery,
  listVisibleGroupIdsForUser,
  ensureFirstTermGroup,
  syncDefaultGroups,
} from "../groups.server";

const mockPrisma = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const TERM = "term-26F";
const COHORT = new Set(["new-project", "new-core", "new-unstaffed"]);

function assignments(rows: { userId: string; termId: string }[]) {
  return async (args: { where: { userId?: string; termId?: string } }) =>
    rows.filter(
      (r) =>
        (args.where.userId === undefined || r.userId === args.where.userId) &&
        (args.where.termId === undefined || r.termId === args.where.termId),
    );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(currentTerm).mockResolvedValue({ id: TERM } as never);
  vi.mocked(getCoreAccessTermIds).mockResolvedValue([]);
  vi.mocked(getNewMemberCohortIds).mockResolvedValue(COHORT);
  vi.mocked(isNewMemberCohort).mockImplementation(async (id: string) => COHORT.has(id));
  mockPrisma.projectAssignment!.findMany.mockImplementation(
    assignments([
      { userId: "new-project", termId: TERM },
      { userId: "returning", termId: TERM },
      { userId: "new-core", termId: "term-26S" },
    ]),
  );
  mockPrisma.coreAssignment!.findMany.mockImplementation(
    assignments([{ userId: "new-core", termId: TERM }]),
  );
});

describe("first-term group membership", () => {
  it("is the current term's staffed roster limited to the incoming hire cohort", async () => {
    expect((await resolveDynamicQuery("first_term")).sort()).toEqual(["new-core", "new-project"]);
    expect(getNewMemberCohortIds).toHaveBeenCalledWith(TERM);
  });

  it("is empty, and reads no cohort, when there is no current term", async () => {
    vi.mocked(currentTerm).mockResolvedValue(null as never);

    expect(await resolveDynamicQuery("first_term")).toEqual([]);
    expect(getNewMemberCohortIds).not.toHaveBeenCalled();
  });

  it("is empty when no hiring round has produced a hire", async () => {
    vi.mocked(getNewMemberCohortIds).mockResolvedValue(new Set());

    expect(await resolveDynamicQuery("first_term")).toEqual([]);
  });
});

describe("first-term group membership, resolved per user", () => {
  beforeEach(() => {
    mockPrisma.groupDefinition!.findMany.mockResolvedValue([
      {
        id: "g-first",
        name: "First-term members",
        type: "Dynamic",
        dynamicQuery: "first_term",
        staticMemberIds: [],
        systemKey: "first_term",
        archivedAt: null,
        boundTermIds: [],
      },
    ]);
    mockPrisma.term!.findMany.mockResolvedValue([]);
  });

  it("agrees with the forward resolver on who is in the group", async () => {
    const forward = (await resolveDynamicQuery("first_term")).sort();
    const inverse: string[] = [];
    for (const userId of ["new-project", "new-core", "new-unstaffed", "returning", "nobody"]) {
      const ids = await listVisibleGroupIdsForUser(userId);
      if (ids.some((g) => g.id === "g-first")) inverse.push(userId);
    }

    expect(inverse.sort()).toEqual(forward);
    expect(isNewMemberCohort).toHaveBeenCalledWith("new-project", TERM);
  });

  it("does not check the hire cohort for someone not staffed this term", async () => {
    expect(await listVisibleGroupIdsForUser("new-unstaffed")).toEqual([]);
    expect(isNewMemberCohort).not.toHaveBeenCalled();
  });

  it("does not check the hire cohort when no first-term group exists", async () => {
    mockPrisma.groupDefinition!.findMany.mockResolvedValue([]);

    await listVisibleGroupIdsForUser("new-project");

    expect(isNewMemberCohort).not.toHaveBeenCalled();
  });
});

describe("ensureFirstTermGroup", () => {
  it("upserts the system group by systemKey without overwriting an existing row", async () => {
    mockPrisma.groupDefinition!.upsert.mockResolvedValue({});

    await ensureFirstTermGroup();

    expect(mockPrisma.groupDefinition!.upsert).toHaveBeenCalledWith({
      where: { systemKey: "first_term" },
      update: {},
      create: {
        name: "First-term members",
        type: "Dynamic",
        dynamicQuery: "first_term",
        systemKey: "first_term",
      },
    });
  });

  it("is part of the default groups", async () => {
    mockPrisma.term!.findMany.mockResolvedValue([]);
    mockPrisma.project!.findMany.mockResolvedValue([]);
    mockPrisma.domain!.findMany.mockResolvedValue([]);
    mockPrisma.groupDefinition!.upsert.mockResolvedValue({});

    await syncDefaultGroups();

    const keys = mockPrisma.groupDefinition!.upsert.mock.calls.map(([args]) => args.where.systemKey);
    expect(keys).toContain("first_term");
  });
});
