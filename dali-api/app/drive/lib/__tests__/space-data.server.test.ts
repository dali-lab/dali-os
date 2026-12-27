import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    project: { findMany: vi.fn(), count: vi.fn(), findUnique: vi.fn() },
    educationOffering: { findMany: vi.fn(), count: vi.fn(), findUnique: vi.fn() },
    page: { groupBy: vi.fn() },
    projectFile: { groupBy: vi.fn() },
    coreAssignment: { findMany: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/s3.server", () => ({
  isS3Configured: () => true,
  getDownloadUrl: vi.fn(async (key: string) => `https://signed.example/${key}`),
}));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));
vi.mock("~/lib/reference-cache.server", () => ({ cachedTerms: vi.fn() }));
vi.mock("~/drive/lib/drive-hub.server", () => ({ loadEducationWorkspaces: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { cachedTerms } from "~/lib/reference-cache.server";
import { loadEducationWorkspaces } from "~/drive/lib/drive-hub.server";
import { loadPastSpaces, loadSpaceFacts, loadSpacesColumn } from "../space-data.server";

const db = prisma as any;
const term = (code: string, sortKey: number, start: string, end: string) => ({ id: code, code, sortKey, startDate: new Date(start), endDate: new Date(end) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(currentTerm).mockResolvedValue({ id: "t-now" } as never);
  vi.mocked(cachedTerms).mockResolvedValue([term("26S", 262, "2026-03-25", "2026-06-10"), term("25F", 254, "2025-09-15", "2025-12-05")] as never);
  db.project.findMany.mockResolvedValue([]);
  db.project.count.mockResolvedValue(0);
  db.educationOffering.findMany.mockResolvedValue([]);
  db.educationOffering.count.mockResolvedValue(0);
  db.page.groupBy.mockResolvedValue([]);
  db.projectFile.groupBy.mockResolvedValue([]);
  db.user.findMany.mockResolvedValue([]);
  vi.mocked(loadEducationWorkspaces).mockResolvedValue([]);
});

describe("loadSpacesColumn", () => {
  it("lists the viewer's current-term projects and courses, never ended ones", async () => {
    db.project.findMany.mockResolvedValue([{ id: "p1", name: "Bike Share", iconEmoji: "🚲" }]);
    db.educationOffering.findMany.mockResolvedValue([{ id: "o1", title: "Intro", iconEmoji: null }]);
    const out = await loadSpacesColumn({ userId: "u1", isCore: false, termId: null });
    expect(out.projects).toEqual([{ id: "p1", name: "Bike Share", iconEmoji: "🚲" }]);
    expect(out.courses).toEqual([{ id: "o1", name: "Intro", iconEmoji: null }]);
    expect(db.project.findMany.mock.calls[0][0].where).toEqual({
      status: { not: "Archived" },
      assignments: { some: { userId: "u1", termId: "t-now" } },
    });
    expect(db.educationOffering.findMany.mock.calls[0][0].where.status).toEqual({ not: "Archived" });
    expect(db.educationOffering.findMany.mock.calls[0][0].where.OR).toEqual([
      { instructors: { some: { userId: "u1" } } },
      { applications: { some: { applicantUserId: "u1", status: "Approved" } } },
    ]);
  });

  it("uses the selected term over the current one", async () => {
    await loadSpacesColumn({ userId: "u1", isCore: false, termId: "t-picked" });
    expect(db.project.findMany.mock.calls[0][0].where.assignments).toEqual({ some: { userId: "u1", termId: "t-picked" } });
  });

  it("counts the other live projects that term, not the viewer's own", async () => {
    db.project.count.mockResolvedValueOnce(12);
    const out = await loadSpacesColumn({ userId: "u1", isCore: false, termId: null });
    expect(out.allProjectsCount).toBe(12);
    const where = db.project.count.mock.calls[0][0].where;
    expect(where.status).toEqual({ not: "Archived" });
    expect(where.projectTerms).toEqual({ some: { termId: "t-now" } });
    expect(where.assignments).toEqual({ none: { userId: "u1", termId: "t-now" } });
  });

  it("counts every course drive for Core and Admin, under the same term as the drive", async () => {
    vi.mocked(loadEducationWorkspaces).mockResolvedValue([
      { key: "o1", label: "Intro", kind: "education" },
      { key: "o2", label: "Design", kind: "education" },
    ]);
    const out = await loadSpacesColumn({ userId: "u1", isCore: true, termId: "t-picked" });
    expect(out.allCoursesCount).toBe(2);
    expect(loadEducationWorkspaces).toHaveBeenCalledWith({ userId: "u1", isCore: true, termId: "t-picked" });
  });

  it("gives everyone else no All courses count and skips the lookup", async () => {
    const out = await loadSpacesColumn({ userId: "u1", isCore: false, termId: null });
    expect(out.allCoursesCount).toBe(0);
    expect(loadEducationWorkspaces).not.toHaveBeenCalled();
  });

  it("shows the Core space to Core and Admin only", async () => {
    expect((await loadSpacesColumn({ userId: "u1", isCore: true, termId: null })).showCore).toBe(true);
    expect((await loadSpacesColumn({ userId: "u1", isCore: false, termId: null })).showCore).toBe(false);
  });

  it("counts the Past spaces the viewer can open: everything for Core, only their own otherwise", async () => {
    db.project.count.mockImplementation(async ({ where }: any) => (where.status === "Archived" ? (where.OR ? 2 : 9) : 0));
    db.educationOffering.count.mockImplementation(async ({ where }: any) => (where.status === "Archived" ? (where.OR ? 1 : 4) : 0));
    expect((await loadSpacesColumn({ userId: "u1", isCore: false, termId: null })).pastCount).toBe(3);
    expect((await loadSpacesColumn({ userId: "u1", isCore: true, termId: null })).pastCount).toBe(13);
    const archivedCall = db.project.count.mock.calls.find((c: any) => c[0].where.status === "Archived" && c[0].where.OR);
    expect(archivedCall[0].where.OR).toEqual([{ assignments: { some: { userId: "u1" } } }, { projectTerms: { some: { piUserId: "u1" } } }]);
  });
});

describe("loadPastSpaces", () => {
  const archivedProject = {
    id: "p1",
    name: "Bike Share",
    iconEmoji: null,
    projectTerms: [{ term: { code: "25F", sortKey: 254 } }, { term: { code: "26S", sortKey: 262 } }],
    assignments: [
      { userId: "u1", term: { sortKey: 254 } },
      { userId: "u2", term: { sortKey: 262 } },
      { userId: "u3", term: { sortKey: 262 } },
      { userId: "u2", term: { sortKey: 262 } },
    ],
  };

  it("names the term a project ended in, its last team and live items, and whether the viewer was on it", async () => {
    db.project.findMany.mockResolvedValue([archivedProject]);
    db.page.groupBy.mockResolvedValue([{ workspaceType: "Project", workspaceId: "p1", _count: { _all: 30 } }]);
    db.projectFile.groupBy.mockResolvedValue([{ projectId: "p1", workspaceType: null, workspaceId: null, _count: { _all: 12 } }]);
    const [space] = await loadPastSpaces({ userId: "u1", isCore: false });
    expect(space).toMatchObject({ id: "p1", kind: "project", endedTerm: "26S", members: 2, items: 42, mine: true, scope: "projects" });
  });

  it("sends a Core viewer who was never on the project through All projects", async () => {
    db.project.findMany.mockResolvedValue([archivedProject]);
    const [space] = await loadPastSpaces({ userId: "core", isCore: true });
    expect(space).toMatchObject({ mine: false, scope: "projects-all" });
  });

  it("reads only archived spaces and, for a non-Core viewer, only ones they were on", async () => {
    await loadPastSpaces({ userId: "u1", isCore: false });
    expect(db.project.findMany.mock.calls[0][0].where).toEqual({
      status: "Archived",
      OR: [{ assignments: { some: { userId: "u1" } } }, { projectTerms: { some: { piUserId: "u1" } } }],
    });
    expect(db.educationOffering.findMany.mock.calls[0][0].where).toEqual({
      status: "Archived",
      OR: [{ instructors: { some: { userId: "u1" } } }, { applications: { some: { applicantUserId: "u1", status: "Approved" } } }],
    });
    await loadPastSpaces({ userId: "core", isCore: true });
    expect(db.project.findMany.mock.calls[1][0].where).toEqual({ status: "Archived" });
  });

  it("dates a course by the term its run ended in and counts its approved students", async () => {
    db.educationOffering.findMany.mockResolvedValue([
      {
        id: "o1",
        title: "Intro",
        iconEmoji: null,
        startsAt: new Date("2026-04-01"),
        endsAt: new Date("2026-05-20"),
        instructors: [{ userId: "i1" }],
        applications: [{ applicantUserId: "u1" }, { applicantUserId: "u2" }],
      },
    ]);
    db.page.groupBy.mockResolvedValue([{ workspaceType: "EducationOffering", workspaceId: "o1", _count: { _all: 5 } }]);
    const [space] = await loadPastSpaces({ userId: "u1", isCore: false });
    expect(space).toMatchObject({ kind: "course", endedTerm: "26S", members: 2, items: 5, mine: true, scope: "education" });
  });

  it("leaves a course with no dates undated", async () => {
    db.educationOffering.findMany.mockResolvedValue([
      { id: "o2", title: "Old", iconEmoji: null, startsAt: null, endsAt: null, instructors: [], applications: [] },
    ]);
    const [space] = await loadPastSpaces({ userId: "core", isCore: true });
    expect(space).toMatchObject({ endedTerm: null, endedSortKey: 0, mine: false });
  });
});

describe("loadSpaceFacts", () => {
  it("gives a project its start term, active partner and last team", async () => {
    db.project.findUnique.mockResolvedValue({
      name: "Bike Share",
      iconEmoji: null,
      projectTerms: [{ term: { code: "26S", sortKey: 262 } }, { term: { code: "25F", sortKey: 254 } }],
      assignments: [
        { userId: "u1", term: { sortKey: 262 } },
        { userId: "u2", term: { sortKey: 254 } },
      ],
      partners: [{ partnerOrg: { name: "Hanover Parks" } }],
    });
    db.user.findMany.mockResolvedValue([{ id: "u1", firstName: "Ada", lastName: "Lovelace", photoUrl: null }]);
    expect(await loadSpaceFacts("project", "p1")).toEqual({
      kind: "project",
      name: "Bike Share",
      iconEmoji: null,
      startTerm: "25F",
      partnerName: "Hanover Parks",
      members: [{ id: "u1", name: "Ada Lovelace", photoUrl: null }],
      memberCount: 1,
    });
    expect(db.project.findUnique.mock.calls[0][0].select.partners.where).toEqual({ endedAt: null });
  });

  it("signs uploaded member photos instead of passing the stored key", async () => {
    db.project.findUnique.mockResolvedValue({
      name: "Bike Share",
      iconEmoji: null,
      projectTerms: [{ term: { code: "26S", sortKey: 262 } }],
      assignments: [{ userId: "u1", term: { sortKey: 262 } }],
      partners: [],
    });
    db.user.findMany.mockResolvedValue([{ id: "u1", firstName: "Ada", lastName: "Lovelace", photoUrl: "uploads/ada.png" }]);
    const facts = await loadSpaceFacts("project", "p1");
    expect(facts?.members).toEqual([{ id: "u1", name: "Ada Lovelace", photoUrl: "https://signed.example/uploads/ada.png" }]);
  });

  it("states no partner when there is none", async () => {
    db.project.findUnique.mockResolvedValue({ name: "X", iconEmoji: null, projectTerms: [], assignments: [], partners: [] });
    expect(await loadSpaceFacts("project", "p1")).toMatchObject({ startTerm: null, partnerName: null, memberCount: 0 });
  });

  it("counts a course's instructors and approved students once each", async () => {
    db.educationOffering.findUnique.mockResolvedValue({
      title: "Intro",
      iconEmoji: null,
      startsAt: new Date("2026-04-01"),
      instructors: [{ userId: "a" }],
      applications: [{ applicantUserId: "a" }, { applicantUserId: "b" }],
    });
    expect(await loadSpaceFacts("course", "o1")).toMatchObject({ kind: "course", startTerm: "26S", memberCount: 2 });
  });

  it("counts Core by the current term's assignments", async () => {
    db.coreAssignment.findMany.mockResolvedValue([{ userId: "a" }, { userId: "a" }, { userId: "b" }]);
    expect(await loadSpaceFacts("core", null)).toMatchObject({ kind: "core", name: "Core", memberCount: 2 });
    expect(db.coreAssignment.findMany.mock.calls[0][0].where).toEqual({ termId: "t-now" });
  });

  it("returns nothing for a missing space or a missing id", async () => {
    db.project.findUnique.mockResolvedValue(null);
    expect(await loadSpaceFacts("project", "nope")).toBeNull();
    expect(await loadSpaceFacts("course", null)).toBeNull();
  });
});
