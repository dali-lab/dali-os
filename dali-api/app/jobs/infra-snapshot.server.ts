// Sweeps every enabled InfraProject's Fly + Neon accounts and caches the result
// so the Infrastructure dashboard renders from Postgres (instant, rate-limit
// safe). Writes one latest-wins InfraSnapshot per (project, provider) plus usage
// samples (Neon consumption + best-effort Fly egress). Idempotent and bounded;
// a no-op when no projects are registered. Projects share one Neon org, so each
// org is fetched once per run; each project's snapshot keeps the whole org (its
// database picker needs it) and its usage rows cover only its linked databases.
// Neon daily rows re-read the full 60-day window once per UTC day and only the
// last two days on other runs, which keeps hourly runs to a few hundred upserts.

import { logError } from "~/lib/log.server";
import type { JobContext, JobResult } from "~/jobs/registry";
import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import {
  getProjectInfraCreds,
  listEnabledInfraProjectCreds,
  type InfraProjectCreds,
} from "~/lib/infra/project-infra.server";
import {
  FlyApiError,
  getFlyDayByApp,
  getFlyEgressByApp,
  getFlyInventory,
  getFlyMachineHoursByApp,
  type FlyDailyMetric,
} from "~/lib/infra/fly.server";
import {
  getConsumption,
  getNeonInventory,
  neonConfigured,
  type NeonConsumptionSample,
} from "~/lib/infra/neon.server";
import { monthStart } from "~/lib/infra/neon-cost";
import { isFeatureSwitchedOn } from "~/lib/feature-flags.server";
import { getAppEnv } from "~/lib/app-env";
import { refreshNeedsYouCount } from "~/lib/infra/console.server";
import { notifyQuotaThresholds } from "~/lib/infra/quota-alerts.server";
import { syncProjectNeonAccess, type NeonOrgCache } from "~/lib/infra/neon-access.server";
import { branchScopeId, projectFlyApps, SCOPE } from "~/lib/infra/infra-scope";
import type { FlyErrorPayload, FlyInventory, NeonAccessPayload, NeonInventory } from "~/lib/infra/types";
import { getVaultInventory, vaultwardenConfigured } from "~/lib/infra/vaultwarden.server";
import { VAULT_ORG_SNAPSHOT } from "~/lib/infra/vault-scope";

type UsageRow = {
  provider: "fly" | "neon";
  scopeType: string;
  scopeId: string;
  scopeName: string;
  metric: string;
  value: number;
  at: Date;
};

const DAY_MS = 86_400_000;
const NEON_DAILY_DAYS = 60;
const FLY_DAILY_DAYS = 12;

function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function isFirstRunOfDay(ctx: JobContext): boolean {
  return !ctx.lastSuccessAt || startOfUtcDay(ctx.lastSuccessAt).getTime() !== startOfUtcDay(ctx.now).getTime();
}

// Every day Fly still has on the first run of a UTC day, then just yesterday
// (to settle it) and today on later runs.
export function flyDailyDays(ctx: JobContext): Date[] {
  const today = startOfUtcDay(ctx.now).getTime();
  const count = isFirstRunOfDay(ctx) ? FLY_DAILY_DAYS : 2;
  return Array.from({ length: count }, (_, i) => new Date(today - (count - 1 - i) * DAY_MS));
}

function neonDailyFrom(ctx: JobContext): Date {
  const today = startOfUtcDay(ctx.now);
  const fullRefresh = isFirstRunOfDay(ctx);
  const earliest = new Date(today.getTime() - (NEON_DAILY_DAYS - 1) * DAY_MS);
  if (!fullRefresh) return new Date(today.getTime() - DAY_MS);
  const lastMonth = monthStart(ctx.now, -1);
  return lastMonth > earliest ? lastMonth : earliest;
}

type FlyDaySample = { appName: string; metric: FlyDailyMetric; value: number; day: Date };

type FlyOrgUsage = {
  egress: { appName: string; egressBytes: number }[];
  machineHours: { appName: string; machineHours: number }[];
  daily: FlyDaySample[];
};

// Logs and degrades to empty so a failed usage read never blanks the
// inventory, but never fails silently either.
function usageReadFailed<T>(what: string, org: string): (err: unknown) => T[] {
  return (err) => {
    console.error(`infra-snapshot ${what} read failed`, org, err instanceof Error ? err.message : err);
    return [];
  };
}

async function loadFlyOrgUsage(token: string, org: string, ctx: JobContext): Promise<FlyOrgUsage> {
  const [egress, machineHours] = await Promise.all([
    getFlyEgressByApp(token, org).catch(usageReadFailed<{ appName: string; egressBytes: number }>("fly egress", org)),
    getFlyMachineHoursByApp(token, org).catch(usageReadFailed<{ appName: string; machineHours: number }>("fly machine hours", org)),
  ]);
  const daily: FlyDaySample[] = [];
  for (const day of flyDailyDays(ctx)) {
    const rows = await getFlyDayByApp(token, org, day, ctx.now).catch(
      usageReadFailed<{ appName: string; metric: FlyDailyMetric; value: number }>("fly daily", org),
    );
    daily.push(...rows.map((r) => ({ ...r, day })));
  }
  return { egress, machineHours, daily };
}

function flyUsageRows(usage: FlyOrgUsage, at: Date): UsageRow[] {
  const row = (appName: string, metric: string, value: number, scopeType: string = SCOPE.flyApp, when = at): UsageRow => ({
    provider: "fly",
    scopeType,
    scopeId: appName,
    scopeName: appName,
    metric,
    value,
    at: when,
  });
  return [
    ...usage.egress.map((e) => row(e.appName, "egress_bytes", e.egressBytes)),
    ...usage.machineHours.map((m) => row(m.appName, "machine_hours_24h", m.machineHours)),
    ...usage.daily.map((d) => row(d.appName, d.metric, d.value, SCOPE.flyDaily, d.day)),
  ];
}

type NeonOrgUsage = {
  daily: NeonConsumptionSample[];
  monthly: NeonConsumptionSample[];
  branches: NeonConsumptionSample[];
};

// Each read fails on its own (403 off paid plans, 429 under load) so one
// missing series doesn't blank the others.
async function loadNeonOrgUsage(orgId: string, inv: NeonInventory, ctx: JobContext): Promise<NeonOrgUsage> {
  const to = ctx.now.toISOString();
  const quiet = (what: string, p: Promise<NeonConsumptionSample[]>) =>
    p.catch(usageReadFailed<NeonConsumptionSample>(what, orgId));
  const daily = await quiet(
    "neon daily",
    getConsumption({ orgId, scope: "projects", granularity: "daily", from: neonDailyFrom(ctx).toISOString(), to }),
  );
  const monthly = await quiet(
    "neon monthly",
    getConsumption({ orgId, scope: "projects", granularity: "monthly", from: monthStart(ctx.now, -1).toISOString(), to }),
  );
  const ids = inv.projects.map((p) => p.id);
  const branches: NeonConsumptionSample[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    branches.push(
      ...(await quiet(
        "neon branches",
        getConsumption({
          orgId,
          scope: "branches",
          granularity: "monthly",
          from: monthStart(ctx.now).toISOString(),
          to,
          projectIds: ids.slice(i, i + 100),
        }),
      )),
    );
  }
  return { daily, monthly, branches };
}

function neonUsageRows(usage: NeonOrgUsage, inv: NeonInventory, linked: Set<string>): UsageRow[] {
  const projectName = new Map(inv.projects.map((p) => [p.id, p.name]));
  const branchName = new Map(
    inv.projects.flatMap((p) => p.branches.map((b) => [branchScopeId(p.id, b.id), `${p.name} / ${b.name}`] as const)),
  );
  const row = (c: NeonConsumptionSample, scopeType: string, scopeId: string, scopeName: string): UsageRow => ({
    provider: "neon",
    scopeType,
    scopeId,
    scopeName,
    metric: c.metric,
    value: c.value,
    at: new Date(c.at),
  });
  const mine = (list: NeonConsumptionSample[]) => list.filter((c) => linked.has(c.projectId));
  return [
    ...mine(usage.daily).map((c) => row(c, SCOPE.neonDaily, c.projectId, projectName.get(c.projectId) ?? c.projectId)),
    ...mine(usage.monthly).map((c) => row(c, SCOPE.neonMonth, c.projectId, projectName.get(c.projectId) ?? c.projectId)),
    ...mine(usage.branches)
      .filter((c) => c.branchId)
      .map((c) => {
        const id = branchScopeId(c.projectId, c.branchId!);
        return row(c, SCOPE.neonBranchMonth, id, branchName.get(id) ?? id);
      }),
  ];
}

// Latest-wins: write the new snapshot, then drop older ones for the same
// (project, provider) so the render always reads exactly one current row.
async function writeSnapshot(
  projectId: string,
  provider: "fly" | "neon" | "vaultwarden" | "fly-error" | "neon-access",
  payload: unknown,
): Promise<void> {
  const snap = await prisma.infraSnapshot.create({
    data: { projectId, provider, payload: payload as Prisma.InputJsonValue },
  });
  await prisma.infraSnapshot.deleteMany({
    where: { projectId, provider, id: { not: snap.id } },
  });
}

// Upsert one usage sample. Neon monthly rows share an `at` (period start) across
// a month, so month-to-date growth updates the value; Fly egress rows carry the
// sweep time and accumulate as a per-run time series.
async function upsertUsage(projectId: string, r: UsageRow): Promise<void> {
  await prisma.infraUsageSample.upsert({
    where: {
      provider_scopeType_scopeId_metric_at: {
        provider: r.provider,
        scopeType: r.scopeType,
        scopeId: r.scopeId,
        metric: r.metric,
        at: r.at,
      },
    },
    create: { projectId, ...r },
    update: { projectId, value: r.value, scopeName: r.scopeName },
  });
}

export async function runInfraSnapshot(ctx: JobContext): Promise<JobResult> {
  const vault = await refreshVaultSnapshot().then(
    (ok) => (ok ? 1 : 0),
    (err) => {
      logError("infra.vault.sweep", err);
      return 0;
    },
  );
  const projects = await listEnabledInfraProjectCreds();
  if (projects.length === 0) return { items: vault, note: "no registered projects" };
  const result = await sweepProjects(projects, ctx);
  const access = await syncNeonAccessBatch(projects, ctx);
  const alerts = await afterSweep(ctx);
  return { ...result, items: (result.items ?? 0) + vault, note: `${result.note} · neon access ${access} · ${alerts}` };
}

/** Limit alerts and the nav count, from what the sweep just cached. A failure here never fails the sweep. */
export async function afterSweep(ctx: JobContext): Promise<string> {
  if (!(await isFeatureSwitchedOn("infra-dashboard"))) return "alerts off";
  const parts: string[] = [];
  try {
    parts.push(`${await notifyQuotaThresholds(ctx.now)} limit alerts`);
  } catch (err) {
    logError("infra.quota-alerts", err);
    parts.push("limit alerts failed");
  }
  try {
    parts.push(`${await refreshNeedsYouCount(ctx.now)} need you`);
  } catch (err) {
    logError("infra.needs-you-count", err);
  }
  return parts.join(" · ");
}

/**
 * Neon access for the projects whose last sync is oldest, a few per run so a
 * tick stays short. Runs only while the infrastructure flag is switched on and
 * the Neon key is set; a failing project never stops the others.
 */
export async function syncNeonAccessBatch(projects: InfraProjectCreds[], ctx: JobContext): Promise<string> {
  const limit = Math.max(0, Math.floor(ctx.settings.neonAccessPerRun ?? 5));
  if (limit === 0 || getAppEnv() !== "prod" || !neonConfigured() || !(await isFeatureSwitchedOn("infra-dashboard"))) return "off";
  const eligible = projects.filter((p) => p.neonOrgId && p.neonProjectIds.length > 0);
  if (eligible.length === 0) return "none";
  const last = await prisma.infraSnapshot.findMany({
    where: { provider: "neon-access", projectId: { in: eligible.map((p) => p.projectId) } },
    select: { projectId: true, fetchedAt: true },
  });
  const at = new Map(last.map((s) => [s.projectId, s.fetchedAt.getTime()]));
  const batch = [...eligible].sort((a, b) => (at.get(a.projectId) ?? 0) - (at.get(b.projectId) ?? 0)).slice(0, limit);
  const cache: NeonOrgCache = new Map();
  let changes = 0;
  for (const p of batch) {
    try {
      const r = await syncProjectNeonAccess({ id: p.projectId, neonOrgId: p.neonOrgId!, neonProjectIds: p.neonProjectIds }, cache);
      await writeSnapshot(p.projectId, "neon-access", r.payload satisfies NeonAccessPayload);
      changes += r.invited + r.granted + r.revoked;
    } catch (err) {
      logError("infra.neon.access", err, { projectId: p.projectId });
    }
  }
  return `${batch.length} synced, ${changes} changes`;
}

export async function refreshVaultSnapshot(): Promise<boolean> {
  if (!vaultwardenConfigured()) return false;
  await writeSnapshot(VAULT_ORG_SNAPSHOT, "vaultwarden", await getVaultInventory());
  return true;
}

// After a project's infra config is saved: copy another project's latest sweep
// of the same Neon org (so its databases show at once), then sweep this project
// in the background for its own usage. Never throws into the save.
export async function refreshProjectInfra(projectId: string): Promise<void> {
  const creds = await getProjectInfraCreds(projectId);
  if (!creds?.infraEnabled) return;
  if (creds.flyOrgSlug) await adoptOrgSnapshot(projectId, "fly", creds.flyOrgSlug).catch((err) => logError("infra.adopt-snapshot", err, { projectId, provider: "fly" }));
  if (creds.neonOrgId) await adoptOrgSnapshot(projectId, "neon", creds.neonOrgId).catch((err) => logError("infra.adopt-snapshot", err, { projectId, provider: "neon" }));
  void sweepProjects([creds], { now: new Date(), lastSuccessAt: null, settings: {} }).catch((err) =>
    console.error("infra refresh failed", projectId, err instanceof Error ? err.message : err),
  );
}

function snapshotOrg(provider: "fly" | "neon", payload: unknown): string | undefined {
  if (!payload) return undefined;
  return provider === "fly" ? (payload as FlyInventory).orgSlug : (payload as NeonInventory).orgId;
}

export async function adoptOrgSnapshot(
  projectId: string,
  provider: "fly" | "neon",
  org: string,
): Promise<boolean> {
  const snaps = await prisma.infraSnapshot.findMany({
    where: { provider },
    orderBy: { fetchedAt: "desc" },
    select: { projectId: true, payload: true },
  });
  const own = snaps.find((s) => s.projectId === projectId);
  if (snapshotOrg(provider, own?.payload) === org) return false;
  const donor = snaps.find((s) => s.projectId !== projectId && snapshotOrg(provider, s.payload) === org);
  if (!donor) return false;
  await writeSnapshot(projectId, provider, donor.payload);
  return true;
}

async function sweepProjects(projects: InfraProjectCreds[], ctx: JobContext): Promise<JobResult> {
  let providersSwept = 0;
  let usageCount = 0;
  const flyInventories = new Map<string, Promise<FlyInventory>>();
  const flyUsage = new Map<string, Promise<FlyOrgUsage>>();
  const neonInventories = new Map<string, Promise<NeonInventory>>();
  const neonUsage = new Map<string, Promise<NeonOrgUsage>>();
  const once = <T,>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>) => {
    if (!cache.has(key)) cache.set(key, load());
    return cache.get(key)!;
  };

  for (const p of projects) {
    // ── Fly ──
    if (p.flyOrgSlug && p.flyReadToken) {
      const token = p.flyReadToken;
      const org = p.flyOrgSlug;
      try {
        const inv = await once(flyInventories, org, () => getFlyInventory(token, org));
        await writeSnapshot(p.projectId, "fly", inv);
        await prisma.infraSnapshot.deleteMany({ where: { projectId: p.projectId, provider: "fly-error" } });
        providersSwept++;
        const usage = await once(flyUsage, org, () => loadFlyOrgUsage(token, org, ctx));
        const linked = new Set(projectFlyApps(p, inv));
        for (const r of flyUsageRows(usage, ctx.now).filter((r) => linked.has(r.scopeId))) {
          await upsertUsage(p.projectId, r);
          usageCount++;
        }
      } catch (err) {
        console.error(
          "infra-snapshot fly sweep failed",
          p.projectId,
          err instanceof Error ? err.message : err,
        );
        if (err instanceof FlyApiError && (err.status === 401 || err.status === 403)) {
          const payload: FlyErrorPayload = { status: err.status, at: ctx.now.toISOString() };
          await writeSnapshot(p.projectId, "fly-error", payload).catch((e) => logError("infra.fly-error.write", e));
        }
      }
    }

    // ── Neon ──
    if (p.neonOrgId && neonConfigured()) {
      try {
        const orgId = p.neonOrgId;
        const inv = await once(neonInventories, orgId, () => getNeonInventory(orgId));
        await writeSnapshot(p.projectId, "neon", inv);
        providersSwept++;
        const usage = await once(neonUsage, orgId, () => loadNeonOrgUsage(orgId, inv, ctx));
        for (const r of neonUsageRows(usage, inv, new Set(p.neonProjectIds))) {
          await upsertUsage(p.projectId, r);
          usageCount++;
        }
      } catch (err) {
        console.error(
          "infra-snapshot neon sweep failed",
          p.projectId,
          err instanceof Error ? err.message : err,
        );
      }
    }
  }

  return {
    items: providersSwept,
    note: `${projects.length} projects · ${usageCount} usage samples`,
  };
}
