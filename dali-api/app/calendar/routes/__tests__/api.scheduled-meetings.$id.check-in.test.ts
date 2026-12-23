import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  isLabMemberSession: vi.fn(async () => true),
  forbidden: vi.fn(() => new Response("Forbidden", { status: 403 })),
}));
vi.mock("~/lib/cors", () => ({
  withCors: vi.fn((_req: Request, res: Response) => res),
  handlePreflight: vi.fn(() => null),
}));
vi.mock("~/calendar/lib/attendance-write.server", () => ({ selfCheckIn: vi.fn() }));

import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { selfCheckIn } from "~/calendar/lib/attendance-write.server";
import { action } from "../api.scheduled-meetings.$id.check-in";

const post = (body?: unknown) =>
  action({
    request: new Request("http://os.test/api/scheduled-meetings/m1/check-in", {
      method: "POST",
      body: body ? JSON.stringify(body) : undefined,
    }),
    params: { id: "m1" },
  } as never) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isLabMemberSession).mockResolvedValue(true);
  vi.mocked(selfCheckIn).mockResolvedValue({ kind: "ok", changed: true });
});

describe("POST /api/scheduled-meetings/:id/check-in", () => {
  it("checks in the signed-in member only, never someone named in the body", async () => {
    const res = await post({ userId: "someone-else" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(selfCheckIn).toHaveBeenCalledWith("m1", "u1");
  });

  it("is ok on a repeat check-in", async () => {
    vi.mocked(selfCheckIn).mockResolvedValue({ kind: "ok", changed: false });
    expect((await post()).status).toBe(200);
  });

  it("404s a meeting without self check-in", async () => {
    vi.mocked(selfCheckIn).mockResolvedValue({ kind: "not_found" });
    expect((await post()).status).toBe(404);
  });

  it("403s once the window has closed", async () => {
    vi.mocked(selfCheckIn).mockResolvedValue({ kind: "closed" });
    const res = await post();
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Check-in window has closed" });
  });

  it("400s with the reason otherwise", async () => {
    vi.mocked(selfCheckIn).mockResolvedValue({ kind: "invalid", error: "This meeting doesn't have a scheduled time yet" });
    expect((await post()).status).toBe(400);
  });

  it("forbids people outside the lab", async () => {
    vi.mocked(isLabMemberSession).mockResolvedValue(false);
    expect((await post()).status).toBe(403);
    expect(selfCheckIn).not.toHaveBeenCalled();
  });
});
