// Fly's published Machines rates (docs.fly.io/about/pricing, read 2026-12-04,
// Ashburn and Secaucus). Estimates only: Fly has no billing API, so credits,
// other regions, stopped-machine storage, volumes and IPs never reach this.
// shared-cpu-4x and 8x aren't listed on that page and extend the 1x and 2x rate.

import type { FlyMachine } from "./types";

export const FLY_PRICING = {
  readOn: "2026-12-04",
  sharedCpuMonth: 2.19,
  sharedIncludedMb: 256,
  performanceCpuMonth: 33,
  performanceIncludedMb: 2048,
  extraRamGbMonth: 6,
  monthHours: 720,
} as const;

type Size = Pick<FlyMachine, "cpuKind" | "cpus" | "memoryMb">;

export function machineMonthlyUsd(m: Size): number | null {
  const cpus = Math.max(1, m.cpus || 1);
  const performance = m.cpuKind === "performance";
  if (!performance && m.cpuKind !== "shared") return null;
  const base = (performance ? FLY_PRICING.performanceCpuMonth : FLY_PRICING.sharedCpuMonth) * cpus;
  const included = (performance ? FLY_PRICING.performanceIncludedMb : FLY_PRICING.sharedIncludedMb) * cpus;
  const extraGb = Math.max(0, (m.memoryMb || included) - included) / 1024;
  return base + extraGb * FLY_PRICING.extraRamGbMonth;
}

/** Dollars an hour for one of the app's machines, averaged over those that run. */
export function appHourlyUsd(machines: FlyMachine[]): number | null {
  const started = machines.filter((m) => m.state === "started");
  const prices = (started.length > 0 ? started : machines)
    .map(machineMonthlyUsd)
    .filter((p): p is number => p != null);
  if (prices.length === 0) return null;
  return prices.reduce((a, b) => a + b, 0) / prices.length / FLY_PRICING.monthHours;
}

export type FlyCostSummary = { thisMonth: number; lastMonth: number | null };

export type MachineHourRow = { day: string; app: string; machine_hours?: number | null };

const monthKey = (d: Date, offset = 0) => {
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1));
  return m.toISOString().slice(0, 7);
};

/** Estimated dollars from machine hours, or null when no app has a known size. */
export function flyCostSummary(
  rows: MachineHourRow[],
  apps: { name: string; machines: FlyMachine[] }[],
  now: Date,
): FlyCostSummary | null {
  const rate = new Map(apps.map((a) => [a.name, appHourlyUsd(a.machines)] as const));
  if (![...rate.values()].some((r) => r != null)) return null;
  const current = monthKey(now);
  const previous = monthKey(now, -1);
  let thisMonth = 0;
  let lastMonth: number | null = null;
  for (const r of rows) {
    const perHour = rate.get(r.app);
    if (perHour == null || r.machine_hours == null) continue;
    const cost = r.machine_hours * perHour;
    const month = r.day.slice(0, 7);
    if (month === current) thisMonth += cost;
    else if (month === previous) lastMonth = (lastMonth ?? 0) + cost;
  }
  return { thisMonth, lastMonth };
}
