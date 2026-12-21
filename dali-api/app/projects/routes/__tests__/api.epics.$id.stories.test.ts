import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireProjectEditAccess: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/projects/lib/project-team.server", () => ({ ownerIfOnTeam: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));

import { requireProjectEditAccess } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { ownerIfOnTeam } from "~/projects/lib/project-team.server";
import { action } from "~/projects/routes/api.epics.$id.stories";

const EPIC_ID = "epic-1";
const PROJECT_ID = "proj-1";
const m = prisma as any;

function call(method: string, body?: unknown, rawBody?: string) {
  const request = new Request(`http://localhost/api/epics/${EPIC_ID}/stories`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(rawBody !== undefined
      ? { body: rawBody }
      : body !== undefined
        ? { body: JSON.stringify(body) }
        : {}),
  });
  return action({ request, params: { id: EPIC_ID } } as any) as Promise<Response>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as any);
  vi.mocked(ownerIfOnTeam).mockImplementation(async (_p, userId) => userId);
  m.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(m));
  m.epic = { findUnique: vi.fn().mockResolvedValue({ id: EPIC_ID, projectId: PROJECT_ID }) };
  m.userStory = {
    findFirst: vi.fn().mockResolvedValue(null),
    create: vi.fn().mockResolvedValue({ id: "new-story" }),
  };
});

describe("archived epic", () => {
  it("400s a new story under an archived epic and writes nothing", async () => {
    m.epic.findUnique.mockResolvedValue({ id: EPIC_ID, projectId: PROJECT_ID, archivedAt: new Date() });
    const res = await call("POST", { title: "New story" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Epic is archived" });
    expect(m.userStory.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("access", () => {
  it("rejects non-POST with 405", async () => {
    expect((await call("GET")).status).toBe(405);
    expect(m.epic.findUnique).not.toHaveBeenCalled();
  });

  it("returns 404 for an unknown epic", async () => {
    m.epic.findUnique.mockResolvedValue(null);
    expect((await call("POST", { title: "x" })).status).toBe(404);
    expect(requireProjectEditAccess).not.toHaveBeenCalled();
  });

  it("checks edit access against the epic's project and creates nothing when denied", async () => {
    vi.mocked(requireProjectEditAccess).mockResolvedValue({
      ok: false,
      response: Response.json({ error: "Forbidden" }, { status: 403 }),
    } as any);
    const res = await call("POST", { title: "x" });
    expect(res.status).toBe(403);
    expect(requireProjectEditAccess).toHaveBeenCalledWith(expect.any(Request), PROJECT_ID);
    expect(m.userStory.create).not.toHaveBeenCalled();
  });
});

describe("events", () => {
  it("emits story.created in the same transaction as the insert", async () => {
    await call("POST", { title: "x" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(m, {
      type: "story.created",
      entityId: "new-story",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: PROJECT_ID, epicId: EPIC_ID },
      request: expect.any(Request),
    });
  });

  it("emits nothing when the insert throws", async () => {
    m.userStory.create.mockRejectedValue(new Error("boom"));
    await expect(call("POST", { title: "x" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("validation", () => {
  it("rejects malformed JSON", async () => {
    expect((await call("POST", undefined, "{bad")).status).toBe(400);
  });

  it.each([
    ["missing title", {}],
    ["non-string title", { title: 3 }],
    ["non-string notes", { title: "a", notes: 3 }],
    ["non-string category", { title: "a", category: 3 }],
  ])("rejects %s", async (_n, body) => {
    expect((await call("POST", body)).status).toBe(400);
    expect(m.userStory.create).not.toHaveBeenCalled();
  });

  it("rejects a blank title", async () => {
    const res = await call("POST", { title: "  " });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Title is required" });
  });

  it("rejects an unparseable date", async () => {
    expect(await (await call("POST", { title: "a", startsAt: "zzz" })).json()).toEqual({
      error: "Invalid startsAt",
    });
    expect(await (await call("POST", { title: "a", endsAt: "zzz" })).json()).toEqual({
      error: "Invalid endsAt",
    });
    expect(m.userStory.create).not.toHaveBeenCalled();
  });
});

describe("create", () => {
  it("appends at position 0 in an empty epic, nulls blanks, and starts the notes from the template", async () => {
    const res = await call("POST", { title: " Login " });
    expect(await res.json()).toEqual({ id: "new-story" });
    expect(m.userStory.create).toHaveBeenCalledWith({
      data: {
        epicId: EPIC_ID,
        title: "Login",
        notes: "As a …, I want … so that …",
        ownerId: "u1",
        position: 0,
        startsAt: null,
        endsAt: null,
        successMetric: null,
        category: null,
      },
      select: { id: true },
    });
  });

  it("appends after the current max position", async () => {
    m.userStory.findFirst.mockResolvedValue({ position: 4 });
    await call("POST", { title: "a" });
    expect(m.userStory.findFirst).toHaveBeenCalledWith({
      where: { epicId: EPIC_ID },
      orderBy: { position: "desc" },
      select: { position: true },
    });
    expect(m.userStory.create.mock.calls[0][0].data.position).toBe(5);
  });

  it("stores trimmed text and UTC-midnight dates, ignoring a legacy status and any priority", async () => {
    await call("POST", {
      title: "a",
      notes: " n ",
      status: "InProgress",
      priority: "Should",
      category: " UX ",
      successMetric: " m ",
      acceptanceCriteria: " c ",
      startsAt: "2026-11-03T22:00:00Z",
      endsAt: "2026-11-10",
    });
    expect(m.userStory.create.mock.calls[0][0].data).toEqual({
      epicId: EPIC_ID,
      title: "a",
      notes: "n",
      ownerId: "u1",
      position: 0,
      startsAt: new Date("2026-11-03T00:00:00.000Z"),
      endsAt: new Date("2026-11-10T00:00:00.000Z"),
      successMetric: "m",
      checklist: [{ text: "c", done: false }],
      category: "UX",
    });
  });

  it("keeps notes the caller wrote instead of the template", async () => {
    await call("POST", { title: "a", notes: "Mine" });
    expect(m.userStory.create.mock.calls[0][0].data.notes).toBe("Mine");
  });

  it("falls back to the template for blank notes", async () => {
    await call("POST", { title: "a", notes: "   " });
    expect(m.userStory.create.mock.calls[0][0].data.notes).toBe("As a …, I want … so that …");
  });

  it("owns a new story by the caller when they are on the project team", async () => {
    await call("POST", { title: "a" });
    expect(ownerIfOnTeam).toHaveBeenCalledWith(PROJECT_ID, "u1", { request: expect.any(Request) });
    expect(m.userStory.create.mock.calls[0][0].data.ownerId).toBe("u1");
  });

  it("leaves the owner empty when the caller is not on the team", async () => {
    vi.mocked(ownerIfOnTeam).mockResolvedValue(null);
    await call("POST", { title: "a" });
    expect(m.userStory.create.mock.calls[0][0].data.ownerId).toBeNull();
  });
});
