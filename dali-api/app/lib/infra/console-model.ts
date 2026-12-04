// The Core console's read model: the figures, the Needs you inbox and the
// projects table, derived from cached snapshots and the staffing rosters. Pure
// and client-safe, so the loader, the nav count, the sweep's alerts and the
// bulk cleanup route all answer from the same rules.

import type { KnownOrgs, ProjectFleet } from "./dashboard.server";
import { appHourlyUsd } from "./fly-cost";
import { buildInfraView, databaseLabel, neonBranchEnv, shortDate } from "./infra-view";
import { teamAccess } from "./infra-access";
import { matchProjectToOrg, unlinkedResources } from "./infra-scope";
import { asleepSince, flyAppHealth, quotaRestart, quotaShare, WATCH, type WatchItem } from "./infra-status";
import { NEON_RATES } from "./neon-cost";
import type { NeonQuota } from "./types";
import { isOrgManager, type RosterPerson } from "./vault-scope";

export const CONSOLE_SNAPSHOT = "infra-console";

export const CLEANUP = { branchIdleDays: 30, appAsleepDays: 90 } as const;

const DAY_MS = 86_400_000;
const PREVIEW_APP = /^dali-api-pr-(\d+)$/;

const unit = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const fullName = (a: string, b: string) => `${a} and ${b}`;

function listNames(names: string[], max = 2): string {
  if (names.length <= max) return names.length === 2 ? fullName(names[0], names[1]) : names.join(", ");
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}

function daysSince(iso: string | null | undefined, now: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((now.getTime() - t) / DAY_MS));
}

// ── Cleanup candidates ───────────────────────────────────────────────────────

export type BranchCandidate = {
  projectId: string;
  projectName: string;
  neonProjectId: string;
  neonProjectName: string;
  branchId: string;
  branchName: string;
  idleDays: number;
};

/** Days since a branch's compute last ran, or since the branch was made when it never ran. Null when unknown. */
export function branchIdleDays(
  np: { endpoints: { branchId: string; currentState: string; lastActive: string | null }[] },
  b: { id: string; createdAt: string | null },
  now: Date,
): number | null {
  const own = np.endpoints.filter((e) => e.branchId === b.id);
  if (own.some((e) => e.currentState === "active" || e.currentState === "init")) return 0;
  const stamps = own.map((e) => e.lastActive).filter((t): t is string => !!t);
  const last = stamps.length ? stamps.sort().pop()! : b.createdAt;
  return daysSince(last, now);
}

/** Branches nobody has used for 30 days. Default, production and staging branches, parents of other branches and protected databases never qualify. */
export function idleBranchCandidates(
  projects: ProjectFleet[],
  protectedNeon: string[],
  now: Date,
  minIdleDays: number = CLEANUP.branchIdleDays,
): BranchCandidate[] {
  const out: BranchCandidate[] = [];
  for (const p of projects) {
    if (p.unlinked) continue;
    for (const np of p.neon?.projects ?? []) {
      if (protectedNeon.includes(np.id)) continue;
      const parents = new Set(np.branches.map((b) => b.parentId).filter(Boolean));
      for (const b of np.branches) {
        if (b.default || parents.has(b.id)) continue;
        const env = neonBranchEnv(b);
        if (env === "production" || env === "staging") continue;
        const idle = branchIdleDays(np, b, now);
        if (idle == null || idle < minIdleDays) continue;
        out.push({
          projectId: p.projectId,
          projectName: p.name,
          neonProjectId: np.id,
          neonProjectName: np.name,
          branchId: b.id,
          branchName: b.name,
          idleDays: idle,
        });
      }
    }
  }
  return out.sort((a, b) => b.idleDays - a.idleDays || a.branchName.localeCompare(b.branchName));
}

export type AppCandidate = {
  projectId: string;
  projectName: string;
  app: string;
  asleepDays: number;
  /** Set on preview apps: the PR number and whether it is still open (null when GitHub couldn't say). */
  preview: { pr: number; open: boolean | null } | null;
};

/** Fly apps asleep for 90 days. Protected apps never qualify; a preview app whose PR is open or unknown can't be removed here. */
export function sleepyAppCandidates(
  projects: ProjectFleet[],
  protectedFly: string[],
  now: Date,
  openPrs: ReadonlySet<number> | null,
  minDays: number = CLEANUP.appAsleepDays,
): AppCandidate[] {
  const out: AppCandidate[] = [];
  const seen = new Set<string>();
  for (const p of projects) {
    if (p.unlinked) continue;
    for (const app of p.fly?.apps ?? []) {
      if (seen.has(app.name) || protectedFly.includes(app.name)) continue;
      if (flyAppHealth(app).state !== "asleep") continue;
      const days = daysSince(asleepSince(app), now);
      if (days == null || days < minDays) continue;
      const pr = PREVIEW_APP.exec(app.name);
      seen.add(app.name);
      out.push({
        projectId: p.projectId,
        projectName: p.name,
        app: app.name,
        asleepDays: days,
        preview: pr ? { pr: Number(pr[1]), open: openPrs ? openPrs.has(Number(pr[1])) : null } : null,
      });
    }
  }
  return out.sort((a, b) => b.asleepDays - a.asleepDays || a.app.localeCompare(b.app));
}

export const appRemovable = (c: AppCandidate) => !c.preview || c.preview.open === false;

// ── Limits ───────────────────────────────────────────────────────────────────

export type QuotaDetail = { share: number; kind: "compute" | "transfer"; used: number; limit: number };

export function quotaDetail(
  quota: NeonQuota,
  use: { computeSeconds: number; transferBytes: number } | undefined,
): QuotaDetail | null {
  const share = quotaShare(quota, use);
  if (share == null) return null;
  const computeShare = quota.computeTimeSeconds ? (use?.computeSeconds ?? 0) / quota.computeTimeSeconds : -1;
  if (computeShare >= share && quota.computeTimeSeconds) {
    return {
      share,
      kind: "compute",
      used: Math.round((use?.computeSeconds ?? 0) / 3600),
      limit: Math.round(quota.computeTimeSeconds / 3600),
    };
  }
  return {
    share,
    kind: "transfer",
    used: Math.round((use?.transferBytes ?? 0) / 1e9),
    limit: Math.round((quota.dataTransferBytes ?? 0) / 1e9),
  };
}

export type QuotaAlert = {
  projectId: string;
  projectName: string;
  neonProjectId: string;
  databaseName: string;
  threshold: 75 | 90;
  detail: QuotaDetail;
};

/** The highest threshold each database has crossed, from 75 and 90 percent of its limit. */
export function quotaAlerts(projects: ProjectFleet[]): QuotaAlert[] {
  const out: QuotaAlert[] = [];
  const seen = new Set<string>();
  for (const p of projects) {
    if (p.unlinked) continue;
    for (const np of p.neon?.projects ?? []) {
      if (seen.has(np.id)) continue;
      const detail = quotaDetail(np.quota, p.neonMonthUsage[np.id]);
      if (!detail || detail.share < WATCH.quotaShare) continue;
      seen.add(np.id);
      out.push({
        projectId: p.projectId,
        projectName: p.name,
        neonProjectId: np.id,
        databaseName: np.name,
        threshold: detail.share >= 0.9 ? 90 : 75,
        detail,
      });
    }
  }
  return out;
}

// ── Needs you ────────────────────────────────────────────────────────────────

export type NeedsTag = "Access" | "Limit" | "Cleanup" | "No owner";

export type StalePerson = { projectId: string; projectName: string; name: string; email: string; lastTerm: string | null };
export type DbMatch = { neonProjectId: string; databaseName: string; neonOrgId: string; projectId: string; projectName: string };
export type OrgLink = { orgSlug: string; projectId: string | null; projectName: string | null; reason: "no-project" | "no-token" };

export type NeedsAction =
  | { kind: "fly-invite"; href: string; emails: string[] }
  | { kind: "vault-remove"; people: StalePerson[] }
  | { kind: "vault-open"; href: string }
  | { kind: "vault-add"; projects: { projectId: string; name: string; count: number }[] }
  | { kind: "raise-limit"; projectId: string; database: { id: string; name: string; limitHours: number } }
  | {
      kind: "cleanup-branches";
      projectId: string;
      projectName: string;
      databases: { neonProjectId: string; name: string; branches: { id: string; name: string; idleDays: number }[] }[];
    }
  | { kind: "cleanup-apps"; apps: AppCandidate[] }
  | { kind: "assign-databases"; matches: DbMatch[]; unlinked: number }
  | { kind: "link-fly-orgs"; orgs: OrgLink[] }
  | { kind: "vault-groups"; groups: { id: string; name: string; memberCount: number }[] };

export type NeedsItem = {
  id: string;
  tag: NeedsTag;
  title: string;
  subtitle: string;
  projectId: string | null;
  action: NeedsAction | null;
};

export type ConsoleInput = {
  projects: ProjectFleet[];
  unlinked: ProjectFleet[];
  unlinkedVaultGroups: { id: string; name: string; memberCount: number }[];
  knownOrgs: KnownOrgs;
  rosters: Record<string, RosterPerson[]>;
  protectedFly: string[];
  protectedNeon: string[];
  orgTokenSlugs: string[];
  openPrs: number[] | null;
  lastStaffed: Record<string, string>;
  now: Date;
};

const flyMembersUrl = (org: string) => `https://fly.io/dashboard/${encodeURIComponent(org)}/members`;

function accessItems(input: ConsoleInput): NeedsItem[] {
  const out: NeedsItem[] = [];
  const stale: StalePerson[] = [];
  const unconfirmed: { name: string; project: string; href: string | null }[] = [];
  const missing: { projectId: string; name: string; count: number }[] = [];

  for (const p of input.projects) {
    const roster = input.rosters[p.projectId] ?? [];
    const access = teamAccess(p, roster);
    const fly = access.fly;
    if (fly && fly.have != null && fly.missing.length > 0) {
      const n = fly.missing.length;
      out.push({
        id: `fly-access:${p.projectId}`,
        tag: "Access",
        title: n === 1 ? `${fly.missing[0].name} isn't in the ${fly.orgSlug} Fly org` : `${n} people aren't in the ${fly.orgSlug} Fly org`,
        subtitle: n === 1 ? p.name : `${listNames(fly.missing.map((m) => m.name))} · ${p.name}`,
        projectId: p.projectId,
        action: {
          kind: "fly-invite",
          href: flyMembersUrl(fly.orgSlug),
          emails: fly.missing.flatMap((m) => (m.email ? [m.email] : [])),
        },
      });
    }

    const v = p.vault;
    if (!v) continue;
    for (const m of v.members) {
      if (!m.staffed && !isOrgManager(m)) {
        stale.push({
          projectId: p.projectId,
          projectName: p.name,
          name: m.name ?? m.email,
          email: m.email,
          lastTerm: input.lastStaffed[`${p.projectId}:${m.email}`] ?? null,
        });
      }
      if (m.staffed && (m.status === 0 || m.status === 1)) {
        unconfirmed.push({
          name: roster.find((r) => r.email?.toLowerCase() === m.email)?.name ?? m.name ?? m.email,
          project: p.name,
          href: p.vaultOrgUrl ? `${p.vaultOrgUrl}/members` : null,
        });
      }
    }
    const gaps = v.missing.filter((r) => r.email).length;
    if (gaps > 0) missing.push({ projectId: p.projectId, name: p.name, count: gaps });
  }

  if (stale.length > 0) {
    const projects = [...new Set(stale.map((s) => s.projectName))];
    out.push({
      id: "vault-stale",
      tag: "Access",
      title:
        stale.length === 1
          ? "1 person no longer staffed is still in a Vaultwarden group"
          : `${stale.length} people no longer staffed are still in Vaultwarden groups`,
      subtitle: `${listNames(stale.map((s) => s.name))} · ${listNames(projects)}`,
      projectId: projects.length === 1 ? stale[0].projectId : null,
      action: { kind: "vault-remove", people: stale },
    });
  }
  if (unconfirmed.length > 0) {
    const projects = [...new Set(unconfirmed.map((u) => u.project))];
    const rest = unconfirmed.length - 1;
    const href = unconfirmed.find((u) => u.href)?.href ?? null;
    out.push({
      id: "vault-unconfirmed",
      tag: "Access",
      title:
        unconfirmed.length === 1
          ? "1 person isn't confirmed in Vaultwarden yet"
          : `${unconfirmed.length} people aren't confirmed in Vaultwarden yet`,
      subtitle: `${unconfirmed[0].name}${rest > 0 ? ` and ${unit(rest, "other")}` : ""} · ${listNames(projects)}`,
      projectId: null,
      action: href ? { kind: "vault-open", href } : null,
    });
  }
  if (missing.length > 0) {
    const total = missing.reduce((a, m) => a + m.count, 0);
    out.push({
      id: "vault-missing",
      tag: "Access",
      title: `${total} staffed ${total === 1 ? "person isn't" : "people aren't"} in their project's Vaultwarden group`,
      subtitle: missing.map((m) => `${m.name} ${m.count}`).join(", "),
      projectId: missing.length === 1 ? missing[0].projectId : null,
      action: { kind: "vault-add", projects: missing },
    });
  }
  return out;
}

function limitItems(input: ConsoleInput): NeedsItem[] {
  const out: NeedsItem[] = [];
  for (const a of quotaAlerts(input.projects)) {
    const { detail } = a;
    const pct = Math.min(99, Math.floor(detail.share * 100));
    const stopped = detail.share >= 1;
    const what = detail.kind === "compute" ? "compute" : "transfer";
    const unitLabel = detail.kind === "compute" ? "CU-hours" : "GB";
    out.push({
      id: `limit:${a.neonProjectId}`,
      tag: "Limit",
      title: stopped
        ? `${databaseLabel(a.databaseName)} is stopped by its ${what} limit`
        : `${databaseLabel(a.databaseName)} is at ${pct}% of its ${what} limit`,
      subtitle: `${a.projectName} · ${detail.used.toLocaleString()} of ${detail.limit.toLocaleString()} ${unitLabel} · resets ${shortDate(quotaRestart(input.now).toISOString().slice(0, 10))}`,
      projectId: a.projectId,
      action:
        detail.kind === "compute"
          ? {
              kind: "raise-limit",
              projectId: a.projectId,
              database: { id: a.neonProjectId, name: a.databaseName, limitHours: detail.limit },
            }
          : null,
    });
  }
  return out;
}

function cleanupItems(input: ConsoleInput): NeedsItem[] {
  const out: NeedsItem[] = [];
  const open = input.openPrs ? new Set(input.openPrs) : null;
  const byProject = new Map<string, BranchCandidate[]>();
  for (const c of idleBranchCandidates(input.projects, input.protectedNeon, input.now)) {
    byProject.set(c.projectId, [...(byProject.get(c.projectId) ?? []), c]);
  }
  for (const [projectId, list] of byProject) {
    const dbs = new Map<string, { neonProjectId: string; name: string; branches: { id: string; name: string; idleDays: number }[] }>();
    for (const c of list) {
      const db = dbs.get(c.neonProjectId) ?? { neonProjectId: c.neonProjectId, name: c.neonProjectName, branches: [] };
      db.branches.push({ id: c.branchId, name: c.branchName, idleDays: c.idleDays });
      dbs.set(c.neonProjectId, db);
    }
    out.push({
      id: `cleanup-branches:${projectId}`,
      tag: "Cleanup",
      title: `${unit(list.length, "branch", "branches")} unused for ${CLEANUP.branchIdleDays}+ days`,
      subtitle: `${list[0].projectName} · ${unit(dbs.size, "database")}`,
      projectId,
      action: { kind: "cleanup-branches", projectId, projectName: list[0].projectName, databases: [...dbs.values()] },
    });
  }

  const apps = sleepyAppCandidates(input.projects, input.protectedFly, input.now, open);
  if (apps.length > 0) {
    const counts = new Map<string, number>();
    for (const a of apps) counts.set(a.projectName, (counts.get(a.projectName) ?? 0) + 1);
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const shown = ranked.slice(0, 3).map(([name, n]) => `${name} ${n}`);
    const more = ranked.length - shown.length;
    out.push({
      id: "cleanup-apps",
      tag: "Cleanup",
      title: `${unit(apps.length, "Fly app")} asleep for ${CLEANUP.appAsleepDays}+ days`,
      subtitle: `${shown.join(", ")}${more > 0 ? `, ${unit(more, "other")}` : ""}`,
      projectId: ranked.length === 1 ? apps[0].projectId : null,
      action: { kind: "cleanup-apps", apps },
    });
  }
  return out;
}

export function matchDatabases(
  orgs: KnownOrgs["neon"],
  projects: Pick<ProjectFleet, "projectId" | "name" | "neonOrgId" | "neonProjectIds">[],
): { unlinked: number; matches: DbMatch[] } {
  const linked = projects.flatMap((p) => p.neonProjectIds);
  let unlinked = 0;
  const matches: DbMatch[] = [];
  for (const { orgId, resources } of unlinkedResources(orgs, linked)) {
    const candidates = projects.filter((p) => !p.neonOrgId || p.neonOrgId === orgId);
    for (const r of resources) {
      unlinked++;
      const project = matchProjectToOrg(r.name, candidates);
      if (project) {
        matches.push({ neonProjectId: r.id, databaseName: r.name, neonOrgId: orgId, projectId: project.projectId, projectName: project.name });
      }
    }
  }
  return { unlinked, matches };
}

function ownerItems(input: ConsoleInput): NeedsItem[] {
  const out: NeedsItem[] = [];
  const { unlinked, matches } = matchDatabases(input.knownOrgs.neon, input.projects);
  if (unlinked > 0) {
    out.push({
      id: "unlinked-databases",
      tag: "No owner",
      title: `${unit(unlinked, "database")} ${unlinked === 1 ? "isn't" : "aren't"} linked to a project`,
      subtitle: matches.length > 0 ? `Shared Neon org · ${matches.length} ${matches.length === 1 ? "matches a project" : "match a project"} by name` : "Shared Neon org",
      projectId: null,
      action: matches.length > 0 ? { kind: "assign-databases", matches, unlinked } : null,
    });
  }

  const used = new Set(input.projects.flatMap((p) => (p.flyOrgSlug ? [p.flyOrgSlug] : [])));
  const orgs: OrgLink[] = [];
  for (const slug of input.orgTokenSlugs) {
    if (used.has(slug)) continue;
    const match = matchProjectToOrg(slug, input.projects.filter((p) => !p.flyOrgSlug));
    orgs.push({ orgSlug: slug, projectId: match?.projectId ?? null, projectName: match?.name ?? null, reason: "no-project" });
  }
  const tokenless = input.projects.filter((p) => p.flyOrgSlug && !p.hasFlyReadToken);
  for (const p of tokenless) {
    orgs.push({ orgSlug: p.flyOrgSlug!, projectId: p.projectId, projectName: p.name, reason: "no-token" });
  }
  if (orgs.length > 0) {
    const noProject = orgs.filter((o) => o.reason === "no-project").length;
    const noToken = orgs.length - noProject;
    out.push({
      id: "fly-orgs",
      tag: "No owner",
      title:
        noToken === 0
          ? `${unit(noProject, "Fly org")} ${noProject === 1 ? "isn't" : "aren't"} linked to a project`
          : noProject === 0
            ? `${unit(noToken, "Fly org")} ${noToken === 1 ? "has" : "have"} no token`
            : `${unit(orgs.length, "Fly org")} need linking`,
      subtitle: listNames(orgs.map((o) => o.orgSlug)),
      projectId: orgs.length === 1 ? orgs[0].projectId : null,
      action: { kind: "link-fly-orgs", orgs },
    });
  }

  if (input.unlinkedVaultGroups.length > 0) {
    const n = input.unlinkedVaultGroups.length;
    out.push({
      id: "vault-groups",
      tag: "No owner",
      title: `${unit(n, "Vaultwarden group")} ${n === 1 ? "isn't" : "aren't"} linked to a project`,
      subtitle: "Lab Vaultwarden org",
      projectId: null,
      action: { kind: "vault-groups", groups: input.unlinkedVaultGroups },
    });
  }
  return out;
}

export function buildNeedsYou(input: ConsoleInput): NeedsItem[] {
  return [...accessItems(input), ...limitItems(input), ...cleanupItems(input), ...ownerItems(input)];
}

// ── Figures and the projects table ───────────────────────────────────────────

export type ProjectRowIcon = "ok" | "watch" | "down" | "asleep";

export type ProjectRow = {
  projectId: string;
  name: string;
  icon: ProjectRowIcon;
  note: string | null;
  isProtected: boolean;
  apps: string;
  databases: string;
  lastMonth: number | null;
  spark: { at: string; value: number }[];
};

export type ConsoleFigures = {
  lastMonth: number | null;
  projectsWithInfra: number;
  flyRunning: number;
  flyTotal: number;
  needsYou: number;
};

export const hasInfrastructure = (p: Pick<ProjectFleet, "flyOrgSlug" | "neonOrgId">) => Boolean(p.flyOrgSlug || p.neonOrgId);

export function watchLine(w: WatchItem): string {
  if (w.kind === "memory") return `${w.app} memory at ${Math.round(w.share * 100)}%`;
  if (w.kind === "errors") return `${w.app} errors at ${(w.rate * 100).toFixed(1).replace(/\.0$/, "")}% of requests`;
  return `${w.project} at ${Math.round(w.share * 100)}% of its limit`;
}

export function dailyCostSeries(p: ProjectFleet, now: Date, days = 30): { at: string; value: number }[] {
  const from = new Date(now.getTime() - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  const byDay = new Map<string, number>();
  const rate = NEON_RATES[p.neonPlan ?? ""]?.computeCuHour ?? 0;
  for (const r of p.neonDaily) {
    if (r.day >= from) byDay.set(r.day, (byDay.get(r.day) ?? 0) + (r.compute_unit_seconds / 3600) * rate);
  }
  const hourly = new Map((p.fly?.apps ?? []).map((a) => [a.name, appHourlyUsd(a.machines)] as const));
  for (const r of p.flyDaily) {
    const perHour = hourly.get(r.app);
    if (r.day >= from && perHour != null && r.machine_hours != null) {
      byDay.set(r.day, (byDay.get(r.day) ?? 0) + r.machine_hours * perHour);
    }
  }
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([at, value]) => ({ at, value }));
}

function projectRow(p: ProjectFleet, input: ConsoleInput, cleanupCount: number): ProjectRow {
  const view = buildInfraView(p, input.now);
  const apps = p.fly?.apps ?? [];
  const running = apps.filter((a) => flyAppHealth(a).state === "running").length;
  const dbs = p.neon?.projects ?? [];
  const branches = dbs.reduce((a, d) => a + d.branches.length, 0);
  const isProtected =
    apps.some((a) => input.protectedFly.includes(a.name)) || dbs.some((d) => input.protectedNeon.includes(d.id));

  let icon: ProjectRowIcon = view.status.level === "ok" ? "ok" : view.status.level === "watch" ? "watch" : "down";
  if (icon === "ok" && apps.length > 0 && running === 0) icon = "asleep";
  let note: string | null = null;
  if (view.status.level === "down" || view.status.level === "stopped") note = view.status.line.headline;
  else if (view.status.watch.length > 0) note = watchLine(view.status.watch[0]);
  else if (cleanupCount > 0) note = `${unit(cleanupCount, "unused branch", "unused branches")} to review`;

  const neon = p.neonCost?.lastMonth ?? null;
  const fly = p.flyCost?.lastMonth ?? null;
  return {
    projectId: p.projectId,
    name: p.name,
    icon,
    note,
    isProtected,
    apps: apps.length === 0 ? "None" : running === 0 && apps.every((a) => flyAppHealth(a).state === "asleep") ? `${apps.length} · asleep` : `${apps.length} · ${running} running`,
    databases: dbs.length === 0 ? "None" : `${dbs.length} · ${unit(branches, "branch", "branches")}`,
    lastMonth: neon == null && fly == null ? null : (neon ?? 0) + (fly ?? 0),
    spark: dailyCostSeries(p, input.now),
  };
}

export type ConsoleView = {
  figures: ConsoleFigures;
  needs: NeedsItem[];
  rows: ProjectRow[];
  withoutInfra: { projectId: string; name: string }[];
};

export function buildConsole(input: ConsoleInput): ConsoleView {
  const needs = buildNeedsYou(input);
  const cleanupByProject = new Map<string, number>();
  for (const c of idleBranchCandidates(input.projects, input.protectedNeon, input.now)) {
    cleanupByProject.set(c.projectId, (cleanupByProject.get(c.projectId) ?? 0) + 1);
  }
  const withInfra = input.projects.filter(hasInfrastructure);
  const rows = withInfra
    .map((p) => projectRow(p, input, cleanupByProject.get(p.projectId) ?? 0))
    .sort((a, b) => (b.lastMonth ?? -1) - (a.lastMonth ?? -1) || a.name.localeCompare(b.name));

  const seen = new Set<string>();
  let flyRunning = 0;
  for (const p of [...input.projects, ...input.unlinked]) {
    for (const a of p.fly?.apps ?? []) {
      if (seen.has(a.name)) continue;
      seen.add(a.name);
      if (flyAppHealth(a).state === "running") flyRunning++;
    }
  }
  const costs = rows.map((r) => r.lastMonth).filter((c): c is number => c != null);
  return {
    figures: {
      lastMonth: costs.length > 0 ? costs.reduce((a, b) => a + b, 0) : null,
      projectsWithInfra: withInfra.length,
      flyRunning,
      flyTotal: seen.size,
      needsYou: needs.length,
    },
    needs,
    rows,
    withoutInfra: input.projects.filter((p) => !hasInfrastructure(p)).map((p) => ({ projectId: p.projectId, name: p.name })),
  };
}
