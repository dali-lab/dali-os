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

type Kicks = Record<LabServerId, string | null>;

type Writes = {
  remove?: [LabServerId, string[]][];
  put?: [LabServerId, PresenceEntry][];
  kick?: [LabServerId, string, string][];
  clearKick?: [LabServerId, string][];
};

type Store = {
  // Both rooms, plus any pending kick for userId in each room, in one round trip.
  read(userId?: string): Promise<{ rooms: Rooms; kicks: Kicks }>;
  // Every change from one call, sent together.
  write(w: Writes): Promise<void>;
};

const memoryRooms = new Map<LabServerId, Map<string, PresenceEntry>>();
const memoryKicks = new Map<string, string>();

const noKicks = (): Kicks => Object.fromEntries(LAB_SERVERS.map((s) => [s.id, null])) as Kicks;

const memoryStore: Store = {
  async read(userId) {
    const rooms = Object.fromEntries(
      LAB_SERVERS.map((s) => [s.id, [...(memoryRooms.get(s.id)?.values() ?? [])]]),
    ) as Rooms;
    const kicks = noKicks();
    if (userId) for (const { id } of LAB_SERVERS) kicks[id] = memoryKicks.get(`${id}:${userId}`) ?? null;
    return { rooms, kicks };
  },
  async write(w) {
    for (const [server, ids] of w.remove ?? []) for (const id of ids) memoryRooms.get(server)?.delete(id);
    for (const [server, userId] of w.clearKick ?? []) memoryKicks.delete(`${server}:${userId}`);
    for (const [server, userId, pod] of w.kick ?? []) memoryKicks.set(`${server}:${userId}`, pod);
    for (const [server, entry] of w.put ?? []) {
      let room = memoryRooms.get(server);
      if (!room) {
        room = new Map();
        memoryRooms.set(server, room);
      }
      room.set(entry.userId, entry);
    }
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
    async read(userId) {
      const pipe = redis.pipeline();
      for (const { id } of LAB_SERVERS) pipe.hgetall(KEY_PREFIX + id);
      if (userId) for (const { id } of LAB_SERVERS) pipe.hget(KICK_PREFIX + id, userId);
      const results = (await pipe.exec()) ?? [];
      const value = (i: number) => {
        const [err, v] = results[i] ?? [null, null];
        if (err) throw err;
        return v;
      };
      const rooms = Object.fromEntries(
        LAB_SERVERS.map((s, i) => [s.id, Object.values((value(i) ?? {}) as Record<string, string>).flatMap(parseEntry)]),
      ) as Rooms;
      const kicks = noKicks();
      if (userId) LAB_SERVERS.forEach((s, i) => (kicks[s.id] = (value(LAB_SERVERS.length + i) as string | null) ?? null));
      return { rooms, kicks };
    },
    async write(w) {
      const pipe = redis.pipeline();
      let ops = 0;
      for (const [server, ids] of w.remove ?? []) {
        if (ids.length === 0) continue;
        pipe.hdel(KEY_PREFIX + server, ...ids);
        ops++;
      }
      for (const [server, userId] of w.clearKick ?? []) {
        pipe.hdel(KICK_PREFIX + server, userId);
        ops++;
      }
      for (const [server, userId, pod] of w.kick ?? []) {
        pipe.hset(KICK_PREFIX + server, userId, pod);
        pipe.pexpire(KICK_PREFIX + server, TTL_MS * 6);
        ops++;
      }
      for (const [server, entry] of w.put ?? []) {
        pipe.hset(KEY_PREFIX + server, entry.userId, JSON.stringify(entry));
        pipe.pexpire(KEY_PREFIX + server, TTL_MS * 6);
        ops++;
      }
      if (ops === 0) return;
      for (const [err] of (await pipe.exec()) ?? []) if (err) throw err;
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

// Drops stale entries from rooms in place and returns the removals to write.
function pruneStale(rooms: Rooms, now: number): [LabServerId, string[]][] {
  return LAB_SERVERS.map(({ id }) => {
    const stale = rooms[id].filter((e) => now - e.ts > TTL_MS).map((e) => e.userId);
    if (stale.length > 0) rooms[id] = rooms[id].filter((e) => !stale.includes(e.userId));
    return [id, stale] as [LabServerId, string[]];
  });
}

async function loadLive(s: Store, now: number, userId?: string): Promise<{ rooms: Rooms; kicks: Kicks; stale: [LabServerId, string[]][] }> {
  const { rooms, kicks } = await s.read(userId);
  return { rooms, kicks, stale: pruneStale(rooms, now) };
}

function countsOf(rooms: Rooms): Record<string, number> {
  return Object.fromEntries(LAB_SERVERS.map((s) => [s.id, rooms[s.id].length]));
}

export async function presenceCounts(now = Date.now()): Promise<Record<string, number>> {
  const s = store();
  const { rooms, stale } = await loadLive(s, now);
  await s.write({ remove: stale });
  return countsOf(rooms);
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
  const { rooms, kicks, stale } = await loadLive(s, now, entry.userId);
  const hasRoom = (id: LabServerId) =>
    rooms[id].some((e) => e.userId === entry.userId) || rooms[id].length < SERVER_CAPACITY;
  const server = hasRoom(requested)
    ? requested
    : LAB_SERVERS.map((r) => r.id).find(hasRoom);
  if (!server) {
    await s.write({ remove: stale });
    return { ok: false, error: "full", counts: countsOf(rooms) };
  }

  const remove = stale.map(([id, ids]): [LabServerId, string[]] => {
    if (id === server || !rooms[id].some((e) => e.userId === entry.userId)) return [id, ids];
    rooms[id] = rooms[id].filter((e) => e.userId !== entry.userId);
    return [id, [...ids, entry.userId]];
  });
  const kick = kicks[server];
  const kickedFrom = kick !== null && kick === entry.pod ? kick : undefined;
  const { pod: _pod, ...rest } = entry;
  const saved: PresenceEntry = { ...(kickedFrom ? rest : entry), ts: now };
  await s.write({
    remove,
    ...(kick !== null ? { clearKick: [[server, entry.userId]] } : {}),
    put: [[server, saved]],
  });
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
  const { rooms, stale } = await loadLive(s, now);
  const inside = rooms[server].filter((e) => e.pod === pod && e.userId !== kickerId);
  await s.write({
    remove: stale,
    kick: inside.map((e): [LabServerId, string, string] => [server, e.userId, pod]),
    put: inside.map((e): [LabServerId, PresenceEntry] => {
      const { pod: _pod, ...rest } = e;
      return [server, rest];
    }),
  });
  return { kicked: inside.map((e) => e.userId) };
}

export async function leave(userId: string): Promise<void> {
  await store().write({ remove: LAB_SERVERS.map((r) => [r.id, [userId]]) });
}

export function resetPresence() {
  memoryRooms.clear();
  memoryKicks.clear();
  g.__alumniPresenceRedis?.client.disconnect();
  g.__alumniPresenceRedis = undefined;
}
