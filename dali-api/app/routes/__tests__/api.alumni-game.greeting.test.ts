import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));

import { mockedPrisma } from "~/test-utils/prisma";
import { requireLabMemberSession } from "~/lib/auth";
import { loader } from "../api.alumni-game.greeting";

const db = mockedPrisma();

const get = async (user?: string) => {
  const res = (await loader({
    request: new Request(`https://os.example/api/alumni-game/greeting${user === undefined ? "" : `?user=${user}`}`),
  } as never)) as Response;
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "me" } } } as never);
});

describe("GET /api/alumni-game/greeting", () => {
  it("rejects a caller without a member session", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: Response.json({}, { status: 403 }) } as never);
    expect((await get("u2")).status).toBe(403);
    expect(db.user.findFirst).not.toHaveBeenCalled();
  });

  it("returns the alum's greeting, and only their first name and greeting", async () => {
    db.user.findFirst.mockResolvedValue({ firstName: "Grace", labGreeting: " Hey hey! " } as never);
    expect(await get("u2")).toEqual({ status: 200, body: { name: "Grace", greeting: "Hey hey!" } });
    expect(db.user.findFirst).toHaveBeenCalledWith({
      where: { id: "u2", pixelAvatar: { isNot: null } },
      select: { firstName: true, labGreeting: true },
    });
  });

  it("returns no greeting when they haven't set one", async () => {
    db.user.findFirst.mockResolvedValue({ firstName: "Grace", labGreeting: "  " } as never);
    expect((await get("u2")).body.greeting).toBeNull();
  });

  it("404s for someone without a pixel self, and 400s without anyone", async () => {
    db.user.findFirst.mockResolvedValue(null as never);
    expect((await get("ghost")).status).toBe(404);
    expect((await get()).status).toBe(400);
  });
});
