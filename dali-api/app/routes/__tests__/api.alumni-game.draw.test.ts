import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));

import { mockedPrisma } from "~/test-utils/prisma";
import { requireLabMemberSession } from "~/lib/auth";
import { action } from "../api.alumni-game.draw";
import { DRAW_COST } from "~/components/alumni-game/lucky-draw";
import { STORE } from "~/components/alumni-game/pixel-avatar";

const db = mockedPrisma();

const draw = (method = "POST") =>
  action({ request: new Request("https://os.example/api/alumni-game/draw", { method }) } as never) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
});

describe("POST /api/alumni-game/draw", () => {
  it("rejects a caller without a member session", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: new Response("no", { status: 403 }) } as never);
    expect((await draw()).status).toBe(403);
    expect(db.pixelAvatar.updateMany).not.toHaveBeenCalled();
  });

  it("rejects non-POST methods", async () => {
    expect((await draw("GET")).status).toBe(405);
  });

  it("asks for a pixel self first", async () => {
    db.pixelAvatar.findUnique.mockResolvedValue(null);
    expect((await draw()).status).toBe(409);
  });

  it("takes the cost and gives one unowned prize in a guarded write", async () => {
    vi.spyOn(Math, "random").mockReturnValueOnce(0.01).mockReturnValueOnce(0);
    db.pixelAvatar.findUnique.mockResolvedValue({ coins: 500, owned: [] } as never);
    db.pixelAvatar.updateMany.mockResolvedValue({ count: 1 } as never);
    const res = await draw();
    expect(res.status).toBe(200);
    const body = await res.json();
    const prize = STORE.find((e) => e.rarity === "S")!;
    expect(body).toEqual({
      ok: true,
      prize: { id: prize.id, label: prize.label, rarity: "S" },
      coins: 500 - DRAW_COST,
      owned: [prize.id],
    });
    expect(db.pixelAvatar.updateMany).toHaveBeenCalledWith({
      where: { userId: "u1", coins: { gte: DRAW_COST }, NOT: { owned: { has: prize.id } } },
      data: { coins: { decrement: DRAW_COST }, owned: { push: prize.id } },
    });
  });

  it("gives nothing and keeps the coins when there aren't enough", async () => {
    db.pixelAvatar.findUnique.mockResolvedValue({ coins: DRAW_COST - 1, owned: [] } as never);
    db.pixelAvatar.updateMany.mockResolvedValue({ count: 0 } as never);
    const res = await draw();
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Not enough coins yet.", coins: DRAW_COST - 1, owned: [] });
  });

  it("refuses once everything in the machine is owned", async () => {
    db.pixelAvatar.findUnique.mockResolvedValue({ coins: 9999, owned: STORE.map((e) => e.id) } as never);
    const res = await draw();
    expect(res.status).toBe(400);
    expect(db.pixelAvatar.updateMany).not.toHaveBeenCalled();
  });
});
