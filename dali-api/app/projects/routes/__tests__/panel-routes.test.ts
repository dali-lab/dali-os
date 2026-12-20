import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireProjectEditAccess: vi.fn(), requireLabMemberSession: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));
vi.mock("~/projects/lib/board-access.server", () => ({ canReadBoardProject: vi.fn() }));
vi.mock("~/projects/lib/my-projects.server", () => ({ listMyProjects: vi.fn() }));

import { requireLabMemberSession, requireProjectEditAccess } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { canReadBoardProject } from "~/projects/lib/board-access.server";
import { listMyProjects } from "~/projects/lib/my-projects.server";
import { action as epicAction, loader as epicLoader } from "~/projects/routes/api.epics.$id";
import { loader as projectsLoader } from "~/projects/routes/api.new-task.projects";
import { action as storyAction, loader as storyLoader } from "~/projects/routes/api.stories.$id";

const m = prisma as any;
const post = (url: string, body: unknown) =>
  new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as any);
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as any);
  vi.mocked(canReadBoardProject).mockResolvedValue(true);
  m.userStory = {
    findUnique: vi.fn().mockResolvedValue({ id: "s1", epic: { projectId: "p1" } }),
    update: vi.fn().mockResolvedValue({}),
  };
  m.epic = {
    findUnique: vi.fn().mockResolvedValue({ id: "e1", title: "E", startsAt: null, endsAt: null, projectId: "p1" }),
    update: vi.fn().mockResolvedValue({}),
  };
  m.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(m));
});

describe("story statusOverride", () => {
  const run = (body: unknown) => storyAction({ request: post("http://x/api/stories/s1", body), params: { id: "s1" } } as any) as Promise<Response>;

  it("pins a status and clears it with null", async () => {
    expect((await run({ statusOverride: "Done" })).status).toBe(200);
    expect(m.userStory.update).toHaveBeenLastCalledWith({ where: { id: "s1" }, data: { statusOverride: "Done" } });
    await run({ statusOverride: null });
    expect(m.userStory.update).toHaveBeenLastCalledWith({ where: { id: "s1" }, data: { statusOverride: null } });
  });

  it("rejects a status that is not a task status", async () => {
    const res = await run({ statusOverride: "Open" });
    expect(res.status).toBe(400);
    expect(m.userStory.update).not.toHaveBeenCalled();
  });
});

describe("epic statusOverride", () => {
  const run = (body: unknown) => epicAction({ request: post("http://x/api/epics/e1", body), params: { id: "e1" } } as any) as Promise<Response>;

  it("pins a status and clears it with null", async () => {
    await run({ statusOverride: "InReview" });
    expect(m.epic.update).toHaveBeenLastCalledWith({ where: { id: "e1" }, data: { statusOverride: "InReview" } });
    await run({ statusOverride: null });
    expect(m.epic.update).toHaveBeenLastCalledWith({ where: { id: "e1" }, data: { statusOverride: null } });
  });

  it("rejects an unknown status", async () => {
    expect((await run({ statusOverride: "Open" })).status).toBe(400);
    expect(m.epic.update).not.toHaveBeenCalled();
  });
});

describe("panel read routes", () => {
  it("returns the story detail the panel needs to a member who can read the board", async () => {
    m.userStory.findUnique.mockResolvedValue({
      id: "s1",
      title: "Login",
      notes: "As a pm",
      priority: "Must",
      checklist: null,
      statusOverride: "Done",
      epicId: "e1",
      successMetric: null,
      ownerId: null,
      archivedAt: null,
      owner: null,
      epic: { title: "Accounts", projectId: "p1" },
      dependencies: [{ dependsOnStoryId: "s0" }],
      blocking: [{ storyId: "s2" }, { storyId: "s3" }],
    });
    const res = (await storyLoader({ request: new Request("http://x/api/stories/s1"), params: { id: "s1" } } as any)) as Response;
    expect(await res.json()).toEqual({
      id: "s1",
      title: "Login",
      notes: "As a pm",
      priority: "Must",
      checklist: [],
      statusOverride: "Done",
      epicId: "e1",
      epicTitle: "Accounts",
      dependsOn: ["s0"],
      blocks: ["s2", "s3"],
      successMetric: null,
      ownerId: null,
      owner: null,
      archivedAt: null,
      archivedBy: null,
    });
  });

  it("hides a story on a board the viewer cannot read", async () => {
    m.userStory.findUnique.mockResolvedValue({ id: "s1", epic: { title: "A", projectId: "p1" } });
    vi.mocked(canReadBoardProject).mockResolvedValue(false);
    const res = (await storyLoader({ request: new Request("http://x"), params: { id: "s1" } } as any)) as Response;
    expect(res.status).toBe(404);
  });

  it("returns the epic description, override and dependencies, and 404s when hidden", async () => {
    m.epic.findUnique.mockResolvedValue({
      id: "e1",
      title: "E",
      description: "Why",
      statusOverride: null,
      projectId: "p1",
      ownerId: null,
      successMetric: null,
      archivedAt: null,
      owner: null,
      dependencies: [{ dependsOnEpicId: "e0" }],
      blocking: [],
    });
    const res = (await epicLoader({ request: new Request("http://x"), params: { id: "e1" } } as any)) as Response;
    expect(await res.json()).toEqual({ id: "e1", title: "E", description: "Why", statusOverride: null, dependsOn: ["e0"], blocks: [], startsAt: null, endsAt: null, ownerId: null, owner: null, successMetric: null, archivedAt: null, archivedBy: null });
    vi.mocked(canReadBoardProject).mockResolvedValue(false);
    expect(((await epicLoader({ request: new Request("http://x"), params: { id: "e1" } } as any)) as Response).status).toBe(404);
  });
});

describe("GET /api/new-task/projects", () => {
  const run = () => projectsLoader({ request: new Request("http://x/api/new-task/projects") } as any) as Promise<Response>;

  it("gives Core every live project and the Core board", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    m.project = { findMany: vi.fn().mockResolvedValue([{ id: "p1", name: "A" }]) };
    const res = await run();
    expect(await res.json()).toEqual({ projects: [{ id: "p1", name: "A" }], core: true });
    expect(m.project.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { kind: "Standard", status: { not: "Archived" } } }));
  });

  it("gives everyone else only the projects they are staffed on", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(listMyProjects).mockResolvedValue({
      projects: [
        { id: "p2", name: "B", status: "Active" },
        { id: "p3", name: "Old", status: "Archived" },
      ],
    } as any);
    const res = await run();
    expect(await res.json()).toEqual({ projects: [{ id: "p2", name: "B" }], core: false });
  });

  it("returns the session's refusal to non-members", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: Response.json({}, { status: 403 }) } as any);
    expect((await run()).status).toBe(403);
  });
});
