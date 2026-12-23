import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/projects/lib/rollup-status.server", () => ({ loadProjectRollups: vi.fn() }));
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, currentTerm: vi.fn() };
});

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { loadProjectRollups } from "~/projects/lib/rollup-status.server";
import {
  runGetProjectOverview,
  ProjectNotFoundError,
} from "~/mcp/tools/get-project-overview";

const mockPrisma = prisma as unknown as {
  project: { findUnique: ReturnType<typeof vi.fn> };
  projectAssignment: { findMany: ReturnType<typeof vi.fn> };
  term: { findMany: ReturnType<typeof vi.fn> };
  epic: { findMany: ReturnType<typeof vi.fn> };
  task: { groupBy: ReturnType<typeof vi.fn> };
};

// Wide first-term window so "today" always falls in a sprint → deterministic.
const wideStart = new Date("2000-01-03T00:00:00Z"); // a Monday
const wideEnd = new Date("2100-01-01T00:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("project overview", () => {
  it("returns project + current-term roster + active sprint + counts", async () => {
    vi.mocked(currentTerm).mockResolvedValue({ id: "t1", code: "26S" } as never);
    mockPrisma.project.findUnique.mockResolvedValue({
      id: "p1",
      name: "Alpha",
      description: "Demo",
      status: "Active",
      imageUrl: null,
      repoUrls: ["https://github.com/dali/alpha"],
      overviewPageId: "pg-o",
      prdPageId: null,
      projectTerms: [
        { term: { code: "26S", sortKey: 2026.1, startDate: wideStart, endDate: wideEnd } },
        {
          term: {
            code: "26X",
            sortKey: 2026.2,
            startDate: new Date("2100-02-01T00:00:00Z"),
            endDate: new Date("2100-05-01T00:00:00Z"),
          },
        },
      ],
      partners: [{ partnerOrg: { id: "po1", name: "Acme" } }],
    });
    mockPrisma.projectAssignment.findMany.mockResolvedValue([
      {
        level: "P3",
        user: { id: "u1", firstName: "A", lastName: "B" },
        domain: { id: "d1", displayName: "Dev" },
      },
    ]);
    mockPrisma.epic.findMany.mockResolvedValue([
      { id: "e0", title: "Shipped", description: null },
      { id: "e1", title: "Onboarding", description: null },
    ]);
    vi.mocked(loadProjectRollups).mockResolvedValue({
      epics: new Map([
        ["e0", { computed: "Done", override: null, effective: "Done" }],
        ["e1", { computed: "InProgress", override: null, effective: "InProgress" }],
      ]),
      stories: new Map(),
    });
    mockPrisma.task.groupBy.mockResolvedValue([
      { status: "Todo", _count: { _all: 3 } },
      { status: "Done", _count: { _all: 5 } },
    ]);

    const out = await runGetProjectOverview({ projectId: "p1" });
    expect(out).toMatchObject({
      id: "p1",
      name: "Alpha",
      termCodes: ["26S", "26X"],
      partners: [{ id: "po1", name: "Acme" }],
      currentTermRoster: [{ userId: "u1", name: "A B", domain: "Dev", level: "P3" }],
      currentEpic: { id: "e1", title: "Onboarding", status: "InProgress" },
      taskCountByStatus: { Todo: 3, InProgress: 0, InReview: 0, Done: 5, Cancelled: 0 },
    });
    // Current sprint is the term-anchored week containing today.
    expect(out.activeSprint?.label).toMatch(/^Sprint \d+$/);
    expect(typeof out.activeSprint?.endsAt).toBe("string");
  });

  it("picks the current epic from epics that are not archived", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({
      id: "p1", name: "Alpha", description: null, status: "Active", imageUrl: null,
      repoUrls: [], overviewPageId: null, prdPageId: null, projectTerms: [], partners: [],
    });
    mockPrisma.epic.findMany.mockResolvedValue([]);
    await runGetProjectOverview({ projectId: "p1" });
    expect(mockPrisma.epic.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { projectId: "p1", archivedAt: null } }),
    );
  });

  describe("rostersByTerm", () => {
    const bare = {
      id: "p1", name: "Alpha", description: null, status: "Archived", imageUrl: null,
      repoUrls: [], overviewPageId: null, prdPageId: null, projectTerms: [], partners: [],
    };
    const TERMS: Record<string, { id: string; code: string; sortKey: number }> = {
      "22F": { id: "t22f", code: "22F", sortKey: 20224 },
      "23W": { id: "t23w", code: "23W", sortKey: 20231 },
      "24S": { id: "t24s", code: "24S", sortKey: 20242 },
    };
    const span = (code: string) => ({
      term: { code, sortKey: TERMS[code].sortKey, startDate: wideStart, endDate: wideStart },
    });
    const row = (code: string, id: string, level = "P1") => ({
      level,
      term: { code, sortKey: TERMS[code].sortKey },
      user: { id, firstName: id.toUpperCase(), lastName: "Lovelace" },
      domain: { id: "d1", displayName: "Design" },
    });

    beforeEach(() => {
      vi.mocked(currentTerm).mockResolvedValue({ id: "t-now", code: "27W" } as never);
      mockPrisma.project.findUnique.mockResolvedValue(bare);
      mockPrisma.epic.findMany.mockResolvedValue([]);
      mockPrisma.task.groupBy.mockResolvedValue([]);
      mockPrisma.term.findMany.mockImplementation(({ where }: { where: { code: { in: string[] } } }) =>
        Promise.resolve(where.code.in.flatMap((c) => (TERMS[c] ? [TERMS[c]] : []))),
      );
    });

    it("groups each requested term's roster under its code, empty when no one was staffed", async () => {
      mockPrisma.projectAssignment.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([row("22F", "ada", "P3"), row("23W", "bo"), row("22F", "cy")]);

      const out = await runGetProjectOverview({ projectId: "p1", terms: ["22F", "23W", "24S"] });
      expect(out.currentTermRoster).toEqual([]);
      expect(out.rostersByTerm).toEqual({
        "22F": [
          { userId: "ada", name: "ADA Lovelace", domain: "Design", level: "P3" },
          { userId: "cy", name: "CY Lovelace", domain: "Design", level: "P1" },
        ],
        "23W": [{ userId: "bo", name: "BO Lovelace", domain: "Design", level: "P1" }],
        "24S": [],
      });
      expect(mockPrisma.projectAssignment.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { projectId: "p1", termId: { in: ["t22f", "t23w", "t24s"] } },
          orderBy: [
            { level: "asc" },
            { user: { lastName: "asc" } },
            { user: { firstName: "asc" } },
            { userId: "asc" },
          ],
        }),
      );
    });

    it("keys rosters in term order, whatever order the codes came in", async () => {
      mockPrisma.projectAssignment.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
      const out = await runGetProjectOverview({ projectId: "p1", terms: ["24S", "22F", "23W"] });
      expect(Object.keys(out.rostersByTerm!)).toEqual(["22F", "23W", "24S"]);
    });

    it("dedupes repeated codes and accepts lowercase ones", async () => {
      mockPrisma.projectAssignment.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
      const out = await runGetProjectOverview({ projectId: "p1", terms: ["22F", "22f"] });
      expect(Object.keys(out.rostersByTerm!)).toEqual(["22F"]);
    });

    it("rejects an unknown term code instead of returning an empty roster", async () => {
      mockPrisma.projectAssignment.findMany.mockResolvedValue([]);
      await expect(runGetProjectOverview({ projectId: "p1", terms: ["22F", "99Q"] })).rejects.toMatchObject({
        status: 400,
        message: expect.stringContaining("99Q"),
      });
    });

    it("with allTerms, covers every term the project ran plus any term someone was staffed in", async () => {
      mockPrisma.project.findUnique.mockResolvedValue({ ...bare, projectTerms: [span("24S"), span("22F")] });
      mockPrisma.projectAssignment.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([row("23W", "bo"), row("22F", "ada")]);

      const out = await runGetProjectOverview({ projectId: "p1", allTerms: true });
      expect(out.rostersByTerm).toEqual({
        "22F": [{ userId: "ada", name: "ADA Lovelace", domain: "Design", level: "P1" }],
        "23W": [{ userId: "bo", name: "BO Lovelace", domain: "Design", level: "P1" }],
        "24S": [],
      });
      expect(mockPrisma.projectAssignment.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ where: { projectId: "p1" } }),
      );
      expect(mockPrisma.term.findMany).not.toHaveBeenCalled();
    });

    it("leaves rostersByTerm out and skips the query when no terms are asked for", async () => {
      mockPrisma.projectAssignment.findMany.mockResolvedValue([]);
      const out = await runGetProjectOverview({ projectId: "p1" });
      expect(out).not.toHaveProperty("rostersByTerm");
      expect(mockPrisma.projectAssignment.findMany).toHaveBeenCalledTimes(1);
    });
  });

  it("throws when the project is missing", async () => {
    vi.mocked(currentTerm).mockResolvedValue({ id: "t1", code: "26S" } as never);
    mockPrisma.project.findUnique.mockResolvedValue(null);
    await expect(
      runGetProjectOverview({ projectId: "nope" }),
    ).rejects.toBeInstanceOf(ProjectNotFoundError);
  });

  it.each([
    ["pattern:poster?c=plum", null],
    ["uploads/a.webp", "uploads/a.webp"],
  ])("returns imageUrl %s as %s", async (stored, expected) => {
    vi.mocked(currentTerm).mockResolvedValue(null as never);
    mockPrisma.project.findUnique.mockResolvedValue({
      id: "p1", name: "Alpha", description: null, status: "Active", imageUrl: stored,
      repoUrls: [], overviewPageId: null, prdPageId: null, projectTerms: [], partners: [],
    });
    mockPrisma.projectAssignment.findMany.mockResolvedValue([]);
    mockPrisma.epic.findMany.mockResolvedValue([]);
    mockPrisma.task.groupBy.mockResolvedValue([]);
    const out = await runGetProjectOverview({ projectId: "p1" });
    expect(out.imageUrl).toBe(expected);
  });
});
