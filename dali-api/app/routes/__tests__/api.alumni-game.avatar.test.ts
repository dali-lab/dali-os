import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn(async () => ({ hasAlumniView: true })) }));

import { mockedPrisma } from "~/test-utils/prisma";
import { requireLabMemberSession } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { action } from "../api.alumni-game.avatar";

const db = mockedPrisma();

const post = (body: unknown, method = "POST") =>
  action({
    request: new Request("https://os.example/api/alumni-game/avatar", {
      method,
      body: method === "POST" ? JSON.stringify(body) : undefined,
      headers: { "Content-Type": "application/json" },
    }),
  } as never) as Promise<Response>;

const config = { skinTone: "tan", eyeColor: "green", hairColor: "blonde", hairstyle: "wavy" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({
    ok: true,
    auth: { user: { sub: "u1" } },
  } as never);
  db.pixelAvatar.upsert.mockResolvedValue({} as never);
});

describe("POST /api/alumni-game/avatar", () => {
  it("rejects a caller without a member session", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({
      ok: false,
      response: new Response("no", { status: 403 }),
    } as never);
    const res = await post(config);
    expect(res.status).toBe(403);
    expect(db.pixelAvatar.upsert).not.toHaveBeenCalled();
  });

  it("rejects non-POST methods", async () => {
    const res = await post(undefined, "GET");
    expect(res.status).toBe(405);
  });

  it("rejects an avatar outside the catalogs", async () => {
    for (const bad of [
      null,
      {},
      { ...config, hairstyle: "mohawk" },
      { ...config, skinTone: "neon" },
      { ...config, eyeColor: "laser" },
      { ...config, hairColor: "rainbow" },
    ]) {
      const res = await post(bad);
      expect(res.status).toBe(400);
    }
    expect(db.pixelAvatar.upsert).not.toHaveBeenCalled();
  });

  it("upserts exactly the catalog fields for the signed-in user", async () => {
    const res = await post({ ...config, userId: "someone-else", extra: "ignored" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const saved = { ...config, outfit: "dali", bottom: "pants", shoes: "sneakers", face: "default", items: [], item: "none" };
    expect(db.pixelAvatar.upsert).toHaveBeenCalledWith({
      where: { userId: "u1" },
      create: { userId: "u1", ...saved },
      update: saved,
    });
  });

  it("saves a face the member owns and refuses one they don't", async () => {
    db.pixelAvatar.findUnique.mockResolvedValue({ owned: ["face:wink"] } as never);
    expect((await post({ ...config, face: "wink" })).status).toBe(200);
    expect(db.pixelAvatar.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ face: "wink" }) }));
    const res = await post({ ...config, face: "money" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Buy Money eyes in the store first.");
    expect((await post({ ...config, face: "frown" })).status).toBe(400);
  });

  it("saves shoes the member owns, refuses ones they don't, and rejects shoes outside the catalog", async () => {
    db.pixelAvatar.findUnique.mockResolvedValue({ owned: ["shoes:red"] } as never);
    expect((await post({ ...config, shoes: "red" })).status).toBe(200);
    expect(db.pixelAvatar.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ shoes: "red" }) }));
    const res = await post({ ...config, shoes: "rainbow" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Buy Rainbow sneakers in the store first.");
    expect((await post({ ...config, shoes: "clogs" })).status).toBe(400);
  });

  it("refuses store parts the member hasn't bought", async () => {
    db.pixelAvatar.findUnique.mockResolvedValue({ owned: ["item:blush"] } as never);
    const res = await post({ ...config, item: "glasses" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Buy Glasses in the store first.");
    expect(db.pixelAvatar.upsert).not.toHaveBeenCalled();
  });

  it("saves store parts the member owns", async () => {
    db.pixelAvatar.findUnique.mockResolvedValue({ owned: ["item:glasses"] } as never);
    const res = await post({ ...config, item: "glasses" });
    expect(res.status).toBe(200);
    expect(db.pixelAvatar.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: expect.objectContaining({ items: ["glasses"], item: "glasses" }) }),
    );
  });

  it("saves several accessories at once when all are owned", async () => {
    db.pixelAvatar.findUnique.mockResolvedValue({ owned: ["item:glasses", "item:wings"] } as never);
    expect((await post({ ...config, items: ["wings", "glasses"] })).status).toBe(200);
    expect(db.pixelAvatar.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: expect.objectContaining({ items: ["glasses", "wings"] }) }),
    );
    const res = await post({ ...config, items: ["glasses", "halo"] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Buy Angel halo in the store first.");
    expect((await post({ ...config, items: ["glasses", "sunglasses"] })).status).toBe(400);
  });

  it("adds coins earned before the avatar existed once it is saved", async () => {
    db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
    db.pixelAvatar.findUnique.mockResolvedValue(null);
    db.coinGrant.findMany.mockResolvedValue([{ id: "g1", amount: 150 }] as never);
    expect((await post(config)).status).toBe(200);
    expect(db.pixelAvatar.update).toHaveBeenCalledWith({ where: { userId: "u1" }, data: { coins: { increment: 150 } } });
    expect(vi.mocked(db.pixelAvatar.upsert).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(db.pixelAvatar.update).mock.invocationCallOrder[0],
    );
  });

  it("rejects an outfit or item outside the catalogs", async () => {
    for (const bad of [{ ...config, outfit: "cape" }, { ...config, outfit: "navy" }, { ...config, item: "tiara" }, { ...config, items: ["tiara"] }]) {
      expect((await post(bad)).status).toBe(400);
    }
  });

  it("saves the avatar but never sets the onboarding step for someone who is not an alum", async () => {
    vi.mocked(getUserRoles).mockResolvedValueOnce({ hasAlumniView: false } as never);
    const res = await post(config);
    expect(res.status).toBe(200);
    expect(db.pixelAvatar.upsert).toHaveBeenCalled();
    expect(db.user.updateMany).not.toHaveBeenCalled();
  });

  it("puts someone with no saved step on the lab path, and leaves a saved step alone", async () => {
    db.user.updateMany.mockResolvedValue({ count: 1 } as never);
    await post(config);
    expect(db.user.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", alumniOnboardingStep: null, alumniOnboardedAt: null },
      data: { alumniOnboardingStep: "lab" },
    });
  });

  it("does not touch the step when the avatar is invalid", async () => {
    await post({ ...config, hairstyle: "mohawk" });
    expect(db.user.updateMany).not.toHaveBeenCalled();
  });
});
