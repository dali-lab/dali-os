import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireProjectEditAccess: vi.fn() }));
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

import { requireProjectEditAccess } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { deleteEpic, updateEpic, InvalidDependencyTargetError } from "~/projects/lib/epics.server";
import { action } from "~/projects/routes/api.epics.$id";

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
