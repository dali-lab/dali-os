import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  isLabMemberSession: vi.fn(async () => true),
  forbidden: vi.fn(() => new Response("Forbidden", { status: 403 })),
}));
vi.mock("~/lib/cors", () => ({ withCors: (_r: Request, res: Response) => res }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));

import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { canUseRooms, requireRoomBookingUser } from "~/rooms/lib/access.server";

const request = new Request("http://x/api/rooms");
const roles = (over: Record<string, boolean> = {}) =>
  ({ isLabMember: true, hasAlumniView: false, ...over }) as never;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isLabMemberSession).mockResolvedValue(true);
  vi.mocked(getUserRoles).mockResolvedValue(roles());
});

describe("requireRoomBookingUser", () => {
  it("lets an active member through", async () => {
    expect(await requireRoomBookingUser(request)).toMatchObject({ ok: true, user: { sub: "u1" } });
  });

  it("rejects an alum with 403", async () => {
    vi.mocked(getUserRoles).mockResolvedValue(roles({ hasAlumniView: true }));
    const res = await requireRoomBookingUser(request);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(403);
  });

  it("rejects a non-member before reading roles", async () => {
    vi.mocked(isLabMemberSession).mockResolvedValue(false);
    expect((await requireRoomBookingUser(request)).ok).toBe(false);
    expect(getUserRoles).not.toHaveBeenCalled();
  });
});

describe("canUseRooms", () => {
  it("is true for a member, false for an alum or a non-member", async () => {
    expect(await canUseRooms("u1")).toBe(true);
    vi.mocked(getUserRoles).mockResolvedValue(roles({ hasAlumniView: true }));
    expect(await canUseRooms("u1")).toBe(false);
    vi.mocked(getUserRoles).mockResolvedValue(roles({ isLabMember: false }));
    expect(await canUseRooms("u1")).toBe(false);
  });
});
