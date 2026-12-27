import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireProjectEditAccess: vi.fn(), requireLabMemberSession: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (raw: string | null) => (raw ? `https://cdn/${raw}` : null)) }));
vi.mock("~/projects/lib/board-access.server", () => ({ canReadBoardProject: vi.fn() }));
vi.mock("~/projects/lib/stories.server", async (orig) => ({
  ...(await orig<typeof import("~/projects/lib/stories.server")>()),
  updateStory: vi.fn().mockResolvedValue({ changed: true }),
  reorderStories: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/projects/lib/epics.server", async (orig) => ({
  ...(await orig<typeof import("~/projects/lib/epics.server")>()),
  reorderEpics: vi.fn().mockResolvedValue(undefined),
}));

import { requireLabMemberSession, requireProjectEditAccess } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { canReadBoardProject } from "~/projects/lib/board-access.server";
import { reorderEpics } from "~/projects/lib/epics.server";
import { OffTeamError } from "~/projects/lib/project-team.server";
import { ReorderMismatchError, reorderStories, StoryMoveError, updateStory } from "~/projects/lib/stories.server";
import { loader as epicLoader } from "~/projects/routes/api.epics.$id";
import { action as storyAction, loader as storyLoader } from "~/projects/routes/api.stories.$id";
import { action as storyReorder } from "~/projects/routes/api.epics.$id.stories.reorder";
import { action as epicReorder } from "~/projects/routes/api.projects.$id.epics.reorder";

const db = prisma as any;
const forbidden = { ok: false, response: Response.json({ error: "Forbidden" }, { status: 403 }) } as any;
const owner = { id: "u2", firstName: "Ada", lastName: "Lovelace", photoUrl: "ada.png" };

function req(method: string, body?: unknown) {
  return new Request("http://localhost/x", {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as any);
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as any);
  vi.mocked(canReadBoardProject).mockResolvedValue(true);
  db.userStory.findUnique.mockResolvedValue({ id: "s1", archivedAt: null, epic: { projectId: "p1" } });
  db.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "p1" });
  db.epic.findMany.mockResolvedValue([{ id: "e1" }, { id: "e2" }]);
});

describe("GET /api/epics/:id", () => {
  it("adds owner, successMetric and archivedAt to the existing shape", async () => {
    const archivedAt = new Date("2026-12-01T00:00:00Z");
    db.epic.findUnique.mockResolvedValue({
      id: "e1",
      title: "E",
      description: null,
      statusOverride: null,
      projectId: "p1",
      ownerId: "u2",
      successMetric: "Ten users",
      archivedAt,
      owner,
      archivedBy: { id: "u3", firstName: "Grace", lastName: "Hopper" },
      dependencies: [],
      blocking: [],
    });
    const res = await epicLoader({ request: req("GET"), params: { id: "e1" } } as any);
    expect(await (res as Response).json()).toEqual({
      id: "e1",
      title: "E",
      description: null,
      statusOverride: null,
      startsAt: null,
      endsAt: null,
      dependsOn: [],
      blocks: [],
      ownerId: "u2",
      owner: { id: "u2", name: "Ada Lovelace", image: "https://cdn/ada.png" },
      successMetric: "Ten users",
      archivedAt: "2026-12-01T00:00:00.000Z",
      archivedBy: { id: "u3", name: "Grace Hopper" },
    });
  });

  it("returns a null owner and archivedAt", async () => {
    db.epic.findUnique.mockResolvedValue({
      id: "e1",
      title: "E",
      description: null,
      statusOverride: null,
      projectId: "p1",
      ownerId: null,
      successMetric: null,
      archivedAt: null,
      owner: null,
      dependencies: [],
      blocking: [],
    });
    const body = await ((await epicLoader({ request: req("GET"), params: { id: "e1" } } as any)) as Response).json();
    expect(body).toMatchObject({ owner: null, ownerId: null, archivedAt: null, successMetric: null });
  });
});

describe("GET /api/stories/:id", () => {
  it("adds successMetric, owner, ownerId and archivedAt", async () => {
    db.userStory.findUnique.mockResolvedValue({
      id: "s1",
      title: "S",
      notes: null,
      priority: "Must",
      checklist: null,
      statusOverride: null,
      epicId: "e1",
      successMetric: "Signups",
      ownerId: "u2",
      archivedAt: null,
      owner,
      epic: { title: "E", projectId: "p1" },
      dependencies: [],
      blocking: [],
    });
    const body = await ((await storyLoader({ request: req("GET"), params: { id: "s1" } } as any)) as Response).json();
    expect(body).toMatchObject({
      id: "s1",
      epicId: "e1",
      epicTitle: "E",
      successMetric: "Signups",
      ownerId: "u2",
      owner: { id: "u2", name: "Ada Lovelace", image: "https://cdn/ada.png" },
      archivedAt: null,
    });
  });
});

describe("POST /api/stories/:id epicId, ownerId and archived", () => {
  const post = (body: unknown) => storyAction({ request: req("POST", body), params: { id: "s1" } } as any) as Promise<Response>;

  it("passes the move, owner and archive to updateStory", async () => {
    expect((await post({ epicId: "e2", ownerId: "u2", archived: true })).status).toBe(200);
    expect(vi.mocked(updateStory).mock.calls[0]![0]).toMatchObject({
      storyId: "s1",
      projectId: "p1",
      fields: { epicId: "e2", ownerId: "u2", archivedAt: expect.any(Date) },
    });
  });

  it("restores an archived story and clears its owner", async () => {
    db.userStory.findUnique.mockResolvedValue({ id: "s1", archivedAt: new Date(), epic: { projectId: "p1" } });
    await post({ archived: false, ownerId: null });
    expect(vi.mocked(updateStory).mock.calls[0]![0].fields).toEqual({ archivedAt: null, ownerId: null });
  });

  it.each([
    ["an off-team owner", new OffTeamError("owner"), "Owner must be on the project team."],
    ["an archived or cross-project epic", new StoryMoveError(), "Choose an epic in this project that is not archived."],
  ])("400s %s", async (_label, err, message) => {
    vi.mocked(updateStory).mockRejectedValue(err);
    const res = await post({ epicId: "e9", ownerId: "x" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: message });
  });

  it.each([{ epicId: "" }, { epicId: null }, { ownerId: 3 }, { archived: 1 }])("400s a malformed body %o", async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(updateStory).not.toHaveBeenCalled();
  });

  it("403s without project edit access", async () => {
    vi.mocked(requireProjectEditAccess).mockResolvedValue(forbidden);
    expect((await post({ archived: true })).status).toBe(403);
    expect(updateStory).not.toHaveBeenCalled();
  });
});

describe("POST /api/epics/:id/stories/reorder", () => {
  const post = (body: unknown, method = "POST") =>
    storyReorder({ request: req(method, body), params: { id: "e1" } } as any) as Promise<Response>;

  it("reorders the epic's stories as the signed-in member", async () => {
    expect((await post({ ids: ["b", "a"] })).status).toBe(200);
    expect(requireProjectEditAccess).toHaveBeenCalledWith(expect.any(Request), "p1");
    expect(reorderStories).toHaveBeenCalledWith({
      epicId: "e1",
      projectId: "p1",
      storyIds: ["b", "a"],
      actorId: "u1",
      request: expect.any(Request),
    });
  });

  it("400s when the ids do not match the epic's stories", async () => {
    vi.mocked(reorderStories).mockRejectedValue(new ReorderMismatchError());
    expect((await post({ ids: ["a"] })).status).toBe(400);
  });

  it.each([{}, { ids: "a" }, { ids: [1] }])("400s a malformed body %o", async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(reorderStories).not.toHaveBeenCalled();
  });

  it("404s an unknown epic", async () => {
    db.epic.findUnique.mockResolvedValue(null);
    expect((await post({ ids: [] })).status).toBe(404);
  });

  it("403s without project edit access", async () => {
    vi.mocked(requireProjectEditAccess).mockResolvedValue(forbidden);
    expect((await post({ ids: ["a"] })).status).toBe(403);
    expect(reorderStories).not.toHaveBeenCalled();
  });

  it("405s other methods", async () => {
    expect((await post(undefined, "GET")).status).toBe(405);
  });
});

describe("POST /api/projects/:id/epics/reorder", () => {
  const post = (body: unknown) => epicReorder({ request: req("POST", body), params: { id: "p1" } } as any) as Promise<Response>;

  it("checks the ids against the project's non-archived epics", async () => {
    expect((await post({ epicIds: ["e2", "e1"] })).status).toBe(200);
    expect(db.epic.findMany).toHaveBeenCalledWith({ where: { projectId: "p1", archivedAt: null }, select: { id: true } });
    expect(reorderEpics).toHaveBeenCalledWith(expect.objectContaining({ epicIds: ["e2", "e1"] }));
  });

  it("400s when an epic is missing", async () => {
    expect((await post({ epicIds: ["e1"] })).status).toBe(400);
    expect(reorderEpics).not.toHaveBeenCalled();
  });

  it("400s a list that repeats an epic", async () => {
    expect((await post({ epicIds: ["e1", "e2", "e1"] })).status).toBe(400);
    expect(reorderEpics).not.toHaveBeenCalled();
  });
});
