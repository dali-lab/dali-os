import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));

import { mockedPrisma } from "~/test-utils/prisma";
import { requireLabMemberSession } from "~/lib/auth";
import { action } from "../api.alumni-game.store";

const db = mockedPrisma();

const buy = (body: unknown, method = "POST") =>
  action({
    request: new Request("https://os.example/api/alumni-game/store", {
      method,
      body: method === "POST" ? JSON.stringify(body) : undefined,
      headers: { "Content-Type": "application/json" },
    }),
  } as never) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
});

describe("POST /api/alumni-game/store", () => {
  it("rejects a caller without a member session", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({
      ok: false,
      response: new Response("no", { status: 403 }),
    } as never);
    expect((await buy({ item: "item:glasses" })).status).toBe(403);
    expect(db.pixelAvatar.updateMany).not.toHaveBeenCalled();
  });

  it("rejects non-POST methods", async () => {
    expect((await buy(undefined, "GET")).status).toBe(405);
  });

  it("rejects anything that isn't for sale, including free parts", async () => {
    for (const item of [undefined, "outfit:cape", "outfit:navy", "outfit:dali", "item:none", "hair:short", 5]) {
      expect((await buy({ item })).status).toBe(400);
    }
    expect(db.pixelAvatar.updateMany).not.toHaveBeenCalled();
  });

  it("takes the price and adds the item in one guarded write", async () => {
    db.pixelAvatar.updateMany.mockResolvedValue({ count: 1 } as never);
    db.pixelAvatar.findUnique.mockResolvedValue({ coins: 10, owned: ["item:glasses"] } as never);
    const res = await buy({ item: "item:glasses" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, coins: 10, owned: ["item:glasses"] });
    expect(db.pixelAvatar.updateMany).toHaveBeenCalledWith({
      where: { userId: "u1", coins: { gte: 80 }, NOT: { owned: { has: "item:glasses" } } },
      data: { coins: { decrement: 80 }, owned: { push: "item:glasses" } },
    });
  });

  it("says when there aren't enough coins", async () => {
    db.pixelAvatar.updateMany.mockResolvedValue({ count: 0 } as never);
    db.pixelAvatar.findUnique.mockResolvedValue({ coins: 4, owned: [] } as never);
    const res = await buy({ item: "item:sunglasses" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Not enough coins yet.", coins: 4, owned: [] });
  });

  it("doesn't charge twice for something already owned", async () => {
    db.pixelAvatar.updateMany.mockResolvedValue({ count: 0 } as never);
    db.pixelAvatar.findUnique.mockResolvedValue({ coins: 30, owned: ["item:glasses"] } as never);
    const res = await buy({ item: "item:glasses" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, coins: 30, owned: ["item:glasses"] });
  });

  it("asks for a saved avatar before shopping", async () => {
    db.pixelAvatar.updateMany.mockResolvedValue({ count: 0 } as never);
    db.pixelAvatar.findUnique.mockResolvedValue(null);
    expect((await buy({ item: "item:glasses" })).status).toBe(409);
  });
});
