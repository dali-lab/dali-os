import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireProjectEditAccess: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));
vi.mock("~/core/lib/milestones.server", () => {
  class MilestoneError extends Error {
    constructor(
      message: string,
      public status = 400,
    ) {
      super(message);
    }
  }
  return { MilestoneError, setChecklistCheck: vi.fn() };
});

import { requireProjectEditAccess } from "~/lib/auth";
import { MilestoneError, setChecklistCheck } from "~/core/lib/milestones.server";
import { action } from "~/projects/routes/api.projects.$id.milestone-checks";

function send(body: unknown, method = "POST", raw?: string) {
  const request = new Request("http://localhost/api/projects/p1/milestone-checks", {
    method,
    headers: { "content-type": "application/json" },
    body: method === "GET" ? undefined : (raw ?? JSON.stringify(body)),
  });
  return action({ request, params: { id: "p1" } } as any) as Promise<Response>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as any);
  vi.mocked(setChecklistCheck).mockResolvedValue(undefined);
});

describe("POST /api/projects/:id/milestone-checks", () => {
  it("ticks an item for this project", async () => {
    const res = await send({ itemId: "i1", done: true });
    expect(res.status).toBe(200);
    expect(setChecklistCheck).toHaveBeenCalledWith({ itemId: "i1", projectId: "p1", done: true });
  });

  it("unticks an item", async () => {
    await send({ itemId: "i1", done: false });
    expect(setChecklistCheck).toHaveBeenCalledWith({ itemId: "i1", projectId: "p1", done: false });
  });

  it("only lets the project's team (or Core) tick items", async () => {
    const denied = new Response("no", { status: 403 });
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: false, response: denied } as any);
    expect(await send({ itemId: "i1", done: true })).toBe(denied);
    expect(requireProjectEditAccess).toHaveBeenCalledWith(expect.any(Request), "p1");
    expect(setChecklistCheck).not.toHaveBeenCalled();
  });

  it("refuses other methods and bad bodies", async () => {
    expect((await send(null, "GET")).status).toBe(405);
    expect((await send(null, "POST", "{not json")).status).toBe(400);
    expect((await send({ itemId: "i1" })).status).toBe(400);
    expect((await send({ itemId: "", done: true })).status).toBe(400);
    expect((await send({ itemId: "i1", done: "yes" })).status).toBe(400);
    expect(setChecklistCheck).not.toHaveBeenCalled();
  });

  it("returns 404 for an item not shown on this project", async () => {
    vi.mocked(setChecklistCheck).mockRejectedValue(new MilestoneError("Checklist item not found", 404));
    const res = await send({ itemId: "i9", done: true });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Checklist item not found" });
  });
});
