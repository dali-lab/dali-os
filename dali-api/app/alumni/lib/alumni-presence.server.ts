import IORedis from "ioredis";
import {
  LAB_SERVERS,
  SERVER_CAPACITY,
  type LabServerId,
} from "~/components/alumni-game/servers";
import type { AvatarConfig, Heading } from "~/components/alumni-game/pixel-avatar";
import type { Emote } from "~/components/alumni-game/social";
import { getEnv } from "~/lib/env.server";

export type PresenceEntry = {
  userId: string;
  name: string;
  avatar: AvatarConfig;
  x: number;
  y: number;
  // The way the player is facing while sitting; absent when on their feet.
  sitting?: Heading;
  // The pod the player is inside, if any.
  pod?: string;
  // A gesture the player just made, sent for a few seconds so everyone sees it.
  emote?: Emote;
  ts: number;
};

type Rooms = Record<LabServerId, PresenceEntry[]>;

const TTL_MS = 10_000;
const KEY_PREFIX = "alumni-lab:presence:";
const KICK_PREFIX = "alumni-lab:kicks:";

type Store = {
  load(): Promise<Rooms>;
  put(server: LabServerId, entry: PresenceEntry): Promise<void>;
  remove(server: LabServerId, userIds: string[]): Promise<void>;
  kick(server: LabServerId, userId: string, pod: string): Promise<void>;
  // Reads and clears a pending kick for this player.
  takeKick(server: LabServerId, userId: string): Promise<string | null>;
};

const memoryRooms = new Map<LabServerId, Map<string, PresenceEntry>>();
const memoryKicks = new Map<string, string>();

const memoryStore: Store = {
  async load() {
    return Object.fromEntries(
      LAB_SERVERS.map((s) => [s.id, [...(memoryRooms.get(s.id)?.values() ?? [])]]),
    ) as Rooms;
  },
  async put(server, entry) {
    let room = memoryRooms.get(server);
    if (!room) {
      room = new Map();
      memoryRooms.set(server, room);
    }
    room.set(entry.userId, entry);
  },
  async remove(server, userIds) {
    const room = memoryRooms.get(server);
    for (const id of userIds) room?.delete(id);
  },
  async kick(server, userId, pod) {
    memoryKicks.set(`${server}:${userId}`, pod);
  },
  async takeKick(server, userId) {
    const key = `${server}:${userId}`;
    const pod = memoryKicks.get(key) ?? null;
    memoryKicks.delete(key);
    return pod;
  },
};

// Prod runs several machines, so presence must live in Redis for players on
// different machines to see each other.
const g = globalThis as unknown as { __alumniPresenceRedis?: { url: string; client: IORedis } };

function redisStore(url: string): Store {
  if (g.__alumniPresenceRedis?.url !== url) {
    g.__alumniPresenceRedis?.client.disconnect();
    const client = new IORedis(url, { maxRetriesPerRequest: 1 });
    client.on("error", (err: Error) => console.error("[alumni-presence] redis error", err.message));
    g.__alumniPresenceRedis = { url, client };
  }
  const redis = g.__alumniPresenceRedis.client;
  return {
    async load() {
      const hashes = await Promise.all(LAB_SERVERS.map((s) => redis.hgetall(KEY_PREFIX + s.id)));
      return Object.fromEntries(
        LAB_SERVERS.map((s, i) => [s.id, Object.values(hashes[i]).flatMap(parseEntry)]),
      ) as Rooms;
    },
    async put(server, entry) {
      const key = KEY_PREFIX + server;
      await redis.hset(key, entry.userId, JSON.stringify(entry));
      await redis.pexpire(key, TTL_MS * 6);
    },
    async remove(server, userIds) {
      if (userIds.length > 0) await redis.hdel(KEY_PREFIX + server, ...userIds);
    },
    async kick(server, userId, pod) {
      const key = KICK_PREFIX + server;
      await redis.hset(key, userId, pod);
      await redis.pexpire(key, TTL_MS * 6);
    },
    async takeKick(server, userId) {
      const key = KICK_PREFIX + server;
      const pod = await redis.hget(key, userId);
      if (pod) await redis.hdel(key, userId);
      return pod ?? null;
    },
  };
}

function parseEntry(raw: string): PresenceEntry[] {
  try {
    const e = JSON.parse(raw) as PresenceEntry;
    return typeof e?.userId === "string" && typeof e.ts === "number" ? [e] : [];
  } catch {
    return [];
  }
}

function store(): Store {
  const url = getEnv().REDIS_URL;
  return url ? redisStore(url) : memoryStore;
}

async function loadLive(s: Store, now: number): Promise<Rooms> {
  const rooms = await s.load();
  await Promise.all(
    LAB_SERVERS.map(async ({ id }) => {
      const stale = rooms[id].filter((e) => now - e.ts > TTL_MS).map((e) => e.userId);
      if (stale.length > 0) {
        await s.remove(id, stale);
        rooms[id] = rooms[id].filter((e) => !stale.includes(e.userId));
      }
    }),
  );
  return rooms;
}

function countsOf(rooms: Rooms): Record<string, number> {
  return Object.fromEntries(LAB_SERVERS.map((s) => [s.id, rooms[s.id].length]));
}

export async function presenceCounts(now = Date.now()): Promise<Record<string, number>> {
  return countsOf(await loadLive(store(), now));
}

export type HeartbeatResult =
  | {
      ok: true;
      server: LabServerId;
      players: PresenceEntry[];
      counts: Record<string, number>;
      // Set when someone else asked this player to leave the pod they're in.
      kickedFrom?: string;
    }
  | { ok: false; error: "full"; counts: Record<string, number> };

export async function heartbeat(
  requested: LabServerId,
  entry: Omit<PresenceEntry, "ts">,
  now = Date.now(),
): Promise<HeartbeatResult> {
  const s = store();
  const rooms = await loadLive(s, now);
  const hasRoom = (id: LabServerId) =>
    rooms[id].some((e) => e.userId === entry.userId) || rooms[id].length < SERVER_CAPACITY;
  const server = hasRoom(requested)
    ? requested
    : LAB_SERVERS.map((r) => r.id).find(hasRoom);
  if (!server) return { ok: false, error: "full", counts: countsOf(rooms) };

  await Promise.all(
    LAB_SERVERS.filter((r) => r.id !== server).map(async ({ id }) => {
      if (!rooms[id].some((e) => e.userId === entry.userId)) return;
      await s.remove(id, [entry.userId]);
      rooms[id] = rooms[id].filter((e) => e.userId !== entry.userId);
    }),
  );
  const kick = await s.takeKick(server, entry.userId);
  const kickedFrom = kick !== null && kick === entry.pod ? kick : undefined;
  const { pod: _pod, ...rest } = entry;
  const saved: PresenceEntry = { ...(kickedFrom ? rest : entry), ts: now };
  await s.put(server, saved);
  rooms[server] = [...rooms[server].filter((e) => e.userId !== entry.userId), saved];

  return {
    ok: true,
    server,
    players: rooms[server].filter((p) => p.userId !== entry.userId),
    counts: countsOf(rooms),
    ...(kickedFrom ? { kickedFrom } : {}),
  };
}

// Asks whoever is in a pod to step out, and marks the pod free right away.
export async function kickFromPod(
  server: LabServerId,
  kickerId: string,
  pod: string,
  now = Date.now(),
): Promise<{ kicked: string[] }> {
  const s = store();
  const rooms = await loadLive(s, now);
  const inside = rooms[server].filter((e) => e.pod === pod && e.userId !== kickerId);
  await Promise.all(
    inside.map(async (e) => {
      await s.kick(server, e.userId, pod);
      const { pod: _pod, ...rest } = e;
      await s.put(server, rest);
    }),
  );
  return { kicked: inside.map((e) => e.userId) };
}

export async function leave(userId: string): Promise<void> {
  const s = store();
  await Promise.all(LAB_SERVERS.map((r) => s.remove(r.id, [userId])));
}

export function resetPresence() {
  memoryRooms.clear();
  memoryKicks.clear();
  g.__alumniPresenceRedis?.client.disconnect();
  g.__alumniPresenceRedis = undefined;
}
