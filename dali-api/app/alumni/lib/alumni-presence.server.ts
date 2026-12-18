import IORedis from "ioredis";
import {
  LAB_SERVERS,
  SERVER_CAPACITY,
  type LabServerId,
} from "~/components/alumni-game/servers";
import type { AvatarConfig, Heading } from "~/components/alumni-game/pixel-avatar";
import { getEnv } from "~/lib/env.server";

export type PresenceEntry = {
  userId: string;
  name: string;
  avatar: AvatarConfig;
  x: number;
  y: number;
  // The way the player is facing while sitting; absent when on their feet.
  sitting?: Heading;
  ts: number;
};

type Rooms = Record<LabServerId, PresenceEntry[]>;

const TTL_MS = 10_000;
const KEY_PREFIX = "alumni-lab:presence:";

type Store = {
  load(): Promise<Rooms>;
  put(server: LabServerId, entry: PresenceEntry): Promise<void>;
  remove(server: LabServerId, userIds: string[]): Promise<void>;
};

const memoryRooms = new Map<LabServerId, Map<string, PresenceEntry>>();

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
  | { ok: true; server: LabServerId; players: PresenceEntry[]; counts: Record<string, number> }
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
  const saved = { ...entry, ts: now };
  await s.put(server, saved);
  rooms[server] = [...rooms[server].filter((e) => e.userId !== entry.userId), saved];

  return {
    ok: true,
    server,
    players: rooms[server].filter((p) => p.userId !== entry.userId),
    counts: countsOf(rooms),
  };
}

export async function leave(userId: string): Promise<void> {
  const s = store();
  await Promise.all(LAB_SERVERS.map((r) => s.remove(r.id, [userId])));
}

export function resetPresence() {
  memoryRooms.clear();
  g.__alumniPresenceRedis?.client.disconnect();
  g.__alumniPresenceRedis = undefined;
}
