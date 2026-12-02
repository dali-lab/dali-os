import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), requireProjectEditAccess: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn(), isCore: vi.fn() }));
vi.mock("~/projects/lib/project-team.server", () => ({ resolveProjectTeam: vi.fn() }));
vi.mock("~/projects/lib/core-board.server", () => ({ getCoreBoardProject: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));

import { requireAuth, requireProjectEditAccess } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { currentTerm, isCore } from "~/lib/roles";
import { resolveProjectTeam } from "~/projects/lib/project-team.server";
import { getCoreBoardProject } from "~/projects/lib/core-board.server";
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
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true } as never);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(currentTerm).mockResolvedValue({ id: "t2" } as never);
  mockPrisma.project.findMany = vi.fn().mockResolvedValue([{ id: "p1", name: "Campus Compost" }]);
  mockPrisma.project.findUnique = vi.fn().mockResolvedValue({ kind: "Standard" });
  mockPrisma.projectAssignment.findMany = vi.fn().mockResolvedValue([]);
  vi.mocked(getCoreBoardProject).mockResolvedValue({ id: "core", name: "Core" });
});

describe("GET /api/task-options", () => {
  it("limits members to active projects they're assigned to", async () => {
    const res = await get();
    expect(await res.json()).toEqual({ projects: [{ id: "p1", name: "Campus Compost" }] });
    expect(mockPrisma.project.findMany.mock.calls[0]![0].where).toEqual({
      status: "Active",
      kind: "Standard",
      assignments: { some: { userId: "u1" } },
    });
  });

  it("never offers the Core board outside Core", async () => {
    await get();
    expect(getCoreBoardProject).not.toHaveBeenCalled();
  });

  it("gives Core every active project, with the Core board first", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const res = await get();
    expect(await res.json()).toEqual({
      projects: [
        { id: "core", name: "Core" },
        { id: "p1", name: "Campus Compost" },
      ],
    });
    expect(mockPrisma.project.findMany.mock.calls[0]![0].where).toEqual({ status: "Active", kind: "Standard" });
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
    expect(await res.json()).toEqual({
      members: [
        { userId: "u1", name: "Ada Park" },
        { userId: "u2", name: "Grace Park" },
      ],
    });
    expect(mockPrisma.user.findMany.mock.calls[0]![0].where).toEqual({ id: { in: ["u2", "u1"] } });
    expect(resolveProjectTeam).toHaveBeenCalledWith("p1", expect.objectContaining({ request: expect.any(Request) }));
  });

  it("returns an empty list without querying users when the team is empty", async () => {
    vi.mocked(resolveProjectTeam).mockResolvedValue({ kind: "Standard", memberIds: new Set(), source: "none" });
    mockPrisma.user = { findMany: vi.fn() };
    expect(await (await get("?projectId=p1")).json()).toEqual({ members: [] });
    expect(mockPrisma.user.findMany).not.toHaveBeenCalled();
  });

  it("refuses anyone who can't edit the project", async () => {
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: false, response: new Response(null, { status: 403 }) } as never);
    const res = await get("?projectId=p1");
    expect(res.status).toBe(403);
    expect(resolveProjectTeam).not.toHaveBeenCalled();
  });
});
