import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireProjectEditAccess: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/cors", () => ({ withCors: (_r: Request, res: Response) => res, handlePreflight: () => null }));
vi.mock("~/projects/lib/sprint-settings.server", async () => {
  class SprintSettingsError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  }
  return { SprintSettingsError, updateSprintSettings: vi.fn() };
});

import { requireProjectEditAccess } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { SprintSettingsError, updateSprintSettings } from "~/projects/lib/sprint-settings.server";
import { action, loader } from "~/projects/routes/api.projects.$id.sprint-settings";

const post = (body: unknown, method = "POST") =>
  action({
    request: new Request("http://localhost/api/projects/p1/sprint-settings", { method, body: JSON.stringify(body) }),
    params: { id: "p1" },
  } as never) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
});

describe("POST /api/projects/:id/sprint-settings", () => {
  it("returns the gate response when access is denied", async () => {
    const denied = new Response("no", { status: 403 });
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: false, response: denied } as never);
    expect(await post({ anchor: "Monday" })).toBe(denied);
    expect(updateSprintSettings).not.toHaveBeenCalled();
  });

  it("saves and returns the result", async () => {
    vi.mocked(updateSprintSettings).mockResolvedValue({ anchor: "Monday", weekday: null, meetingId: null, resnapped: 2 });
    const res = await post({ anchor: "Monday" });
    expect(await res.json()).toEqual({ anchor: "Monday", weekday: null, meetingId: null, resnapped: 2 });
    expect(updateSprintSettings).toHaveBeenCalledWith("p1", { anchor: "Monday" }, { actorId: "u1", request: expect.any(Request) });
  });

  it("maps validation errors to their status and rejects other methods and bodies", async () => {
    vi.mocked(updateSprintSettings).mockRejectedValue(new SprintSettingsError("Choose a weekday", 400));
    const res = await post({ anchor: "Weekday" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Choose a weekday" });
    expect((await post({}, "PUT")).status).toBe(405);
    const bad = await action({
      request: new Request("http://localhost/x", { method: "POST", body: "{nope" }),
      params: { id: "p1" },
    } as never);
    expect((bad as Response).status).toBe(400);
  });
});

describe("GET /api/projects/:id/sprint-settings", () => {
  it("returns the stored settings", async () => {
    (prisma.project as unknown as { findUnique: ReturnType<typeof vi.fn> }).findUnique = vi
      .fn()
      .mockResolvedValue({ sprintAnchor: "Weekday", sprintWeekday: 3, sprintMeetingId: null });
    const res = (await loader({
      request: new Request("http://localhost/x"),
      params: { id: "p1" },
    } as never)) as Response;
    expect(await res.json()).toEqual({ anchor: "Weekday", weekday: 3, meetingId: null });
  });
});
