import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, currentTerm: vi.fn() };
});

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { runListProjects, LIST_PROJECTS_TOOL } from "~/mcp/tools/list-projects";
import { validateInput, type JsonSchema } from "~/lib/mcp-input";

const mockPrisma = prisma as unknown as {
  project: { findMany: ReturnType<typeof vi.fn>; count: ReturnType<typeof vi.fn> };
  projectAssignment: { findMany: ReturnType<typeof vi.fn> };
  term: { findMany: ReturnType<typeof vi.fn> };
  task: { groupBy: ReturnType<typeof vi.fn> };
};

const TERMS: Record<string, { id: string; code: string; sortKey: number }> = {
  "22F": { id: "t22f", code: "22F", sortKey: 20224 },
  "23W": { id: "t23w", code: "23W", sortKey: 20231 },
  "23S": { id: "t23s", code: "23S", sortKey: 20232 },
  "23X": { id: "t23x", code: "23X", sortKey: 20233 },
  "23F": { id: "t23f", code: "23F", sortKey: 20234 },
};

const byTerms = (ids: string[]) => ({
  OR: [
    { projectTerms: { some: { termId: { in: ids } } } },
    { assignments: { some: { termId: { in: ids } } } },
  ],
});

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.project.count = vi.fn().mockResolvedValue(0);
  mockPrisma.term.findMany.mockImplementation(({ where }: { where: { code: { in: string[] } } }) =>
    Promise.resolve(where.code.in.flatMap((c) => (TERMS[c] ? [TERMS[c]] : []))),
  );
});

describe("list_projects", () => {
  it("scope is read (mirrors the member-browsable web hub)", () => {
    expect(LIST_PROJECTS_TOOL.requiredScope).toBe("mcp:read");
  });

  it("returns the full directory with callerStaffed flags and sorted term codes", async () => {
    mockPrisma.project.findMany.mockResolvedValue([
      {
        id: "p1",
        name: "DALI OS",
        status: "Active",
        projectTerms: [
          { term: { code: "26X", sortKey: 2 } },
          { term: { code: "26S", sortKey: 1 } },
        ],
        partners: [],
      },
      {
        id: "p2",
        name: "MakeOS",
        status: "Active",
        projectTerms: [{ term: { code: "26X", sortKey: 2 } }],
        partners: [{ partnerOrg: { id: "org1", name: "Make Co" } }],
      },
    ]);
    mockPrisma.projectAssignment.findMany.mockResolvedValue([{ projectId: "p1" }]);

    const out = await runListProjects("u1", {});
    expect(out.projects).toEqual([
      {
        id: "p1",
        name: "DALI OS",
        status: "Active",
        termCodes: ["26S", "26X"],
        partnerOrgs: [],
        callerStaffed: true,
      },
      {
        id: "p2",
        name: "MakeOS",
        status: "Active",
        termCodes: ["26X"],
        partnerOrgs: [{ id: "org1", name: "Make Co" }],
        callerStaffed: false,
      },
    ]);
  });

  it("passes a status filter through", async () => {
    mockPrisma.project.findMany.mockResolvedValue([]);
    mockPrisma.projectAssignment.findMany.mockResolvedValue([]);
    await runListProjects("u1", { status: ["Active"] });
    expect(mockPrisma.project.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: { in: ["Active"] } } }),
    );
  });

  it("filters to projects that ran or had someone staffed in any of the given terms", async () => {
    mockPrisma.project.findMany.mockResolvedValue([]);
    mockPrisma.projectAssignment.findMany.mockResolvedValue([]);
    await runListProjects("u1", { terms: ["22F", "23w"] });
    const where = byTerms(["t22f", "t23w"]);
    expect(mockPrisma.project.findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
    expect(mockPrisma.project.count).toHaveBeenCalledWith({ where });
  });

  it("rejects an unknown term code instead of returning no projects", async () => {
    await expect(runListProjects("u1", { terms: ["22F", "99Q"] })).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining("99Q"),
    });
    expect(mockPrisma.project.findMany).not.toHaveBeenCalled();
  });

  it("combines status and term filters", async () => {
    mockPrisma.project.findMany.mockResolvedValue([]);
    mockPrisma.projectAssignment.findMany.mockResolvedValue([]);
    await runListProjects("u1", { status: ["Archived"], terms: ["22F"] });
    expect(mockPrisma.project.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: { in: ["Archived"] }, ...byTerms(["t22f"]) },
      }),
    );
  });

  it("rejects an empty or oversized term list via the schema", () => {
    const schema = LIST_PROJECTS_TOOL.inputSchema as JsonSchema;
    expect(validateInput({ terms: [] }, schema).ok).toBe(false);
    expect(validateInput({ terms: Array.from({ length: 61 }, (_, i) => `t${i}`) }, schema).ok).toBe(false);
    expect(validateInput({ terms: ["22F"] }, schema).ok).toBe(true);
  });

  describe("withRosters", () => {
    const project = (id: string) => ({ id, name: id, status: "Archived", projectTerms: [], partners: [] });
    const row = (projectId: string, code: string, userId: string) => ({
      projectId,
      level: "P1",
      term: { code },
      user: { id: userId, firstName: userId.toUpperCase(), lastName: "Lovelace" },
      domain: { displayName: "Design" },
    });

    it("adds each project's roster per requested term, in term order, from one query", async () => {
      mockPrisma.project.findMany.mockResolvedValue([project("p1"), project("p2")]);
      mockPrisma.projectAssignment.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([row("p1", "22F", "ada"), row("p2", "23W", "bo"), row("p1", "23W", "cy")]);

      const out = await runListProjects("u1", { terms: ["23W", "22F"], withRosters: true });
      expect(out.projects.map((p) => p.rostersByTerm)).toEqual([
        {
          "22F": [{ userId: "ada", name: "ADA Lovelace", domain: "Design", level: "P1" }],
          "23W": [{ userId: "cy", name: "CY Lovelace", domain: "Design", level: "P1" }],
        },
        { "22F": [], "23W": [{ userId: "bo", name: "BO Lovelace", domain: "Design", level: "P1" }] },
      ]);
      expect(Object.keys(out.projects[0].rostersByTerm!)).toEqual(["22F", "23W"]);
      expect(mockPrisma.projectAssignment.findMany).toHaveBeenCalledTimes(2);
      expect(mockPrisma.projectAssignment.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ where: { projectId: { in: ["p1", "p2"] }, termId: { in: ["t22f", "t23w"] } } }),
      );
    });

    it("leaves rostersByTerm out without the flag", async () => {
      mockPrisma.project.findMany.mockResolvedValue([project("p1")]);
      mockPrisma.projectAssignment.findMany.mockResolvedValue([]);
      const out = await runListProjects("u1", { terms: ["22F"] });
      expect(out.projects[0]).not.toHaveProperty("rostersByTerm");
      expect(mockPrisma.projectAssignment.findMany).toHaveBeenCalledTimes(1);
    });

    it("needs terms", async () => {
      await expect(runListProjects("u1", { withRosters: true })).rejects.toMatchObject({ status: 400 });
      expect(mockPrisma.project.findMany).not.toHaveBeenCalled();
    });

    it("takes at most 4 terms", async () => {
      await expect(
        runListProjects("u1", { terms: ["22F", "23W", "23S", "23X", "23F"], withRosters: true }),
      ).rejects.toMatchObject({ status: 400 });
      expect(mockPrisma.project.findMany).not.toHaveBeenCalled();
    });
  });

  it("no filter → no where clause (all statuses, matching the hub's archive view)", async () => {
    mockPrisma.project.findMany.mockResolvedValue([]);
    mockPrisma.projectAssignment.findMany.mockResolvedValue([]);
    await runListProjects("u1", {});
    expect(mockPrisma.project.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: undefined }),
    );
  });

  it("pages by offset with an id tiebreak and a real total", async () => {
    const row = (id: string) => ({ id, name: id, status: "Active", projectTerms: [], partners: [] });
    mockPrisma.projectAssignment.findMany.mockResolvedValue([]);
    mockPrisma.project.count.mockResolvedValue(3);
    mockPrisma.project.findMany.mockResolvedValueOnce([row("a"), row("b")]);
    const first = await runListProjects("u1", { limit: 1 });
    expect(first.projects.map((p) => p.id)).toEqual(["a"]);
    expect(first.page).toMatchObject({ hasMore: true, limit: 1, total: 3 });
    expect(mockPrisma.project.findMany.mock.calls[0][0].orderBy.at(-1)).toEqual({ id: "asc" });

    mockPrisma.project.findMany.mockResolvedValueOnce([row("b"), row("c")]);
    const second = await runListProjects("u1", { limit: 2, cursor: first.page.nextCursor! });
    expect(mockPrisma.project.findMany.mock.calls[1][0]).toMatchObject({ skip: 1, take: 3 });
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it("rejects a bad cursor", async () => {
    await expect(runListProjects("u1", { cursor: "nope" })).rejects.toThrow(/Invalid cursor/);
  });

  describe("mine", () => {
    const WIDE_TERM = {
      term: {
        code: "26S",
        startDate: new Date("2000-01-03T00:00:00Z"),
        endDate: new Date("2100-01-01T00:00:00Z"),
        sortKey: 1,
      },
    };

    it("returns only the caller's staffed projects with current-term detail, not the directory", async () => {
      vi.mocked(currentTerm).mockResolvedValue({ id: "t1", code: "26S" } as never);
      mockPrisma.projectAssignment.findMany.mockResolvedValue([
        { projectId: "p1", termId: "t1", level: "P3", term: { code: "26S" }, domain: { displayName: "Fullstack Dev" } },
        { projectId: "p2", termId: "t-old", level: "P2", term: { code: "25F" }, domain: { displayName: "Design" } },
      ]);
      mockPrisma.project.findMany.mockResolvedValue([
        { id: "p1", name: "Alpha", status: "Active", imageUrl: null, projectTerms: [WIDE_TERM] },
        { id: "p2", name: "Beta", status: "Active", imageUrl: null, projectTerms: [] },
      ]);
      mockPrisma.task.groupBy.mockResolvedValue([{ projectId: "p1", _count: { _all: 7 } }]);

      const out = (await runListProjects("u1", { mine: true })) as { projects: Record<string, unknown>[] };
      expect(out).not.toHaveProperty("page");
      expect(out.projects).toHaveLength(2);
      expect(out.projects[0]).toMatchObject({
        id: "p1",
        currentTermAssignment: { termCode: "26S", domainName: "Fullstack Dev", level: "P3" },
        openTaskCount: 7,
      });
      expect(out.projects[1]).toMatchObject({ id: "p2", currentTermAssignment: null, activeSprint: null, openTaskCount: 0 });
      expect(mockPrisma.projectAssignment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ userId: "u1" }) }),
      );
      expect(mockPrisma.project.count).not.toHaveBeenCalled();
    });

    it("returns an empty list when the caller has no assignments", async () => {
      vi.mocked(currentTerm).mockResolvedValue({ id: "t1", code: "26S" } as never);
      mockPrisma.projectAssignment.findMany.mockResolvedValue([]);
      await expect(runListProjects("u1", { mine: true })).resolves.toEqual({ projects: [] });
    });

    it("limits to the current term with currentTermOnly", async () => {
      vi.mocked(currentTerm).mockResolvedValue({ id: "t1", code: "26S" } as never);
      mockPrisma.projectAssignment.findMany.mockResolvedValue([]);
      await runListProjects("u1", { mine: true, currentTermOnly: true });
      expect(mockPrisma.projectAssignment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ termId: "t1" }) }),
      );
    });
  });
});
