import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  isLabMemberSession: vi.fn(async () => true),
  forbidden: vi.fn(() => new Response("Forbidden", { status: 403 })),
}));
vi.mock("~/calendar/lib/attendance-prompt.server", () => ({
  loadPromptContext: vi.fn(),
  attendancePromptPayload: vi.fn(),
  claimAttendancePrompt: vi.fn(),
}));

import { requireAuth, isLabMemberSession } from "~/lib/auth";
import {
  attendancePromptPayload,
  claimAttendancePrompt,
  loadPromptContext,
  type PromptContext,
} from "~/calendar/lib/attendance-prompt.server";
import { action, loader } from "../api.scheduled-meetings.$id.attendance-prompt";

const ctx = { rank: "organizer" } as unknown as PromptContext;
const URL_BASE = "http://os.test/api/scheduled-meetings/m1/attendance-prompt";

const get = (qs = "?occurrence=2026-12-18T20:00:00.000Z") =>
  loader({ request: new Request(URL_BASE + qs), params: { id: "m1" } } as never) as Promise<Response>;
const post = (body: unknown = { occurrence: "2026-12-18T20:00:00.000Z" }) =>
  action({
    request: new Request(URL_BASE, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    params: { id: "m1" },
  } as never) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "org-1" } } as never);
  vi.mocked(isLabMemberSession).mockResolvedValue(true);
  vi.mocked(loadPromptContext).mockResolvedValue({ kind: "ok", ctx });
});

describe("GET attendance-prompt", () => {
  it("returns the payload for the occurrence asked for", async () => {
    vi.mocked(attendancePromptPayload).mockResolvedValue({ claim: "none" } as never);
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ claim: "none" });
    expect(vi.mocked(loadPromptContext).mock.calls[0]![2]).toEqual(new Date("2026-12-18T20:00:00.000Z"));
    expect(attendancePromptPayload).toHaveBeenCalledWith(ctx, "org-1");
  });

  it("refuses signed-out people, people outside the lab and people who can't mark", async () => {
    vi.mocked(requireAuth).mockResolvedValueOnce({ ok: false, response: new Response(null, { status: 401 }) } as never);
    expect((await get()).status).toBe(401);
    vi.mocked(isLabMemberSession).mockResolvedValueOnce(false);
    expect((await get()).status).toBe(403);
    vi.mocked(loadPromptContext).mockResolvedValueOnce({ kind: "forbidden" });
    expect((await get()).status).toBe(403);
    expect(attendancePromptPayload).not.toHaveBeenCalled();
  });

  it("answers 409 on a self check-in meeting and 404 on a missing or cancelled one", async () => {
    vi.mocked(loadPromptContext).mockResolvedValueOnce({ kind: "self_check_in" });
    expect((await get()).status).toBe(409);
    vi.mocked(loadPromptContext).mockResolvedValueOnce({ kind: "not_found" });
    expect((await get()).status).toBe(404);
  });
});

describe("POST attendance-prompt", () => {
  it("tells the winner they have the modal", async () => {
    vi.mocked(claimAttendancePrompt).mockResolvedValue({ kind: "claimed" });
    const res = await post();
    expect(await res.json()).toEqual({ claimed: true });
    expect(claimAttendancePrompt).toHaveBeenCalledWith(ctx, "org-1");
  });

  it("says why a claim lost", async () => {
    for (const kind of ["taken", "over", "all_marked"] as const) {
      vi.mocked(claimAttendancePrompt).mockResolvedValueOnce({ kind });
      const res = await post();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ claimed: false, reason: kind });
    }
  });

  it("answers 425 with the claimant's own time when asked too early", async () => {
    vi.mocked(claimAttendancePrompt).mockResolvedValue({ kind: "too_early", askAt: new Date("2026-12-18T20:05:20.000Z") });
    const res = await post();
    expect(res.status).toBe(425);
    expect(await res.json()).toEqual({ claimed: false, reason: "too_early", askAt: "2026-12-18T20:05:20.000Z" });
  });

  it("rejects other methods and bad bodies without claiming", async () => {
    const put = await action({ request: new Request(URL_BASE, { method: "PUT" }), params: { id: "m1" } } as never);
    expect((put as Response).status).toBe(405);
    expect((await post({ occurrence: 5 })).status).toBe(400);
    vi.mocked(loadPromptContext).mockResolvedValueOnce({ kind: "forbidden" });
    expect((await post()).status).toBe(403);
    expect(claimAttendancePrompt).not.toHaveBeenCalled();
  });
});
