import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/alumni/lib/presence-access.server", () => ({ requirePresenceSession: vi.fn() }));

import { requirePresenceSession } from "~/alumni/lib/presence-access.server";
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
  vi.mocked(requirePresenceSession).mockResolvedValue({
    ok: true,
    auth: { user: { sub: "u1", firstName: "Ada" } },
  } as never);
});

afterEach(() => vi.unstubAllEnvs());

describe("POST /api/alumni-game/presence", () => {
  it("rejects a caller without a member session", async () => {
    vi.mocked(requirePresenceSession).mockResolvedValue({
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
    vi.mocked(requirePresenceSession).mockResolvedValue({
      ok: true,
      auth: { user: { sub: "u2", firstName: "Grace" } },
    } as never);
    await post({ ...beat, sitting: "left" });
    vi.mocked(requirePresenceSession).mockResolvedValue({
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

describe("pods over /api/alumni-game/presence", () => {
  it("passes a known pod through and drops anything else", async () => {
    await heartbeat("lab-1", { userId: "u2", name: "Bo", avatar: DEFAULT_AVATAR, x: 0, y: 0, pod: "pod-appa" });
    const res = await (await post({ ...beat, pod: "fridge" })).json();
    expect(res.players).toEqual([expect.objectContaining({ id: "u2", pod: "pod-appa" })]);
    const other = await heartbeat("lab-1", { userId: "u3", name: "Cy", avatar: DEFAULT_AVATAR, x: 0, y: 0 });
    expect(other.ok && other.players.find((p) => p.userId === "u1")?.pod).toBeUndefined();
  });

  it("rejects a kick for an unknown server or something that isn't a pod", async () => {
    for (const bad of [
      { intent: "kick", server: "lab-9", pod: "pod-appa" },
      { intent: "kick", server: "lab-1", pod: "fridge" },
      { intent: "kick", server: "lab-1" },
    ]) {
      expect((await post(bad)).status).toBe(400);
    }
  });

  it("kicks whoever is in the pod and tells them on their next heartbeat", async () => {
    await heartbeat("lab-1", { userId: "u2", name: "Bo", avatar: DEFAULT_AVATAR, x: 0, y: 0, pod: "pod-appa" });
    const res = await post({ intent: "kick", server: "lab-1", pod: "pod-appa" });
    expect(await res.json()).toEqual({ ok: true, kicked: 1 });
    vi.mocked(requirePresenceSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u2", firstName: "Bo" } } } as never);
    const next = await (await post({ ...beat, pod: "pod-appa" })).json();
    expect(next.kickedFrom).toBe("pod-appa");
  });
});

describe("gestures over /api/alumni-game/presence", () => {
  it("passes a gesture on to the other players in the room", async () => {
    await post({ ...beat, emote: { id: "e1", kind: "hug", target: "u2" } });
    const seen = await heartbeat("lab-1", { userId: "u2", name: "Grace", avatar: DEFAULT_AVATAR, x: 0, y: 0 });
    expect(seen.ok && seen.players[0].emote).toEqual({ id: "e1", kind: "hug", target: "u2" });
  });

  it("drops a gesture that isn't one of the lab's, or is malformed", async () => {
    for (const emote of [
      { id: "e1", kind: "punch" },
      { id: "e1", kind: "wave" },
      { kind: "dance" },
      { id: "", kind: "dance" },
      { id: "x".repeat(41), kind: "dance" },
      { id: "e1", kind: "dance", target: 5 },
      "dance",
    ]) {
      expect((await post({ ...beat, emote })).status).toBe(200);
      const seen = await heartbeat("lab-1", { userId: "u2", name: "Grace", avatar: DEFAULT_AVATAR, x: 0, y: 0 });
      expect(seen.ok && seen.players[0].emote).toBeUndefined();
    }
  });

  it("stops showing a gesture once the player stops sending it", async () => {
    await post({ ...beat, emote: { id: "e1", kind: "dance" } });
    await post(beat);
    const seen = await heartbeat("lab-1", { userId: "u2", name: "Grace", avatar: DEFAULT_AVATAR, x: 0, y: 0 });
    expect(seen.ok && seen.players[0].emote).toBeUndefined();
  });
});
