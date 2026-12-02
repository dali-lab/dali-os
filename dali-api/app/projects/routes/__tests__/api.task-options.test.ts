import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), requireProjectEditAccess: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn(), isCore: vi.fn() }));
vi.mock("~/projects/lib/project-team.server", () => ({ resolveProjectTeam: vi.fn() }));
vi.mock("~/projects/lib/core-board.server", () => ({ getCoreBoardProject: vi.fn() }));
vi.mock("~/projects/lib/education-board.server", () => ({
  getEducationBoardProject: vi.fn(),
  isCurrentTermInstructor: vi.fn(),
}));
vi.mock("~/projects/lib/task-sprint.server", () => ({ isProductTrackingOn: vi.fn() }));
vi.mock("~/projects/lib/task-composer-options.server", () => ({ loadComposerBoardOptions: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));

import { requireAuth, requireProjectEditAccess } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { currentTerm, isCore } from "~/lib/roles";
import { resolveProjectTeam } from "~/projects/lib/project-team.server";
import { getCoreBoardProject } from "~/projects/lib/core-board.server";
import { getEducationBoardProject, isCurrentTermInstructor } from "~/projects/lib/education-board.server";
import { isProductTrackingOn } from "~/projects/lib/task-sprint.server";
import { loadComposerBoardOptions } from "~/projects/lib/task-composer-options.server";
import { loader } from "~/projects/routes/api.task-options";

const mockPrisma = prisma as unknown as {
  project: { findMany: ReturnType<typeof vi.fn>; findUnique: ReturnType<typeof vi.fn> };
  projectAssignment: { findMany: ReturnType<typeof vi.fn> };
  user: { findMany: ReturnType<typeof vi.fn> };
};

function get(query = "") {
  const request = new Request(`http://localhost/api/task-options${query}`);
  return loader({ request, params: {} } as never) as Promise<Response>;
}

const person = (id: string, firstName: string, termId: string, sortKey: number) => ({
  termId,
  term: { sortKey },
  user: { id, firstName, lastName: "Park" },
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(currentTerm).mockResolvedValue({ id: "t2" } as never);
  mockPrisma.project.findMany = vi.fn().mockResolvedValue([{ id: "p1", name: "Campus Compost" }]);
  mockPrisma.project.findUnique = vi.fn().mockResolvedValue({ kind: "Standard" });
  mockPrisma.projectAssignment.findMany = vi.fn().mockResolvedValue([]);
  vi.mocked(getCoreBoardProject).mockResolvedValue({ id: "core", name: "Core" });
  vi.mocked(getEducationBoardProject).mockResolvedValue({ id: "edu", name: "Education" });
  vi.mocked(isCurrentTermInstructor).mockResolvedValue(false);
  vi.mocked(isProductTrackingOn).mockResolvedValue(true);
  vi.mocked(loadComposerBoardOptions).mockResolvedValue({
    kind: "Standard",
    sprint: { number: 6, startsOn: "2026-11-30T00:00:00.000Z" },
    defaultDueAt: "2026-12-06T00:00:00.000Z",
    stories: [{ id: "s1", title: "Sign up", epicTitle: "Onboarding" }],
    offerings: [],
  });
});

const CORE = { id: "core", name: "Core taskboard", kind: "CoreBoard", section: "lab" };
const EDUCATION = { id: "edu", name: "Education taskboard", kind: "EducationBoard", section: "lab" };
const COMPOST = { id: "p1", name: "Campus Compost", kind: "Standard" };

describe("GET /api/task-options", () => {
  it("limits members to active projects they're assigned to", async () => {
    const res = await get();
    expect(await res.json()).toEqual({ projects: [{ ...COMPOST, section: "yours" }] });
    expect(mockPrisma.project.findMany.mock.calls[0]![0].where).toEqual({
      status: "Active",
      kind: "Standard",
      assignments: { some: { userId: "u1" } },
    });
  });

  it("never offers the lab boards to a plain member", async () => {
    await get();
    expect(getCoreBoardProject).not.toHaveBeenCalled();
    expect(getEducationBoardProject).not.toHaveBeenCalled();
  });

  it("offers the Education board to a current-term instructor, ahead of their projects", async () => {
    vi.mocked(isCurrentTermInstructor).mockResolvedValue(true);
    expect((await (await get()).json()).projects).toEqual([EDUCATION, { ...COMPOST, section: "yours" }]);
    expect(getCoreBoardProject).not.toHaveBeenCalled();
  });

  it("holds the Education board back from instructors until product tracking is on", async () => {
    vi.mocked(isCurrentTermInstructor).mockResolvedValue(true);
    vi.mocked(isProductTrackingOn).mockResolvedValue(false);
    expect((await (await get()).json()).projects).toEqual([{ ...COMPOST, section: "yours" }]);
  });

  it("gives Core both lab boards, then its own projects, then every other project", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findMany = vi
      .fn()
      .mockResolvedValueOnce([
        { id: "p1", name: "Campus Compost" },
        { id: "p2", name: "Dining Hall Map" },
      ])
      .mockResolvedValueOnce([{ id: "p2" }]);
    const res = await get();
    expect((await res.json()).projects).toEqual([
      CORE,
      EDUCATION,
      { ...COMPOST, section: "all" },
      { id: "p2", name: "Dining Hall Map", kind: "Standard", section: "yours" },
    ]);
    expect(mockPrisma.project.findMany.mock.calls[0]![0].where).toEqual({ status: "Active", kind: "Standard" });
    expect(mockPrisma.project.findMany.mock.calls[1]![0].where).toEqual({
      status: "Active",
      kind: "Standard",
      assignments: { some: { userId: "u1" } },
    });
  });

  it("never lists the alumni outreach board, for Core or anyone else", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await get();
    expect(mockPrisma.project.findMany.mock.calls[0]![0].where.kind).toBe("Standard");
    expect(JSON.stringify(await (await get()).json())).not.toContain("Alumni");
  });

  it("requires a session", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) } as never);
    expect((await get()).status).toBe(401);
  });
});

describe("GET /api/task-options?projectId=", () => {
  it("lists the resolved team once each, sorted by name", async () => {
    vi.mocked(resolveProjectTeam).mockResolvedValue({
      kind: "Standard",
      memberIds: new Set(["u2", "u1"]),
      source: "term",
    });
    mockPrisma.user = {
      findMany: vi.fn().mockResolvedValue([
        { id: "u2", firstName: "Grace", lastName: "Park" },
        { id: "u1", firstName: "Ada", lastName: "Park" },
      ]),
    };
    const res = await get("?projectId=p1");
    expect((await res.json()).members).toEqual([
      { userId: "u1", name: "Ada Park", domainId: null },
      { userId: "u2", name: "Grace Park", domainId: null },
    ]);
    expect(mockPrisma.user.findMany.mock.calls[0]![0].where).toEqual({ id: { in: ["u2", "u1"] } });
    expect(resolveProjectTeam).toHaveBeenCalledWith("p1", expect.objectContaining({ request: expect.any(Request) }));
  });

  it("returns an empty list without querying users when the team is empty", async () => {
    vi.mocked(resolveProjectTeam).mockResolvedValue({ kind: "Standard", memberIds: new Set(), source: "none" });
    mockPrisma.user = { findMany: vi.fn() };
    expect((await (await get("?projectId=p1")).json()).members).toEqual([]);
    expect(mockPrisma.user.findMany).not.toHaveBeenCalled();
  });

  it("carries each member's staffed domain for the owner's autofill", async () => {
    vi.mocked(resolveProjectTeam).mockResolvedValue({
      kind: "Standard",
      memberIds: new Set(["u1"]),
      source: "term",
      domainByUserId: new Map([["u1", "design"]]),
    });
    mockPrisma.user = { findMany: vi.fn().mockResolvedValue([{ id: "u1", firstName: "Ada", lastName: "Park" }]) };
    expect((await (await get("?projectId=p1")).json()).members).toEqual([{ userId: "u1", name: "Ada Park", domainId: "design" }]);
  });

  it("returns the board's defaults and who is asking", async () => {
    vi.mocked(resolveProjectTeam).mockResolvedValue({ kind: "Standard", memberIds: new Set(), source: "term" });
    const body = await (await get("?projectId=p1")).json();
    expect(body).toMatchObject({
      viewerId: "u1",
      kind: "Standard",
      sprint: { number: 6, startsOn: "2026-11-30T00:00:00.000Z" },
      defaultDueAt: "2026-12-06T00:00:00.000Z",
      stories: [{ id: "s1", title: "Sign up", epicTitle: "Onboarding" }],
      offerings: [],
    });
    expect(loadComposerBoardOptions).toHaveBeenCalledWith("p1", "Standard", expect.any(Request));
  });

  it("looks up the Education board's team, with the board's own kind", async () => {
    vi.mocked(resolveProjectTeam).mockResolvedValue({ kind: "EducationBoard", memberIds: new Set(["u9"]), source: "education" });
    mockPrisma.user = { findMany: vi.fn().mockResolvedValue([{ id: "u9", firstName: "Grace", lastName: "Hall" }]) };
    const body = await (await get("?projectId=edu")).json();
    expect(body.members).toEqual([{ userId: "u9", name: "Grace Hall", domainId: null }]);
    expect(requireProjectEditAccess).toHaveBeenCalledWith(expect.any(Request), "edu");
    expect(loadComposerBoardOptions).toHaveBeenCalledWith("edu", "EducationBoard", expect.any(Request));
  });

  it("refuses anyone who can't edit the project", async () => {
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: false, response: new Response(null, { status: 403 }) } as never);
    const res = await get("?projectId=p1");
    expect(res.status).toBe(403);
    expect(resolveProjectTeam).not.toHaveBeenCalled();
  });
});
