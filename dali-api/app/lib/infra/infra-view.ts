// The infrastructure page's read model: environment groups, status and usage,
// built from one project's cached fleet. Client-safe and pure, so the page, the
// project card and the MCP tool all read the same answers.

import { fmtBytes } from "~/components/infra/format";
import type { ProjectFleet } from "./dashboard.server";
import {
  asleepSince,
  errorShare,
  flyAppHealth,
  flyWatchItems,
  overallLevel,
  quotaRestart,
  quotaShare,
  quotaState,
  recentFlyDays,
  memoryPeak,
  WATCH,
  type InfraLevel,
  type WatchItem,
} from "./infra-status";
import type { FlyApp, NeonBranch, NeonEndpoint, NeonProject } from "./types";

export type Env = "production" | "staging" | "dev";
export type RowState = "running" | "asleep" | "down" | "watch" | "stopped";

const PREVIEW = /(^|-)pr-?\d+$/i;
const PREVIEW_BRANCH = /^preview/i;

export function flyAppEnv(name: string): Env | "preview" {
  if (PREVIEW.test(name)) return "preview";
  if (/(^|-)(staging|stage)(-|$)/.test(name)) return "staging";
  if (/(^|-)(dev|development)(-|$)/.test(name)) return "dev";
  return "production";
}

export function neonBranchEnv(b: Pick<NeonBranch, "name" | "default">): Env | "preview" {
  if (b.default) return "production";
  if (PREVIEW_BRANCH.test(b.name) || PREVIEW.test(b.name)) return "preview";
  if (/^(staging|stage)$/i.test(b.name)) return "staging";
  if (/^(production|prod|main|master)$/i.test(b.name)) return "production";
  return "dev";
}

export type InfraRow = {
  key: string;
  kind: "fly" | "neon";
  name: string;
  sub: string;
  state: RowState;
  summary: string;
  size: string;
  href: string;
  /** Set on collapsed rows (previews, idle branches): what the row stands for. */
  members?: string[];
};

export type InfraGroup = { env: Env; label: string; rows: InfraRow[] };

const ENV_LABEL: Record<Env, string> = { production: "Production", staging: "Staging", dev: "Dev and previews" };

export function compactCount(n: number): string {
  if (n >= 1_000_000) return `${trim(n / 1_000_000)}M`;
  if (n >= 1_000) return `${trim(n / 1_000)}k`;
  return String(Math.round(n));
}

const trim = (n: number) => (n >= 10 ? Math.round(n).toString() : (Math.round(n * 10) / 10).toString());

export function fmtShare(rate: number): string {
  if (rate === 0) return "0%";
  if (rate < 0.0001) return "Under 0.01%";
  return `${(rate * 100).toFixed(rate < 0.1 ? 2 : 1).replace(/\.?0+$/, "")}%`;
}

export function shortDate(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function memoryLabel(mb: number): string {
  return mb >= 1024 ? `${Math.round((mb / 1024) * 10) / 10} GB` : `${mb} MB`;
}

function flySize(app: FlyApp): string {
  const m = [...app.machines].sort((a, b) => b.memoryMb - a.memoryMb)[0];
  if (!m) return "";
  return `${m.cpuKind} ${m.cpus}x · ${memoryLabel(m.memoryMb)}`;
}

function flyRow(p: ProjectFleet, app: FlyApp, now: Date): InfraRow {
  const health = flyAppHealth(app);
  const days = recentFlyDays(p.flyDaily.filter((d) => d.app === app.name), now);
  const watch = flyWatchItems(p.flyDaily, [app.name], now);
  const err = errorShare(p.flyDaily, app.name, now);
  let state: RowState = health.state === "down" ? "down" : health.state === "asleep" ? "asleep" : "running";
  let summary: string;
  if (health.state === "down") {
    summary = health.reason === "checks" ? "Health checks are failing" : "No machine is running";
  } else if (watch.length > 0 && state === "running") {
    state = "watch";
    summary = watchMessage(watch[0]);
  } else if (health.state === "asleep") {
    const since = asleepSince(app);
    summary = since ? `Asleep since ${shortDate(since)}` : "Asleep";
  } else if (err && days.length > 0) {
    const perDay = err.requests / days.length;
    summary = `${compactCount(perDay)} requests a day · ${fmtShare(err.rate)} errors`;
  } else {
    summary = "Running";
  }
  return {
    key: `fly:${app.name}`,
    kind: "fly",
    name: app.name,
    sub: `Fly app · ${health.running} of ${health.total} machines running`,
    state,
    summary,
    size: flySize(app),
    href: `https://fly.io/apps/${encodeURIComponent(app.name)}`,
  };
}

export function watchMessage(w: WatchItem): string {
  if (w.kind === "memory") return `Memory peaked at ${Math.round(w.share * 100)}% on ${shortDate(w.day)}`;
  if (w.kind === "errors") return `Server errors at ${fmtShare(w.rate)} of requests`;
  return `Used ${Math.round(w.share * 100)}% of its compute limit`;
}

function branchEndpoint(np: NeonProject, b: NeonBranch): NeonEndpoint | undefined {
  return np.endpoints.find((e) => e.branchId === b.id && e.type === "read_write") ?? np.endpoints.find((e) => e.branchId === b.id);
}

function neonRow(np: NeonProject, b: NeonBranch, stopped: boolean): InfraRow {
  const ep = branchEndpoint(np, b);
  const awake = ep?.currentState === "active" || ep?.currentState === "init";
  const state: RowState = stopped ? "stopped" : awake ? "running" : "asleep";
  const cu = ep && ep.autoscalingMinCu != null && ep.autoscalingMaxCu != null ? `${ep.autoscalingMinCu} to ${ep.autoscalingMaxCu} CU` : "";
  const bytes = b.logicalSizeBytes ? fmtBytes(b.logicalSizeBytes) : "";
  return {
    key: `neon:${np.id}:${b.id}`,
    kind: "neon",
    name: b.name,
    sub: `Neon branch · ${np.name}`,
    state,
    summary: stopped ? "Stopped · compute limit reached" : awake ? "Running" : "Asleep",
    size: [cu, bytes].filter(Boolean).join(" · "),
    href: `https://console.neon.tech/app/projects/${encodeURIComponent(np.id)}/branches/${encodeURIComponent(b.id)}`,
  };
}

function collapsed(key: string, kind: "fly" | "neon", noun: [string, string], rows: InfraRow[], state: RowState): InfraRow {
  const names = rows.map((r) => r.name);
  return {
    key,
    kind,
    name: `${rows.length} ${noun[rows.length === 1 ? 0 : 1]}`,
    sub: names.join(", "),
    state,
    summary: rows.every((r) => r.state === "asleep") ? "All asleep" : `${rows.filter((r) => r.state !== "asleep").length} running`,
    size: "",
    href: "",
    members: names,
  };
}

export type StatusLine = { level: InfraLevel; headline: string; detail: string };

export type InfraStatusView = {
  level: InfraLevel;
  watch: WatchItem[];
  down: string[];
  stopped: { project: string; name: string; used: number; limit: number; restarts: string }[];
  line: StatusLine;
};

/** "The Trails database" for a database named Trails or Trails database. */
export const databaseLabel = (name: string) => (/database$/i.test(name.trim()) ? `The ${name.trim()}` : `The ${name.trim()} database`);

const unit = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export type InfraUsageView = {
  neon: { thisMonth: number; lastMonth: number | null } | null;
  fly: { thisMonth: number; lastMonth: number | null } | null;
  requests30: number | null;
  errorShare30: number | null;
};

export type InfraView = {
  groups: InfraGroup[];
  status: InfraStatusView;
  usage: InfraUsageView;
  hasFly: boolean;
  hasNeon: boolean;
  /** Fly shows as of this date when its org token stopped working. */
  flyStaleSince: string | null;
  flyFetchedAt: string | null;
  neonFetchedAt: string | null;
  checkedAt: string | null;
  counts: { databases: number; branches: number; apps: number };
};

export function buildInfraView(p: ProjectFleet, now: Date): InfraView {
  const flyStale = p.flyError !== null;
  const apps = p.fly?.apps ?? [];
  const neonProjects = p.neon?.projects ?? [];

  const flyRows = new Map<Env | "preview", InfraRow[]>();
  const neonRows = new Map<Env | "preview", InfraRow[]>();
  const push = (m: Map<Env | "preview", InfraRow[]>, env: Env | "preview", r: InfraRow) =>
    m.set(env, [...(m.get(env) ?? []), r]);

  const down: string[] = [];
  for (const app of apps) {
    const row = flyRow(p, app, now);
    if (row.state === "down" && !flyStale) down.push(app.name);
    push(flyRows, flyAppEnv(app.name), row);
  }

  const stopped: InfraStatusView["stopped"] = [];
  const quotaWatch: WatchItem[] = [];
  for (const np of neonProjects) {
    const share = quotaShare(np.quota, p.neonMonthUsage[np.id]);
    const qs = quotaState(share);
    const limit = np.quota.computeTimeSeconds ?? 0;
    if (qs === "stopped") {
      stopped.push({
        project: np.id,
        name: np.name,
        used: Math.round((p.neonMonthUsage[np.id]?.computeSeconds ?? 0) / 3600),
        limit: Math.round(limit / 3600),
        restarts: quotaRestart(now).toISOString().slice(0, 10),
      });
    } else if (qs === "watch" && share != null) {
      quotaWatch.push({ kind: "quota", project: np.name, share });
    }
    for (const b of np.branches) push(neonRows, neonBranchEnv(b), neonRow(np, b, qs === "stopped"));
  }

  const groups: InfraGroup[] = [];
  for (const env of ["production", "staging", "dev"] as Env[]) {
    const rows: InfraRow[] = [...(flyRows.get(env) ?? []), ...(neonRows.get(env) ?? [])];
    if (env === "dev") {
      const idle = rows.filter((r) => r.kind === "neon" && r.state === "asleep");
      const rest = rows.filter((r) => !idle.includes(r));
      rows.length = 0;
      rows.push(...rest);
      if (idle.length > 1) rows.push(collapsed("neon:idle", "neon", ["idle branch", "idle branches"], idle, "asleep"));
      else rows.push(...idle);
      const flyPreviews = flyRows.get("preview") ?? [];
      const neonPreviews = neonRows.get("preview") ?? [];
      if (flyPreviews.length > 0) rows.push(collapsed("fly:previews", "fly", ["preview app", "preview apps"], flyPreviews, "asleep"));
      if (neonPreviews.length > 0) rows.push(collapsed("neon:previews", "neon", ["preview branch", "preview branches"], neonPreviews, "asleep"));
    }
    if (rows.length > 0) groups.push({ env, label: ENV_LABEL[env], rows });
  }

  const watch = [...(flyStale ? [] : flyWatchItems(p.flyDaily, apps.map((a) => a.name), now)), ...quotaWatch];
  const level = overallLevel({ down: down.length, stopped: stopped.length, watch: watch.length });
  const status: InfraStatusView = {
    level,
    watch,
    down,
    stopped,
    line: statusLine(level, watch.length, down, stopped),
  };

  const last30 = recentFlyDays(p.flyDaily, now, 30);
  const requests30 = last30.reduce((a, r) => a + r.requests, 0);
  const errors30 = last30.reduce((a, r) => a + r.errors_5xx, 0);
  const checkedAt = [p.flyFetchedAt, p.neonFetchedAt].filter((t): t is string => !!t).sort().pop() ?? null;

  return {
    groups,
    status,
    usage: {
      neon: p.neonCost ? { thisMonth: p.neonCost.thisMonth, lastMonth: p.neonCost.lastMonth } : null,
      fly: p.flyCost,
      requests30: last30.length > 0 ? requests30 : null,
      errorShare30: requests30 > 0 ? errors30 / requests30 : null,
    },
    hasFly: Boolean(p.flyOrgSlug),
    hasNeon: Boolean(p.neonOrgId),
    flyStaleSince: flyStale ? (p.flyFetchedAt ?? p.flyError!.at) : null,
    flyFetchedAt: p.flyFetchedAt,
    neonFetchedAt: p.neonFetchedAt,
    checkedAt,
    counts: {
      databases: neonProjects.length,
      branches: neonProjects.reduce((a, n) => a + n.branches.length, 0),
      apps: apps.length,
    },
  };
}

function statusLine(level: InfraLevel, watch: number, down: string[], stopped: InfraStatusView["stopped"]): StatusLine {
  if (level === "stopped") {
    const first = stopped[0];
    return {
      level,
      headline: stopped.length === 1 ? `${databaseLabel(first.name)} is stopped` : `${stopped.length} databases are stopped`,
      detail: `${first.used.toLocaleString()} of ${first.limit.toLocaleString()} CU-hours used · restarts ${shortDate(first.restarts)} or when the limit is raised`,
    };
  }
  if (level === "down") {
    return {
      level,
      headline: down.length === 1 ? `${down[0]} is down` : `${down.length} apps are down`,
      detail: down.length === 1 ? "" : down.join(", "),
    };
  }
  return {
    level,
    headline: "Everything is running",
    detail: watch > 0 ? `${watch} to watch` : "",
  };
}

export function memoryShareSeries(p: ProjectFleet): { day: string; value: number | null }[] {
  const byDay = new Map<string, number>();
  for (const r of p.flyDaily) {
    if (!r.memory_peak_bytes || !r.memory_total_bytes) continue;
    byDay.set(r.day, Math.max(byDay.get(r.day) ?? 0, r.memory_peak_bytes / r.memory_total_bytes));
  }
  return [...byDay.entries()].map(([day, value]) => ({ day, value }));
}

export { WATCH, memoryPeak };

export type ChartMetric = "requests" | "errors" | "memory" | "compute" | "transfer";
export type ChartRow = { day: string; value: number | null };

/** Daily series for the one usage chart; Fly tabs only exist when the project has Fly apps. */
export function chartSeries(p: ProjectFleet): Partial<Record<ChartMetric, ChartRow[]>> {
  const out: Partial<Record<ChartMetric, ChartRow[]>> = {};
  if (p.flyOrgSlug && p.flyDaily.length > 0) {
    const sum = (field: "requests" | "errors_5xx") => {
      const byDay = new Map<string, number>();
      for (const r of p.flyDaily) byDay.set(r.day, (byDay.get(r.day) ?? 0) + r[field]);
      return [...byDay.entries()].map(([day, value]) => ({ day, value }));
    };
    out.requests = sum("requests");
    out.errors = sum("errors_5xx");
    const memory = memoryShareSeries(p);
    if (memory.length > 0) out.memory = memory;
  }
  if (p.neonOrgId && p.neonDaily.length > 0) {
    out.compute = p.neonDaily.map((r) => ({ day: r.day, value: r.compute_unit_seconds / 3600 }));
    out.transfer = p.neonDaily.map((r) => ({ day: r.day, value: r.public_network_transfer_bytes }));
  }
  return out;
}

export function relativeAgo(iso: string | null, now: Date): string | null {
  if (!iso) return null;
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

export function statusDetail(view: InfraView, now: Date): string {
  const parts: string[] = [];
  const line = view.status.line;
  if (line.detail) parts.push(line.detail);
  else if (!view.hasFly && view.counts.databases > 0) {
    parts.push(`${unit(view.counts.databases, "database", "databases")}, ${unit(view.counts.branches, "branch", "branches")}`);
  }
  const ago = relativeAgo(view.checkedAt, now);
  if (ago && view.status.level !== "stopped") parts.push(`checked ${ago}`);
  return parts.join(" · ");
}
