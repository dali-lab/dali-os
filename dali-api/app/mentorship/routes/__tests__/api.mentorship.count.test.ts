import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("../../lib/visibility", () => ({ canViewMentorship: vi.fn() }));
vi.mock("../../lib/overdue.server", () => ({ overdueNoteCount: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { canViewMentorship } from "../../lib/visibility";
import { overdueNoteCount } from "../../lib/overdue.server";
import { loader } from "../api.mentorship.count";

const load = () => loader({ request: new Request("http://localhost/api/mentorship/count") } as any) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "m1" } } as any);
  vi.mocked(canViewMentorship).mockResolvedValue(true);
  vi.mocked(overdueNoteCount).mockResolvedValue(3);
});

describe("GET /api/mentorship/count", () => {
  it("returns the viewer's overdue note count", async () => {
    const res = await load();
    expect(await res.json()).toEqual({ count: 3 });
    expect(overdueNoteCount).toHaveBeenCalledWith("m1", expect.any(Request));
  });

  it("rejects a signed-out request", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as any);
    const res = await load();
    expect(res.status).toBe(401);
    expect(overdueNoteCount).not.toHaveBeenCalled();
  });

  it("returns zero for someone who can't open Mentorship", async () => {
    vi.mocked(canViewMentorship).mockResolvedValue(false);
    const res = await load();
    expect(await res.json()).toEqual({ count: 0 });
    expect(overdueNoteCount).not.toHaveBeenCalled();
  });
});
