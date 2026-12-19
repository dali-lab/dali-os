import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { SERVER_CAPACITY } from "~/components/alumni-game/servers";
import { DEFAULT_AVATAR } from "~/components/alumni-game/pixel-avatar";

const redisData = new Map<string, Map<string, string>>();
const roundTrips = { count: 0 };

class FakeRedis {
  on() {
    return this;
  }
  disconnect() {}
  async hgetall(key: string) {
    return Object.fromEntries(redisData.get(key) ?? []);
  }
  async hset(key: string, field: string, value: string) {
    if (!redisData.has(key)) redisData.set(key, new Map());
    redisData.get(key)!.set(field, value);
    return 1;
  }
  async hget(key: string, field: string) {
    return redisData.get(key)?.get(field) ?? null;
  }
  async hdel(key: string, ...fields: string[]) {
    for (const f of fields) redisData.get(key)?.delete(f);
    return fields.length;
  }
  async pexpire() {
    return 1;
  }
  pipeline() {
    const queued: (() => Promise<unknown>)[] = [];
    const pipe = new Proxy(
      {},
      {
        get: (_t, op: string) =>
          op === "exec"
            ? async () => {
                roundTrips.count++;
                const out: [null, unknown][] = [];
                for (const run of queued) out.push([null, await run()]);
                return out;
              }
            : (...args: unknown[]) => {
                queued.push(() => (this as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[op](...args));
                return pipe;
              },
      },
    );
    return pipe;
  }
}

vi.mock("ioredis", () => ({
  default: class {
    constructor() {
      return new FakeRedis();
    }
  },
}));

import { heartbeat, kickFromPod, presenceCounts, leave, resetPresence } from "../alumni-presence.server";

const entry = (userId: string, x = 100, y = 100) => ({
  userId,
  name: userId,
  avatar: DEFAULT_AVATAR,
  x,
  y,
});

async function fill(server: "lab-1" | "lab-2", prefix: string) {
  for (let i = 0; i < SERVER_CAPACITY; i++) await heartbeat(server, entry(`${prefix}${i}`));
}

beforeEach(() => {
  resetPresence();
  redisData.clear();
  roundTrips.count = 0;
  vi.stubEnv("REDIS_URL", "");
});

afterEach(() => vi.unstubAllEnvs());

describe("heartbeat", () => {
  it("shows players each other but not themselves", async () => {
    await heartbeat("lab-1", entry("a"));
    const res = await heartbeat("lab-1", entry("b"));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.server).toBe("lab-1");
      expect(res.players.map((p) => p.userId)).toEqual(["a"]);
      expect(res.counts["lab-1"]).toBe(2);
    }
  });

  it("keeps rooms isolated", async () => {
    await heartbeat("lab-1", entry("a"));
    const res = await heartbeat("lab-2", entry("b"));
    if (res.ok) expect(res.players).toEqual([]);
    expect(await presenceCounts()).toEqual({ "lab-1": 1, "lab-2": 1 });
  });

  it("moves a player who switches rooms", async () => {
    await heartbeat("lab-1", entry("a"));
    await heartbeat("lab-2", entry("a"));
    expect(await presenceCounts()).toEqual({ "lab-1": 0, "lab-2": 1 });
  });

  it("sends a newcomer to the next room when the requested one is full", async () => {
    await fill("lab-1", "u");
    const res = await heartbeat("lab-1", entry("late"));
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.server).toBe("lab-2");
    expect(await presenceCounts()).toEqual({ "lab-1": SERVER_CAPACITY, "lab-2": 1 });
  });

  it("keeps serving a player already in a full room", async () => {
    await fill("lab-1", "u");
    const res = await heartbeat("lab-1", entry("u0"));
    expect(res.ok && res.server).toBe("lab-1");
  });

  it("rejects a newcomer when every room is full", async () => {
    await fill("lab-1", "u");
    await fill("lab-2", "v");
    const res = await heartbeat("lab-1", entry("late"));
    expect(res.ok).toBe(false);
    expect(res.counts).toEqual({ "lab-1": SERVER_CAPACITY, "lab-2": SERVER_CAPACITY });
  });

  it("prunes players whose heartbeats stopped", async () => {
    const t0 = 1_000_000;
    await heartbeat("lab-1", entry("a"), t0);
    await heartbeat("lab-1", entry("b"), t0 + 9_000);
    expect((await presenceCounts(t0 + 15_000))["lab-1"]).toBe(1);
    expect((await presenceCounts(t0 + 30_000))["lab-1"]).toBe(0);
  });

  it("removes a player who leaves", async () => {
    await heartbeat("lab-1", entry("a"));
    await leave("a");
    expect((await presenceCounts())["lab-1"]).toBe(0);
  });
});

describe("with REDIS_URL", () => {
  beforeEach(() => vi.stubEnv("REDIS_URL", "redis://fake:6379"));

  it("stores presence in Redis rather than process memory", async () => {
    await heartbeat("lab-1", entry("a"));
    expect([...(redisData.get("alumni-lab:presence:lab-1")?.keys() ?? [])]).toEqual(["a"]);
    vi.stubEnv("REDIS_URL", "");
    expect((await presenceCounts())["lab-1"]).toBe(0);
  });

  it("sees players written by another machine", async () => {
    const now = Date.now();
    redisData.set(
      "alumni-lab:presence:lab-1",
      new Map([["remote", JSON.stringify({ ...entry("remote", 5, 6), ts: now })]]),
    );
    const res = await heartbeat("lab-1", entry("a"), now);
    expect(res.ok && res.players.map((p) => [p.userId, p.x, p.y])).toEqual([["remote", 5, 6]]);
  });

  it("counts every machine's players toward the cap", async () => {
    const now = Date.now();
    redisData.set(
      "alumni-lab:presence:lab-1",
      new Map(
        Array.from({ length: SERVER_CAPACITY }, (_, i) => [
          `r${i}`,
          JSON.stringify({ ...entry(`r${i}`), ts: now }),
        ]),
      ),
    );
    const res = await heartbeat("lab-1", entry("a"), now);
    expect(res.ok && res.server).toBe("lab-2");
  });

  it("deletes stale entries and the player who leaves, and skips unreadable ones", async () => {
    const t0 = 1_000_000;
    redisData.set(
      "alumni-lab:presence:lab-1",
      new Map([
        ["old", JSON.stringify({ ...entry("old"), ts: t0 })],
        ["junk", "{not json"],
      ]),
    );
    await heartbeat("lab-1", entry("a"), t0 + 20_000);
    expect([...redisData.get("alumni-lab:presence:lab-1")!.keys()]).toEqual(["junk", "a"]);
    await leave("a");
    expect(redisData.get("alumni-lab:presence:lab-1")!.has("a")).toBe(false);
  });
});

describe("Redis round trips", () => {
  beforeEach(() => vi.stubEnv("REDIS_URL", "redis://fake:6379"));

  it("reads and writes a heartbeat in two round trips, even when moving rooms past stale entries with a kick pending", async () => {
    const t0 = 1_000_000;
    redisData.set("alumni-lab:presence:lab-2", new Map([["old", JSON.stringify({ ...entry("old"), ts: t0 })]]));
    await heartbeat("lab-2", { ...entry("a"), pod: "pod-appa" }, t0 + 20_000);
    await kickFromPod("lab-2", "b", "pod-appa", t0 + 20_000);
    roundTrips.count = 0;
    const res = await heartbeat("lab-1", { ...entry("a"), pod: "pod-appa" }, t0 + 20_000);
    expect(roundTrips.count).toBe(2);
    expect(res.ok && res.server).toBe("lab-1");
    expect([...redisData.get("alumni-lab:presence:lab-2")!.keys()]).toEqual([]);
    expect(redisData.get("alumni-lab:kicks:lab-2")?.get("a")).toBe("pod-appa");
  });

  it("clears a pending kick in the same write", async () => {
    await heartbeat("lab-1", { ...entry("a"), pod: "pod-appa" });
    await kickFromPod("lab-1", "b", "pod-appa");
    roundTrips.count = 0;
    const res = await heartbeat("lab-1", { ...entry("a"), pod: "pod-appa" });
    expect(roundTrips.count).toBe(2);
    expect(res.ok && res.kickedFrom).toBe("pod-appa");
    expect(redisData.get("alumni-lab:kicks:lab-1")?.has("a")).toBe(false);
  });

  it("leaves in one round trip", async () => {
    await heartbeat("lab-1", entry("a"));
    roundTrips.count = 0;
    await leave("a");
    expect(roundTrips.count).toBe(1);
  });
});

describe("pods", () => {
  const inPod = (userId: string, pod: string) => ({ ...entry(userId), pod });

  it("shows others which pod a player is in", async () => {
    await heartbeat("lab-1", inPod("a", "pod-appa"));
    const res = await heartbeat("lab-1", entry("b"));
    expect(res.ok && res.players.map((p) => [p.userId, p.pod])).toEqual([["a", "pod-appa"]]);
  });

  it("frees the pod at once and tells the kicked player on their next heartbeat", async () => {
    await heartbeat("lab-1", inPod("a", "pod-appa"));
    expect(await kickFromPod("lab-1", "b", "pod-appa")).toEqual({ kicked: ["a"] });
    const seen = await heartbeat("lab-1", entry("b"));
    expect(seen.ok && seen.players.find((p) => p.userId === "a")?.pod).toBeUndefined();
    const kicked = await heartbeat("lab-1", inPod("a", "pod-appa"));
    expect(kicked.ok && kicked.kickedFrom).toBe("pod-appa");
    const after = await heartbeat("lab-1", entry("b"));
    expect(after.ok && after.players.find((p) => p.userId === "a")?.pod).toBeUndefined();
  });

  it("only tells them once", async () => {
    await heartbeat("lab-1", inPod("a", "pod-appa"));
    await kickFromPod("lab-1", "b", "pod-appa");
    await heartbeat("lab-1", inPod("a", "pod-appa"));
    const again = await heartbeat("lab-1", inPod("a", "pod-appa"));
    expect(again.ok && again.kickedFrom).toBeUndefined();
  });

  it("leaves players in other pods, other rooms and the kicker alone", async () => {
    await heartbeat("lab-1", inPod("a", "pod-momo"));
    await heartbeat("lab-2", inPod("c", "pod-appa"));
    await heartbeat("lab-1", inPod("b", "pod-appa"));
    expect(await kickFromPod("lab-1", "b", "pod-appa")).toEqual({ kicked: [] });
    const a = await heartbeat("lab-1", inPod("a", "pod-momo"));
    expect(a.ok && a.kickedFrom).toBeUndefined();
    const c = await heartbeat("lab-2", inPod("c", "pod-appa"));
    expect(c.ok && c.kickedFrom).toBeUndefined();
  });

  it("ignores a stale kick once the player has already left that pod", async () => {
    await heartbeat("lab-1", inPod("a", "pod-appa"));
    await kickFromPod("lab-1", "b", "pod-appa");
    const res = await heartbeat("lab-1", entry("a"));
    expect(res.ok && res.kickedFrom).toBeUndefined();
  });

  it("carries kicks across machines through Redis", async () => {
    vi.stubEnv("REDIS_URL", "redis://fake:6379");
    await heartbeat("lab-1", inPod("a", "pod-appa"));
    await kickFromPod("lab-1", "b", "pod-appa");
    expect(redisData.get("alumni-lab:kicks:lab-1")?.get("a")).toBe("pod-appa");
    const kicked = await heartbeat("lab-1", inPod("a", "pod-appa"));
    expect(kicked.ok && kicked.kickedFrom).toBe("pod-appa");
    expect(redisData.get("alumni-lab:kicks:lab-1")?.has("a")).toBe(false);
  });
});
