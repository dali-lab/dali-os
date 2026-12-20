import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireProjectEditAccess: vi.fn(), requireLabMemberSession: vi.fn() }));
vi.mock("~/projects/lib/board-access.server", () => ({ canReadBoardProject: vi.fn().mockResolvedValue(true) }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn().mockResolvedValue(null) }));
vi.mock("~/lib/db.server");
vi.mock("~/projects/lib/epics.server", async (orig) => ({
  ...(await orig<typeof import("~/projects/lib/epics.server")>()),
  deleteEpic: vi.fn().mockResolvedValue({ tasksUnlinked: 3, storiesDeleted: 2 }),
  updateEpic: vi.fn().mockResolvedValue({ changed: true }),
}));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));

import { requireLabMemberSession, requireProjectEditAccess } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { deleteEpic, updateEpic, InvalidDependencyTargetError } from "~/projects/lib/epics.server";
import { OffTeamError } from "~/projects/lib/project-team.server";
import { action, loader } from "~/projects/routes/api.epics.$id";

const EPIC_ID = "epic-1";
const PROJECT_ID = "proj-1";

const mockPrisma = prisma as unknown as { epic: { findUnique: ReturnType<typeof vi.fn> } };

function call(method: "POST" | "DELETE", body?: unknown) {
  const request = new Request(`http://localhost/api/epics/${EPIC_ID}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return action({ request, params: { id: EPIC_ID } } as any);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireProjectEditAccess).mockResolvedValue({
    ok: true,
    auth: { user: { sub: "user-1" } },
  } as any);
  mockPrisma.epic.findUnique.mockResolvedValue({
    id: EPIC_ID,
    title: "Onboarding",
    startsAt: null,
    endsAt: null,
    projectId: PROJECT_ID,
  });
});

describe("GET /api/epics/:id", () => {
  it("returns the stored weeks so the panel can show and edit them", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "user-1" } } } as any);
    mockPrisma.epic.findUnique.mockResolvedValue({
      id: EPIC_ID,
      title: "Onboarding",
      description: null,
      statusOverride: null,
      startsAt: new Date("2026-09-14T00:00:00.000Z"),
      endsAt: new Date("2026-10-25T00:00:00.000Z"),
      projectId: PROJECT_ID,
      ownerId: null,
      successMetric: null,
      archivedAt: null,
      owner: null,
      dependencies: [],
      blocking: [],
    });
    const res = (await loader({ request: new Request(`http://localhost/api/epics/${EPIC_ID}`), params: { id: EPIC_ID } } as any)) as Response;
    expect(await res.json()).toMatchObject({ startsAt: "2026-09-14T00:00:00.000Z", endsAt: "2026-10-25T00:00:00.000Z" });
  });

  it("returns who archived the epic, or null when nobody is recorded", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "user-1" } } } as any);
    const row = {
      id: EPIC_ID,
      title: "Onboarding",
      description: null,
      statusOverride: null,
      startsAt: null,
      endsAt: null,
      projectId: PROJECT_ID,
      ownerId: null,
      successMetric: null,
      archivedAt: new Date("2026-11-30T12:00:00.000Z"),
      owner: null,
      archivedBy: { id: "u-grace", firstName: "Grace", lastName: "Hopper" },
      dependencies: [],
      blocking: [],
    };
    const get = async () =>
      (await (
        (await loader({ request: new Request(`http://localhost/api/epics/${EPIC_ID}`), params: { id: EPIC_ID } } as any)) as Response
      ).json()) as Record<string, unknown>;
    mockPrisma.epic.findUnique.mockResolvedValue(row);
    expect(await get()).toMatchObject({
      archivedAt: "2026-11-30T12:00:00.000Z",
      archivedBy: { id: "u-grace", name: "Grace Hopper" },
    });
    mockPrisma.epic.findUnique.mockResolvedValue({ ...row, archivedBy: null });
    expect((await get()).archivedBy).toBeNull();
  });
});

describe("DELETE /api/epics/:id", () => {
  it("deletes through the epic owner as the signed-in member", async () => {
    const res = await call("DELETE");
    expect(res.status).toBe(200);
    expect(deleteEpic).toHaveBeenCalledWith({
      epicId: EPIC_ID,
      projectId: PROJECT_ID,
      title: "Onboarding",
      actorId: "user-1",
      request: expect.any(Request),
    });
  });

  it("404s when the epic does not exist", async () => {
    mockPrisma.epic.findUnique.mockResolvedValue(null);
    expect((await call("DELETE")).status).toBe(404);
    expect(deleteEpic).not.toHaveBeenCalled();
  });

  it("does not delete when the caller lacks project edit access", async () => {
    vi.mocked(requireProjectEditAccess).mockResolvedValue({
      ok: false,
      response: Response.json({ error: "Forbidden" }, { status: 403 }),
    } as any);
    expect((await call("DELETE")).status).toBe(403);
    expect(deleteEpic).not.toHaveBeenCalled();
  });
});

describe("POST /api/epics/:id", () => {
  it("passes the changed fields and dependsOn to the epic owner", async () => {
    const res = await call("POST", { title: " Renamed ", dependsOn: ["epic-2"] });
    expect(res.status).toBe(200);
    expect(updateEpic).toHaveBeenCalledWith({
      epicId: EPIC_ID,
      projectId: PROJECT_ID,
      fields: { title: "Renamed" },
      dependsOn: ["epic-2"],
      actorId: "user-1",
      request: expect.any(Request),
    });
  });

  it("leaves dependsOn undefined when absent", async () => {
    await call("POST", { description: "  " });
    expect(vi.mocked(updateEpic).mock.calls[0]![0]).toMatchObject({
      fields: { description: null },
      dependsOn: undefined,
    });
  });

  it("400s when the owner rejects a dependency target", async () => {
    vi.mocked(updateEpic).mockRejectedValue(new InvalidDependencyTargetError());
    const res = await call("POST", { dependsOn: ["epic-2", "other-project-epic"] });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid dependency target" });
  });

  it("400s when dependsOn is not a list of strings", async () => {
    expect((await call("POST", { dependsOn: [1, 2] })).status).toBe(400);
    expect(updateEpic).not.toHaveBeenCalled();
  });

  it("400s on a bad end date without writing", async () => {
    mockPrisma.epic.findUnique.mockResolvedValue({
      id: EPIC_ID,
      title: "x",
      startsAt: new Date("2026-05-01"),
      endsAt: null,
      projectId: PROJECT_ID,
    });
    expect((await call("POST", { endsAt: "2026-04-01" })).status).toBe(400);
    expect(updateEpic).not.toHaveBeenCalled();
  });

  it("does not write when the caller lacks project edit access", async () => {
    vi.mocked(requireProjectEditAccess).mockResolvedValue({
      ok: false,
      response: Response.json({ error: "Forbidden" }, { status: 403 }),
    } as any);
    expect((await call("POST", { dependsOn: ["epic-2"] })).status).toBe(403);
    expect(updateEpic).not.toHaveBeenCalled();
  });
});

describe("POST /api/epics/:id owner, success metric and archive", () => {
  beforeEach(() => {
    vi.mocked(updateEpic).mockResolvedValue({ changed: true });
  });

  it("passes ownerId, a trimmed successMetric and archivedAt to the epic owner", async () => {
    const res = await call("POST", { ownerId: "u2", successMetric: "  Ten users  ", archived: true });
    expect(res.status).toBe(200);
    expect(vi.mocked(updateEpic).mock.calls[0]![0].fields).toEqual({
      ownerId: "u2",
      successMetric: "Ten users",
      archivedAt: expect.any(Date),
    });
  });

  it("clears the owner and success metric", async () => {
    await call("POST", { ownerId: null, successMetric: " " });
    expect(vi.mocked(updateEpic).mock.calls[0]![0].fields).toEqual({ ownerId: null, successMetric: null });
  });

  it("restores an archived epic", async () => {
    mockPrisma.epic.findUnique.mockResolvedValue({
      id: EPIC_ID,
      title: "x",
      startsAt: null,
      endsAt: null,
      projectId: PROJECT_ID,
      archivedAt: new Date(),
    });
    await call("POST", { archived: false });
    expect(vi.mocked(updateEpic).mock.calls[0]![0].fields).toEqual({ archivedAt: null });
  });

  it("leaves archivedAt alone when the epic is already in the asked state", async () => {
    await call("POST", { archived: false });
    expect(vi.mocked(updateEpic).mock.calls[0]![0].fields).toEqual({});
  });

  it("400s an owner off the project team", async () => {
    vi.mocked(updateEpic).mockRejectedValue(new OffTeamError("owner"));
    const res = await call("POST", { ownerId: "stranger" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Owner must be on the project team." });
  });

  it.each([{ ownerId: 4 }, { successMetric: 1 }, { archived: "yes" }])("400s a malformed body %o", async (body) => {
    expect((await call("POST", body)).status).toBe(400);
    expect(updateEpic).not.toHaveBeenCalled();
  });

  it("403s without project edit access", async () => {
    vi.mocked(requireProjectEditAccess).mockResolvedValue({
      ok: false,
      response: Response.json({ error: "Forbidden" }, { status: 403 }),
    } as any);
    expect((await call("POST", { archived: true })).status).toBe(403);
    expect(updateEpic).not.toHaveBeenCalled();
  });
});
