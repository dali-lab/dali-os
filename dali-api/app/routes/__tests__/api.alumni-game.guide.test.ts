import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));

import { mockedPrisma } from "~/test-utils/prisma";
import { requireLabMemberSession } from "~/lib/auth";
import { action } from "../api.alumni-game.guide";
import { GUIDE_REWARD } from "~/components/alumni-game/lorie";

const db = mockedPrisma();

const finish = (method = "POST") =>
  action({ request: new Request("https://os.example/api/alumni-game/guide", { method }) } as never) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  db.pixelAvatar.updateMany.mockResolvedValue({ count: 1 });
  db.pixelAvatar.findUnique.mockResolvedValue({ coins: 45 } as never);
});

describe("POST /api/alumni-game/guide", () => {
  it("rejects a caller without a member session", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: new Response("no", { status: 403 }) } as never);
    expect((await finish()).status).toBe(403);
    expect(db.pixelAvatar.updateMany).not.toHaveBeenCalled();
  });

  it("rejects non-POST methods", async () => {
    expect((await finish("GET")).status).toBe(405);
    expect(db.pixelAvatar.updateMany).not.toHaveBeenCalled();
  });

  it("marks the guide done and pays the reward in one guarded write", async () => {
    const res = await finish();
    expect(await res.json()).toEqual({ ok: true, rewarded: GUIDE_REWARD, coins: 45 });
    expect(db.pixelAvatar.updateMany).toHaveBeenCalledWith({
      where: { userId: "u1", guideDoneAt: null },
      data: { guideDoneAt: expect.any(Date), coins: { increment: GUIDE_REWARD } },
    });
  });

  it("pays nothing the second time", async () => {
    db.pixelAvatar.updateMany.mockResolvedValue({ count: 0 });
    expect(await (await finish()).json()).toEqual({ ok: true, rewarded: 0, coins: 45 });
  });

  it("asks for a pixel self first", async () => {
    db.pixelAvatar.updateMany.mockResolvedValue({ count: 0 });
    db.pixelAvatar.findUnique.mockResolvedValue(null);
    expect((await finish()).status).toBe(409);
  });
});
