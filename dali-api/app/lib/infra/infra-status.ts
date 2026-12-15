import type { FlyApp, FlyMachine, NeonQuota } from "./types";

export const WATCH = {
  windowDays: 7,
  memoryShare: 0.9,
  errorRate: 0.01,
  minRequests: 100,
  quotaShare: 0.75,
} as const;

export type FlyAppState = "running" | "asleep" | "down";

export type FlyAppHealth = {
  state: FlyAppState;
  running: number;
  total: number;
  reason: "checks" | "no-machine" | null;
};

const checksFailing = (m: FlyMachine) => (m.checks ?? []).some((c) => c.status === "critical");

/** Snapshots swept before autostop was read have no flag, so they never read as down for it. */
const autostops = (m: FlyMachine) => m.autostop !== false;

export function flyAppHealth(app: Pick<FlyApp, "machines">): FlyAppHealth {
  const machines = app.machines;
  const started = machines.filter((m) => m.state === "started");
  const base = { running: started.length, total: machines.length };
  if (started.some(checksFailing)) return { ...base, state: "down", reason: "checks" };
  if (machines.length === 0) return { ...base, state: "asleep", reason: null };
  if (started.length === 0) {
    return machines.every(autostops)
      ? { ...base, state: "asleep", reason: null }
      : { ...base, state: "down", reason: "no-machine" };
  }
  return { ...base, state: "running", reason: null };
}

/** The most recent event on a machine that isn't running, for "Asleep since Nov 30". */
export function asleepSince(app: Pick<FlyApp, "machines">): string | null {
  const stamps = app.machines
    .filter((m) => m.state !== "started")
    .map((m) => m.lastEventAt)
    .filter((t): t is string => !!t)
    .sort();
  return stamps.length ? stamps[stamps.length - 1] : null;
}

export type FlyDay = {
  day: string;
  app: string;
  requests: number;
  errors_5xx: number;
  memory_peak_bytes: number | null;
  memory_total_bytes?: number | null;
};

const dayStart = (iso: string) => iso.slice(0, 10);

export function recentFlyDays<T extends { day: string }>(rows: T[], now: Date, days: number = WATCH.windowDays): T[] {
  const from = dayStart(new Date(now.getTime() - (days - 1) * 86_400_000).toISOString());
  return rows.filter((r) => r.day >= from);
}

export type MemoryPeak = { share: number; day: string };

/** The highest share of memory an app used on any recent day, with the day it happened. */
export function memoryPeak(rows: FlyDay[], app: string, now: Date): MemoryPeak | null {
  let best: MemoryPeak | null = null;
  for (const r of recentFlyDays(rows, now)) {
    if (r.app !== app || !r.memory_peak_bytes || !r.memory_total_bytes) continue;
    const share = r.memory_peak_bytes / r.memory_total_bytes;
    if (!best || share > best.share) best = { share, day: r.day };
  }
  return best;
}

export type ErrorShare = { requests: number; errors: number; rate: number };

export function errorShare(rows: FlyDay[], app: string | null, now: Date, days = WATCH.windowDays): ErrorShare | null {
  const mine = recentFlyDays(rows, now, days).filter((r) => app === null || r.app === app);
  const requests = mine.reduce((a, r) => a + r.requests, 0);
  if (requests === 0) return null;
  const errors = mine.reduce((a, r) => a + r.errors_5xx, 0);
  return { requests, errors, rate: errors / requests };
}

export type WatchItem =
  | { kind: "memory"; app: string; share: number; day: string }
  | { kind: "errors"; app: string; rate: number }
  | { kind: "quota"; project: string; share: number };

export function flyWatchItems(rows: FlyDay[], apps: string[], now: Date): WatchItem[] {
  const out: WatchItem[] = [];
  for (const app of apps) {
    const mem = memoryPeak(rows, app, now);
    if (mem && mem.share > WATCH.memoryShare) out.push({ kind: "memory", app, share: mem.share, day: mem.day });
    const err = errorShare(rows, app, now);
    if (err && err.requests >= WATCH.minRequests && err.rate > WATCH.errorRate) {
      out.push({ kind: "errors", app, rate: err.rate });
    }
  }
  return out;
}

export type QuotaUse = { computeSeconds: number; transferBytes: number };

/** Largest share used of the limits that suspend a database; null when none is set. */
export function quotaShare(quota: NeonQuota, use: QuotaUse | undefined): number | null {
  const shares: number[] = [];
  if (quota.computeTimeSeconds) shares.push((use?.computeSeconds ?? 0) / quota.computeTimeSeconds);
  if (quota.dataTransferBytes) shares.push((use?.transferBytes ?? 0) / quota.dataTransferBytes);
  return shares.length ? Math.max(...shares) : null;
}

export type QuotaState = "ok" | "watch" | "stopped";

export function quotaState(share: number | null): QuotaState {
  if (share == null) return "ok";
  if (share >= 1) return "stopped";
  return share > WATCH.quotaShare ? "watch" : "ok";
}

/** First day of next month, when a monthly limit starts over. */
export function quotaRestart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

export type InfraLevel = "ok" | "watch" | "down" | "stopped";

export function overallLevel(parts: { down: number; stopped: number; watch: number }): InfraLevel {
  if (parts.stopped > 0) return "stopped";
  if (parts.down > 0) return "down";
  return parts.watch > 0 ? "watch" : "ok";
}
