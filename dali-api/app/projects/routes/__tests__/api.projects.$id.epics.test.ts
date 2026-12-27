import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireProjectEditAccess: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/projects/lib/project-team.server", () => ({ ownerIfOnTeam: vi.fn() }));
vi.mock("~/projects/lib/task-sprint.server", async (orig) => ({
  ...(await orig<typeof import("~/projects/lib/task-sprint.server")>()),
  loadBoardSprintContext: vi.fn(),
}));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));

import { requireProjectEditAccess } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { ownerIfOnTeam } from "~/projects/lib/project-team.server";
import { loadBoardSprintContext, type BoardSprintContext } from "~/projects/lib/task-sprint.server";
import { action } from "~/projects/routes/api.projects.$id.epics";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

function post(body: unknown, method = "POST", raw?: string) {
  const request = new Request("http://localhost/api/projects/p1/epics", {
    method,
    headers: { "content-type": "application/json" },
    body: raw ?? JSON.stringify(body),
  });
  return action({ request, params: { id: "p1" } } as any) as Promise<Response>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as any);
  db.project.findUnique.mockResolvedValue({ id: "p1" });
  db.epic.findFirst.mockResolvedValue(null);
  db.epic.create.mockResolvedValue({ id: "e1" });
  vi.mocked(ownerIfOnTeam).mockImplementation(async (_p, userId) => userId);
  vi.mocked(loadBoardSprintContext).mockResolvedValue(null);
  (prisma as any).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
});

describe("POST /api/projects/:id/epics", () => {
  it("returns the gate response without touching the database when access is denied", async () => {
    const denied = new Response("no", { status: 403 });
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: false, response: denied } as any);
    expect(await post({ title: "x" })).toBe(denied);
    expect(vi.mocked(requireProjectEditAccess)).toHaveBeenCalledWith(expect.any(Request), "p1");
    expect(db.epic.create).not.toHaveBeenCalled();
  });

  it("emits epic.created for the new epic", async () => {
    await post({ title: "Launch" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "epic.created",
      entityId: "e1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1" },
      request: expect.any(Request),
    });
  });

  it("emits nothing when the insert throws", async () => {
    db.epic.create.mockRejectedValue(new Error("boom"));
    await expect(post({ title: "Launch" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("rejects non-POST methods", async () => {
    expect((await post(undefined, "DELETE", "")).status).toBe(405);
  });

  it("rejects malformed JSON and non-object bodies", async () => {
    expect((await post(null, "POST", "{bad")).status).toBe(400);
    expect((await post(["x"])).status).toBe(400);
    expect((await post({ title: 5 })).status).toBe(400);
  });

  it("requires a non-blank title", async () => {
    const res = await post({ title: "   " });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Title is required" });
  });

  it("rejects an unparseable date", async () => {
    expect((await post({ title: "E", startsAt: "not-a-date" })).status).toBe(400);
    expect((await post({ title: "E", endsAt: "nope" })).status).toBe(400);
  });

  it("rejects an end date at or before the start date", async () => {
    const same = await post({ title: "E", startsAt: "2026-04-01T00:00:00Z", endsAt: "2026-04-01T00:00:00Z" });
    expect(same.status).toBe(400);
    const before = await post({ title: "E", startsAt: "2026-04-02T00:00:00Z", endsAt: "2026-04-01T00:00:00Z" });
    expect(before.status).toBe(400);
    expect(db.epic.create).not.toHaveBeenCalled();
  });

  it("404s when the project does not exist", async () => {
    db.project.findUnique.mockResolvedValue(null);
    expect((await post({ title: "E" })).status).toBe(404);
    expect(db.epic.create).not.toHaveBeenCalled();
  });

  it("creates an epic at position 0 on an empty project with trimmed title and no dates when the board has no sprints", async () => {
    const res = await post({ title: "  Launch  " });
    expect(await res.json()).toEqual({ id: "e1" });
    expect(db.epic.create).toHaveBeenCalledWith({
      data: { projectId: "p1", title: "Launch", description: null, position: 0, startsAt: null, endsAt: null, ownerId: "u1" },
      select: { id: true },
    });
  });

  it("appends after the project's highest epic position", async () => {
    db.epic.findFirst.mockResolvedValue({ position: 4 });
    await post({ title: "E" });
    expect(db.epic.findFirst).toHaveBeenCalledWith({
      where: { projectId: "p1" },
      orderBy: { position: "desc" },
      select: { position: true },
    });
    expect(db.epic.create.mock.calls[0][0].data.position).toBe(5);
  });

  it("stores parsed dates and ignores a legacy status", async () => {
    await post({ title: "E", status: "InProgress", startsAt: "2026-04-01T00:00:00Z", endsAt: "2026-05-01T00:00:00Z" });
    expect(db.epic.create.mock.calls[0][0].data).toMatchObject({
      startsAt: new Date("2026-04-01T00:00:00Z"),
      endsAt: new Date("2026-05-01T00:00:00Z"),
    });
    expect(db.epic.create.mock.calls[0][0].data).not.toHaveProperty("status");
  });

  it("stores a trimmed description and treats a blank one as none", async () => {
    await post({ title: "E", description: "  Members sign in faster  " });
    await post({ title: "E", description: "   " });
    expect(db.epic.create.mock.calls.map((c) => c[0].data.description)).toEqual(["Members sign in faster", null]);
  });

  it("rejects a description that isn't text", async () => {
    expect((await post({ title: "E", description: 5 })).status).toBe(400);
    expect(db.epic.create).not.toHaveBeenCalled();
  });

  it("accepts a single date without the other", async () => {
    await post({ title: "E", endsAt: "2026-05-01T00:00:00Z", startsAt: null });
    expect(db.epic.create.mock.calls[0][0].data).toMatchObject({ startsAt: null, endsAt: new Date("2026-05-01T00:00:00Z") });
  });

  describe("defaults", () => {
    const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
    const sprint = (number: number, start: string, end: string) => ({
      number,
      startsOn: day(start),
      endsOn: day(end),
      dueDefault: day(end),
    });
    const ctx = (todayIso: string): BoardSprintContext => ({
      projectId: "p1",
      kind: "Standard",
      anchor: "Monday",
      weekday: null,
      meetingId: null,
      todayMs: day(todayIso),
      terms: [
        {
          id: "t1",
          code: "26F",
          startMs: day("2026-11-02"),
          endMs: day("2026-11-22"),
          runs: true,
          sprints: [sprint(1, "2026-11-02", "2026-11-08"), sprint(2, "2026-11-09", "2026-11-15"), sprint(3, "2026-11-16", "2026-11-22")],
        },
      ],
    });

    it("starts a new epic in the current sprint and ends it with the next one", async () => {
      vi.mocked(loadBoardSprintContext).mockResolvedValue(ctx("2026-11-11"));
      await post({ title: "E" });
      expect(db.epic.create.mock.calls[0][0].data).toMatchObject({
        startsAt: new Date("2026-11-09T00:00:00Z"),
        endsAt: new Date("2026-11-22T00:00:00Z"),
      });
    });

    it("ends the new epic with the current sprint when it is the last one", async () => {
      vi.mocked(loadBoardSprintContext).mockResolvedValue(ctx("2026-11-18"));
      await post({ title: "E" });
      expect(db.epic.create.mock.calls[0][0].data).toMatchObject({
        startsAt: new Date("2026-11-16T00:00:00Z"),
        endsAt: new Date("2026-11-22T00:00:00Z"),
      });
    });

    it("leaves the dates empty when every sprint is over", async () => {
      vi.mocked(loadBoardSprintContext).mockResolvedValue(ctx("2026-12-20"));
      await post({ title: "E" });
      expect(db.epic.create.mock.calls[0][0].data).toMatchObject({ startsAt: null, endsAt: null });
    });

    it("keeps explicit dates instead of the sprint default", async () => {
      vi.mocked(loadBoardSprintContext).mockResolvedValue(ctx("2026-11-11"));
      await post({ title: "E", startsAt: "2026-04-01T00:00:00Z", endsAt: "2026-05-01T00:00:00Z" });
      expect(db.epic.create.mock.calls[0][0].data).toMatchObject({
        startsAt: new Date("2026-04-01T00:00:00Z"),
        endsAt: new Date("2026-05-01T00:00:00Z"),
      });
      expect(loadBoardSprintContext).not.toHaveBeenCalled();
    });

    it("keeps an epic unscheduled when the caller sends null dates", async () => {
      vi.mocked(loadBoardSprintContext).mockResolvedValue(ctx("2026-11-11"));
      await post({ title: "E", startsAt: null, endsAt: null });
      expect(db.epic.create.mock.calls[0][0].data).toMatchObject({ startsAt: null, endsAt: null });
    });

    it("makes the caller the owner when they are on the team", async () => {
      await post({ title: "E" });
      expect(ownerIfOnTeam).toHaveBeenCalledWith("p1", "u1", { request: expect.any(Request) });
      expect(db.epic.create.mock.calls[0][0].data.ownerId).toBe("u1");
    });

    it("leaves the owner empty when the caller is not on the team", async () => {
      vi.mocked(ownerIfOnTeam).mockResolvedValue(null);
      await post({ title: "E" });
      expect(db.epic.create.mock.calls[0][0].data).not.toHaveProperty("ownerId");
    });
  });
});
