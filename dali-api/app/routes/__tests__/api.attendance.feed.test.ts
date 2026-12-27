import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  isLabMemberSession: vi.fn(),
  forbidden: () => Response.json({ error: "Forbidden" }, { status: 403 }),
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/attendance-feed.server", () => ({ loadAttendanceFeed: vi.fn(), loadAttendanceCard: vi.fn() }));

import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { loadAttendanceCard, loadAttendanceFeed } from "~/lib/attendance-feed.server";
import { loader } from "../api.attendance.feed";

const get = (qs: string) =>
  loader({ request: new Request(`http://localhost/api/attendance/feed${qs}`), params: {}, context: {} } as never) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isLabMemberSession).mockResolvedValue(true);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(loadAttendanceFeed).mockResolvedValue({ items: [], nextCursor: null });
});

describe("GET /api/attendance/feed", () => {
  it("pages the feed with the query and cursor", async () => {
    const res = await get("?q=sync&cursor=abc");
    expect(res.status).toBe(200);
    expect(loadAttendanceFeed).toHaveBeenCalledWith({ userId: "u1", core: false }, { q: "sync", cursor: "abc" });
  });

  it("returns one sitting's card when asked for a meeting", async () => {
    vi.mocked(loadAttendanceCard).mockResolvedValue({ id: "m1:1" } as never);
    const res = await get("?meetingId=m1&occurrenceStart=2026-12-10T20:00:00.000Z");
    expect(await res.json()).toEqual({ card: { id: "m1:1" } });
    expect(loadAttendanceCard).toHaveBeenCalledWith({ userId: "u1", core: false }, "m1", new Date("2026-12-10T20:00:00.000Z"));
    expect(loadAttendanceFeed).not.toHaveBeenCalled();
  });

  it("404s a sitting the viewer can't see", async () => {
    vi.mocked(loadAttendanceCard).mockResolvedValue(null);
    expect((await get("?meetingId=m1&occurrenceStart=2026-12-10T20:00:00.000Z")).status).toBe(404);
  });

  it("400s a card request without an occurrence", async () => {
    expect((await get("?meetingId=m1")).status).toBe(400);
    expect(loadAttendanceCard).not.toHaveBeenCalled();
  });

  it("refuses people outside the lab", async () => {
    vi.mocked(isLabMemberSession).mockResolvedValue(false);
    expect((await get("")).status).toBe(403);
  });
});
