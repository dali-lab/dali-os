import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireProjectEditAccess: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));
vi.mock("~/projects/lib/epic-carryover.server", () => {
  class CarryoverSelectionError extends Error {}
  return { listCarryover: vi.fn(), applyCarryover: vi.fn(), CarryoverSelectionError };
});

import { requireProjectEditAccess } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { applyCarryover, CarryoverSelectionError, listCarryover } from "~/projects/lib/epic-carryover.server";
import { action, loader } from "~/projects/routes/api.projects.$id.epics.carryover";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const URL = "http://localhost/api/projects/p1/epics/carryover";

function get() {
  return loader({ request: new Request(URL), params: { id: "p1" } } as never) as Promise<Response>;
}

function post(body: unknown, method = "POST", raw?: string) {
  const request = new Request(URL, {
    method,
    headers: { "content-type": "application/json" },
    body: raw ?? JSON.stringify(body),
  });
  return action({ request, params: { id: "p1" } } as never) as Promise<Response>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  db.project.findUnique.mockResolvedValue({ kind: "Standard" });
  vi.mocked(listCarryover).mockResolvedValue({ sourceTerm: "26S", targetTerm: "26F", epics: [] });
  vi.mocked(applyCarryover).mockResolvedValue({ moved: 1, archived: 0 });
});

describe("GET /api/projects/:id/epics/carryover", () => {
  it("returns the gate response when access is denied", async () => {
    const denied = new Response("no", { status: 403 });
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: false, response: denied } as never);
    expect(await get()).toBe(denied);
    expect(listCarryover).not.toHaveBeenCalled();
  });

  it("returns the carryover list", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sourceTerm: "26S", targetTerm: "26F", epics: [] });
    expect(listCarryover).toHaveBeenCalledWith("p1");
  });

  it("404s on boards without epic management and on missing projects", async () => {
    db.project.findUnique.mockResolvedValue({ kind: "AlumniOutreach" });
    expect((await get()).status).toBe(404);
    db.project.findUnique.mockResolvedValue(null);
    expect((await get()).status).toBe(404);
    expect(listCarryover).not.toHaveBeenCalled();
  });
});

describe("POST /api/projects/:id/epics/carryover", () => {
  it("returns the gate response without moving anything when access is denied", async () => {
    const denied = new Response("no", { status: 403 });
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: false, response: denied } as never);
    expect(await post({ epicIds: ["e1"], archiveRest: false })).toBe(denied);
    expect(requireProjectEditAccess).toHaveBeenCalledWith(expect.any(Request), "p1");
    expect(applyCarryover).not.toHaveBeenCalled();
  });

  it("rejects non-POST methods", async () => {
    expect((await post(undefined, "DELETE", "")).status).toBe(405);
  });

  it("rejects malformed bodies", async () => {
    expect((await post(null, "POST", "{bad")).status).toBe(400);
    expect((await post({ epicIds: "e1", archiveRest: false })).status).toBe(400);
    expect((await post({ epicIds: [1], archiveRest: false })).status).toBe(400);
    expect((await post({ epicIds: ["e1"] })).status).toBe(400);
    expect(applyCarryover).not.toHaveBeenCalled();
  });

  it("404s on boards without epic management", async () => {
    db.project.findUnique.mockResolvedValue({ kind: "CoreBoard" });
    expect((await post({ epicIds: ["e1"], archiveRest: false })).status).toBe(404);
    expect(applyCarryover).not.toHaveBeenCalled();
  });

  it("applies the carryover as the signed-in member", async () => {
    const res = await post({ epicIds: ["e1"], archiveRest: true });
    expect(await res.json()).toEqual({ ok: true, moved: 1, archived: 0 });
    expect(applyCarryover).toHaveBeenCalledWith({
      projectId: "p1",
      epicIds: ["e1"],
      archiveRest: true,
      actorId: "u1",
      request: expect.any(Request),
    });
  });

  it("returns 400 when an id is not in the carryover list", async () => {
    vi.mocked(applyCarryover).mockRejectedValue(Object.assign(new CarryoverSelectionError(), { message: "Choose epics from the list to bring over." }));
    const res = await post({ epicIds: ["nope"], archiveRest: false });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Choose epics from the list to bring over." });
  });
});
