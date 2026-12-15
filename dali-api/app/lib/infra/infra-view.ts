// The infrastructure page's read model, built from one project's cached fleet.
// Client-safe and pure, so the page, the project card and the MCP tool agree.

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

/** Used only to keep production and staging branches out of cleanup, never to group the page. */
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
  /** Set on a folded row: the names it stands for. */
  members?: string[];
  /** Branch depth in its database's tree; 0 for roots. */
  depth?: number;
  badge?: "Default";
};

export type FlyListView = { org: string | null; total: number; rows: InfraRow[] };

export type NeonDatabaseView = {
  id: string;
  name: string;
  region: string;
  pgVersion: number | null;
  branchCount: number;
  thisMonth: number | null;
  /** Nothing running while another of the project's databases is. */
  folded: boolean;
  lastActive: string | null;
  rows: InfraRow[];
};

const FOLD_ASLEEP_DAYS = 30;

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

const isAwake = (ep: NeonEndpoint | undefined) => ep?.currentState === "active" || ep?.currentState === "init";

function activeText(ep: NeonEndpoint | undefined): string | null {
  if (isAwake(ep)) return "active now";
  return ep?.lastActive ? `active ${shortDate(ep.lastActive)}` : null;
}

function neonRow(np: NeonProject, b: NeonBranch, stopped: boolean, parent: NeonBranch | null, depth: number): InfraRow {
  const ep = branchEndpoint(np, b);
  const awake = isAwake(ep);
  const state: RowState = stopped ? "stopped" : awake ? "running" : "asleep";
  const cu = ep && ep.autoscalingMinCu != null && ep.autoscalingMaxCu != null ? `${ep.autoscalingMinCu} to ${ep.autoscalingMaxCu} CU` : "";
  const bytes = b.logicalSizeBytes ? fmtBytes(b.logicalSizeBytes) : "";
  return {
    key: `neon:${np.id}:${b.id}`,
    kind: "neon",
    name: b.name,
    sub: [parent ? `From ${parent.name}` : "Neon branch", activeText(ep)].filter(Boolean).join(" · "),
    state,
    summary: stopped ? "Stopped · compute limit reached" : awake ? "Running" : "Asleep",
    size: [cu, bytes].filter(Boolean).join(" · "),
    href: `https://console.neon.tech/app/projects/${encodeURIComponent(np.id)}/branches/${encodeURIComponent(b.id)}`,
    depth,
    ...(b.default ? { badge: "Default" as const } : {}),
  };
}

const byCreated = (a: NeonBranch, b: NeonBranch) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.name.localeCompare(b.name);

/** Branches in tree order from Neon's parent links: the default root first, children under their parent. */
export function branchTree(np: NeonProject, stopped: boolean): InfraRow[] {
  const ids = new Set(np.branches.map((b) => b.id));
  const kids = new Map<string, NeonBranch[]>();
  const roots: NeonBranch[] = [];
  for (const b of np.branches) {
    if (b.parentId && ids.has(b.parentId) && b.parentId !== b.id) kids.set(b.parentId, [...(kids.get(b.parentId) ?? []), b]);
    else roots.push(b);
  }
  roots.sort((a, b) => Number(b.default) - Number(a.default) || byCreated(a, b));
  const out: InfraRow[] = [];
  const seen = new Set<string>();
  const visit = (b: NeonBranch, parent: NeonBranch | null, depth: number) => {
    if (seen.has(b.id)) return;
    seen.add(b.id);
    out.push(neonRow(np, b, stopped, parent, depth));
    for (const c of [...(kids.get(b.id) ?? [])].sort(byCreated)) visit(c, b, depth + 1);
  };
  for (const root of roots) visit(root, null, 0);
  return out;
}

const regionLabel = (regionId: string) => regionId.replace(/^aws-|^azure-/, "");

function lastActiveOf(np: NeonProject): string | null {
  return np.endpoints.map((e) => e.lastActive).filter((t): t is string => !!t).sort().pop() ?? null;
}

const appRequestsPerDay = (p: ProjectFleet, app: string, now: Date) => {
  const days = recentFlyDays(p.flyDaily.filter((d) => d.app === app), now);
  return days.length ? days.reduce((a, d) => a + d.requests, 0) / days.length : 0;
};

const STATE_ORDER: Record<RowState, number> = { down: 0, stopped: 0, watch: 1, running: 2, asleep: 3 };

function flyList(p: ProjectFleet, apps: FlyApp[], rowsByApp: Map<string, InfraRow>, now: Date): FlyListView {
  const daysAsleep = (app: FlyApp) => {
    const since = asleepSince(app);
    return since ? (now.getTime() - Date.parse(since)) / 86_400_000 : null;
  };
  const ordered = [...apps].sort(
    (a, b) =>
      STATE_ORDER[rowsByApp.get(a.name)!.state] - STATE_ORDER[rowsByApp.get(b.name)!.state] ||
      appRequestsPerDay(p, b.name, now) - appRequestsPerDay(p, a.name, now) ||
      a.name.localeCompare(b.name),
  );
  const longAsleep = ordered.filter((a) => rowsByApp.get(a.name)!.state === "asleep" && (daysAsleep(a) ?? 0) >= FOLD_ASLEEP_DAYS);
  const fold = longAsleep.length >= 2;
  const rows = ordered.filter((a) => !fold || !longAsleep.includes(a)).map((a) => rowsByApp.get(a.name)!);
  if (fold) {
    const names = longAsleep.map((a) => a.name);
    rows.push({
      key: "fly:asleep",
      kind: "fly",
      name: `${names.length} asleep apps`,
      sub: `Asleep for ${FOLD_ASLEEP_DAYS}+ days`,
      state: "asleep",
      summary: names.join(", "),
      size: "",
      href: "",
      members: names,
    });
  }
  return { org: p.flyOrgSlug, total: apps.length, rows };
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
  fly: FlyListView | null;
  databases: NeonDatabaseView[];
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

  const down: string[] = [];
  const rowsByApp = new Map<string, InfraRow>();
  for (const app of apps) {
    const row = flyRow(p, app, now);
    if (row.state === "down" && !flyStale) down.push(app.name);
    rowsByApp.set(app.name, row);
  }

  const running = (np: NeonProject) => np.endpoints.some((e) => isAwake(e));
  const anyRunning = neonProjects.some(running);
  const databases: NeonDatabaseView[] = [];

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
    databases.push({
      id: np.id,
      name: np.name,
      region: regionLabel(np.regionId),
      pgVersion: np.pgVersion,
      branchCount: np.branches.length,
      thisMonth: p.neonCost ? (p.neonCost.byProject[np.id] ?? 0) : null,
      folded: !running(np) && anyRunning && qs !== "stopped",
      lastActive: lastActiveOf(np),
      rows: branchTree(np, qs === "stopped"),
    });
  }
  databases.sort((a, b) => Number(a.folded) - Number(b.folded));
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
    fly: apps.length > 0 || p.flyOrgSlug ? flyList(p, apps, rowsByApp, now) : null,
    databases,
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
