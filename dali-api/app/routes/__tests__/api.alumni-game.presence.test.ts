import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));

import { requireLabMemberSession } from "~/lib/auth";
import { resetPresence, heartbeat, presenceCounts } from "~/alumni/lib/alumni-presence.server";
import { SERVER_CAPACITY } from "~/components/alumni-game/servers";
import { DEFAULT_AVATAR } from "~/components/alumni-game/pixel-avatar";
import { action } from "../api.alumni-game.presence";

const post = (body: unknown) =>
  action({
    request: new Request("https://os.example/api/alumni-game/presence", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    }),
  } as never) as Promise<Response>;

async function fillRoom(server: "lab-1" | "lab-2") {
  for (let i = 0; i < SERVER_CAPACITY; i++) {
    await heartbeat(server, { userId: `${server}-${i}`, name: "x", avatar: DEFAULT_AVATAR, x: 0, y: 0 });
  }
}

const beat = { server: "lab-1", avatar: DEFAULT_AVATAR, x: 1280, y: 980 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("REDIS_URL", "");
  resetPresence();
  vi.mocked(requireLabMemberSession).mockResolvedValue({
    ok: true,
    auth: { user: { sub: "u1", firstName: "Ada" } },
  } as never);
});

afterEach(() => vi.unstubAllEnvs());

describe("POST /api/alumni-game/presence", () => {
  it("rejects a caller without a member session", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({
      ok: false,
      response: new Response("no", { status: 403 }),
    } as never);
    expect((await post(beat)).status).toBe(403);
  });

  it("rejects an unknown server, bad avatar or missing coordinates", async () => {
    for (const bad of [
      { ...beat, server: "lab-99" },
      { ...beat, avatar: { skinTone: "neon" } },
      { ...beat, x: "here" },
      { ...beat, y: Infinity },
      null,
    ]) {
      expect((await post(bad)).status).toBe(400);
    }
  });

  it("returns the other players and per-server counts", async () => {
    await heartbeat("lab-1", { userId: "u2", name: "Grace", avatar: DEFAULT_AVATAR, x: 500, y: 700 });
    const res = await post(beat);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.server).toBe("lab-1");
    expect(data.counts["lab-1"]).toBe(2);
    expect(data.players).toEqual([
      { id: "u2", name: "Grace", avatar: DEFAULT_AVATAR, x: 500, y: 700 },
    ]);
  });

  it("places the caller in the next room when the chosen one is full", async () => {
    await fillRoom("lab-1");
    const res = await post(beat);
    expect(res.status).toBe(200);
    expect((await res.json()).server).toBe("lab-2");
  });

  it("answers 409 when every room is full", async () => {
    await fillRoom("lab-1");
    await fillRoom("lab-2");
    const res = await post(beat);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("full");
  });

  it("passes on which way another player is sitting", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({
      ok: true,
      auth: { user: { sub: "u2", firstName: "Grace" } },
    } as never);
    await post({ ...beat, sitting: "left" });
    vi.mocked(requireLabMemberSession).mockResolvedValue({
      ok: true,
      auth: { user: { sub: "u1", firstName: "Ada" } },
    } as never);
    expect((await (await post(beat)).json()).players[0].sitting).toBe("left");
  });

  it("ignores a sitting value that is not a direction", async () => {
    await post({ ...beat, sitting: "sideways" });
    const seen = await heartbeat("lab-1", { userId: "u2", name: "Grace", avatar: DEFAULT_AVATAR, x: 0, y: 0 });
    expect(seen.ok && seen.players[0].sitting).toBeUndefined();
  });

  it("clamps coordinates into the world", async () => {
    const res = await post({ ...beat, x: 99999, y: -50 });
    expect(res.status).toBe(200);
    const again = await post({ ...beat, server: "lab-1" });
    expect(again.status).toBe(200);
  });

  it("drops the player on leave", async () => {
    await post(beat);
    const res = await post({ intent: "leave" });
    expect((await res.json()).ok).toBe(true);
    expect((await presenceCounts())["lab-1"]).toBe(0);
  });
});
