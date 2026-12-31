// Fly.io Machines REST API adapter (https://api.machines.dev/v1) — reads + write
// actions. Org enumeration is avoided entirely: we list apps per registered org
// slug, so the unstable GraphQL API is never used. Auth: `Authorization: Bearer
// <token>` with org-scoped tokens passed in by callers (decrypted from
// InfraProject). Never reads tokens from env; never logs them.

import type { FlyApp, FlyInventory, FlyMachine, FlyVolume } from "./types";

const FLY_API = "https://api.machines.dev/v1";
const FLY_PROM = "https://api.fly.io/prometheus";
const FLY_GRAPHQL = "https://api.fly.io/graphql";

export class FlyApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "FlyApiError";
    this.status = status;
  }
}

async function flyFetch(token: string, path: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(`${FLY_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new FlyApiError(res.status, `Fly API ${res.status} on ${path}: ${body.slice(0, 300)}`);
  }
  if (res.status === 204) return null;
  return res.json().catch(() => null);
}

// ── Reads ────────────────────────────────────────────────────────────────────

type RawMachine = {
  id?: string;
  name?: string;
  state?: string;
  region?: string;
  created_at?: string;
  checks?: { name?: string; status?: string }[];
  events?: { timestamp?: number }[];
  config?: {
    guest?: { cpu_kind?: string; cpus?: number; memory_mb?: number };
    services?: { autostop?: boolean | string }[];
  };
};

function autostops(m: RawMachine): boolean {
  return (m.config?.services ?? []).some((s) => s.autostop === true || s.autostop === "stop" || s.autostop === "suspend");
}

function latestEventAt(m: RawMachine): string | null {
  const stamps = (m.events ?? []).map((e) => e.timestamp).filter((t): t is number => typeof t === "number" && t > 0);
  return stamps.length ? new Date(Math.max(...stamps)).toISOString() : null;
}

function normalizeMachine(appName: string, m: RawMachine): FlyMachine {
  const g = m.config?.guest ?? {};
  return {
    id: m.id ?? "",
    name: m.name ?? "",
    appName,
    state: m.state ?? "unknown",
    region: m.region ?? "",
    cpuKind: g.cpu_kind ?? "",
    cpus: g.cpus ?? 0,
    memoryMb: g.memory_mb ?? 0,
    createdAt: m.created_at ?? null,
    checks: (m.checks ?? []).map((c) => ({ name: c.name ?? "", status: c.status ?? "" })),
    autostop: autostops(m),
    lastEventAt: latestEventAt(m),
  };
}

export async function listMachines(token: string, appName: string): Promise<FlyMachine[]> {
  const raw = (await flyFetch(
    token,
    `/apps/${encodeURIComponent(appName)}/machines`,
  )) as RawMachine[] | null;
  return (raw ?? []).map((m) => normalizeMachine(appName, m));
}

type RawVolume = {
  id?: string;
  name?: string;
  region?: string;
  size_gb?: number;
  state?: string;
  attached_machine_id?: string | null;
};

export async function listVolumes(token: string, appName: string): Promise<FlyVolume[]> {
  const raw = (await flyFetch(
    token,
    `/apps/${encodeURIComponent(appName)}/volumes`,
  )) as RawVolume[] | null;
  return (raw ?? []).map((v) => ({
    id: v.id ?? "",
    name: v.name ?? "",
    appName,
    region: v.region ?? "",
    sizeGb: v.size_gb ?? 0,
    state: v.state ?? "",
    attachedMachineId: v.attached_machine_id ?? null,
  }));
}

type RawApp = { id?: string; name?: string; status?: string; machine_count?: number };

export async function listApps(token: string, orgSlug: string): Promise<RawApp[]> {
  const res = (await flyFetch(
    token,
    `/apps?org_slug=${encodeURIComponent(orgSlug)}`,
  )) as { apps?: RawApp[] } | null;
  return res?.apps ?? [];
}

function emptyOnFailure<T>(what: string, appName: string): (err: unknown) => T[] {
  return (err) => {
    console.error(`infra fly ${what} read failed`, appName, err instanceof Error ? err.message : err);
    return [];
  };
}

export async function getFlyInventory(token: string, orgSlug: string): Promise<FlyInventory> {
  const apps = await listApps(token, orgSlug);
  const detailed: FlyApp[] = [];
  for (const a of apps) {
    const name = a.name ?? "";
    if (!name) continue;
    const [machines, volumes] = await Promise.all([
      listMachines(token, name).catch(emptyOnFailure<FlyMachine>("machines", name)),
      listVolumes(token, name).catch(emptyOnFailure<FlyVolume>("volumes", name)),
    ]);
    detailed.push({
      id: a.id ?? name,
      name,
      status: a.status ?? null,
      machineCount: a.machine_count ?? machines.length,
      machines,
      volumes,
    });
  }
  const memberEmails = await getFlyOrgMemberEmails(token, orgSlug).catch((err) => {
    console.error("infra fly members read failed", orgSlug, err instanceof Error ? err.message : err);
    return null;
  });
  return { orgSlug, apps: detailed, memberEmails };
}

// Undocumented GraphQL (what flyctl uses); callers treat a failure as "unknown".
export async function getFlyOrgMemberEmails(token: string, orgSlug: string): Promise<string[]> {
  const res = await fetch(FLY_GRAPHQL, {
    method: "POST",
    headers: { Authorization: flyPromAuth(token), "Content-Type": "application/json" },
    body: JSON.stringify({
      query: "query($slug: String!) { organization(slug: $slug) { members { edges { node { email } } } } }",
      variables: { slug: orgSlug },
    }),
  });
  if (!res.ok) throw new FlyApiError(res.status, `Fly GraphQL ${res.status}`);
  const json = (await res.json()) as {
    data?: { organization?: { members?: { edges?: { node?: { email?: string } }[] } } };
    errors?: unknown[];
  };
  const edges = json.data?.organization?.members?.edges;
  if (!edges) throw new FlyApiError(502, "Fly GraphQL returned no members");
  return edges.flatMap((e) => (e.node?.email ? [e.node.email.trim().toLowerCase()] : []));
}

// Best-effort resource-usage read from Fly's Prometheus endpoint: per-app
// egress bytes over the last 24h. Callers swallow failures — usage sparklines
// degrade gracefully when Prometheus is unavailable or the token lacks access.
export async function getFlyEgressByApp(
  token: string,
  orgSlug: string,
): Promise<{ appName: string; egressBytes: number }[]> {
  const rows = await flyPromByApp(token, orgSlug, `sum by (app) (increase(fly_edge_data_out[24h]))`);
  return rows.map((r) => ({ appName: r.appName, egressBytes: r.value }));
}

// Prometheus rejects `Bearer` with a 401 and only accepts the `FlyV1` scheme,
// which `fly tokens create` prints as part of the token.
export function flyPromAuth(token: string): string {
  return `FlyV1 ${token.trim().replace(/^(FlyV1|Bearer)\s+/i, "")}`;
}

type PromVector = { data?: { result?: { metric?: { app?: string }; value?: [number, string] }[] } };

async function flyPromByApp(
  token: string,
  orgSlug: string,
  query: string,
  time?: Date,
): Promise<{ appName: string; value: number }[]> {
  const url =
    `${FLY_PROM}/${encodeURIComponent(orgSlug)}/api/v1/query?query=${encodeURIComponent(query)}` +
    (time ? `&time=${Math.floor(time.getTime() / 1000)}` : "");
  const res = await fetch(url, { headers: { Authorization: flyPromAuth(token) } });
  if (!res.ok) throw new FlyApiError(res.status, `Fly Prometheus ${res.status}`);
  const json = (await res.json()) as PromVector;
  return (json.data?.result ?? [])
    .map((r) => ({ appName: r.metric?.app ?? "", value: Number(r.value?.[1] ?? 0) }))
    .filter((r) => r.appName);
}

// Started-machine hours per app over the last 24h, which is what Fly bills by
// the second. fly_instance_up only exists while a machine runs, so counting
// one-minute steps where it reads 1 gives minutes running.
export async function getFlyMachineHoursByApp(
  token: string,
  orgSlug: string,
): Promise<{ appName: string; machineHours: number }[]> {
  const rows = await flyPromByApp(token, orgSlug, `sum by (app) (sum_over_time((fly_instance_up == bool 1)[24h:1m])) / 60`);
  return rows.map((r) => ({ appName: r.appName, machineHours: r.value }));
}

const CPU_BUSY = 'mode!~"idle|iowait|steal"';

// Per-app totals for one UTC day, or the part of today so far. Fly keeps about
// 12 days of metrics, so the sweep stores these to keep a longer history.
export const FLY_DAILY_QUERIES = {
  requests: (w: string) => `sum by (app) (increase(fly_edge_http_responses_count[${w}]))`,
  errors_5xx: (w: string) => `sum by (app) (increase(fly_edge_http_responses_count{status=~"5.."}[${w}]))`,
  p95_ms: (w: string) =>
    `histogram_quantile(0.95, sum by (app, le) (rate(fly_app_http_response_time_seconds_bucket[${w}]))) * 1000`,
  memory_peak_bytes: (w: string) =>
    `max by (app) (max_over_time((fly_instance_memory_mem_total - fly_instance_memory_mem_available)[${w}:5m]))`,
  memory_total_bytes: (w: string) => `max by (app) (max_over_time(fly_instance_memory_mem_total[${w}:5m]))`,
  machine_hours: (w: string) => `sum by (app) (sum_over_time((fly_instance_up == bool 1)[${w}:1m])) / 60`,
  // Cores in use per running machine. fly_instance_cpu counts centiseconds.
  cpu_avg_cores: (w: string) =>
    `sum by (app) (increase(fly_instance_cpu{${CPU_BUSY}}[${w}])) / 100 / (sum by (app) (sum_over_time((fly_instance_up == bool 1)[${w}:1m])) * 60)`,
  cpu_peak_cores: (w: string) =>
    `max by (app) (max_over_time((sum by (app, instance) (rate(fly_instance_cpu{${CPU_BUSY}}[5m])) / 100)[${w}:5m]))`,
} as const;

export type FlyDailyMetric = keyof typeof FLY_DAILY_QUERIES;
const COUNTED: FlyDailyMetric[] = ["requests", "errors_5xx"];

export async function getFlyDayByApp(
  token: string,
  orgSlug: string,
  dayStart: Date,
  now: Date,
): Promise<{ appName: string; metric: FlyDailyMetric; value: number }[]> {
  const end = new Date(Math.min(dayStart.getTime() + 86_400_000, now.getTime()));
  const seconds = Math.floor((end.getTime() - dayStart.getTime()) / 1000);
  if (seconds <= 0) return [];
  const metrics = Object.keys(FLY_DAILY_QUERIES) as FlyDailyMetric[];
  const results = await Promise.all(
    metrics.map((metric) => flyPromByApp(token, orgSlug, FLY_DAILY_QUERIES[metric](`${seconds}s`), end)),
  );
  return results.flatMap((rows, i) =>
    rows
      // A quantile over no requests comes back NaN.
      .filter((r) => Number.isFinite(r.value))
      .map((r) => ({
        appName: r.appName,
        metric: metrics[i],
        value: COUNTED.includes(metrics[i]) ? Math.round(r.value) : r.value,
      })),
  );
}

// ── Writes ───────────────────────────────────────────────────────────────────

export type FlyMachineActionKind = "start" | "stop" | "restart" | "suspend";

export async function machineAction(
  token: string,
  appName: string,
  machineId: string,
  kind: FlyMachineActionKind,
): Promise<void> {
  await flyFetch(
    token,
    `/apps/${encodeURIComponent(appName)}/machines/${encodeURIComponent(machineId)}/${kind}`,
    { method: "POST" },
  );
}

// Vertical scale: replace the machine's guest sizing. Fly reboots the machine
// into the new size (id preserved). The Machines update is a full config
// replace, so we read the current config and overlay only `guest`.
export async function scaleMachine(
  token: string,
  appName: string,
  machineId: string,
  guest: { cpu_kind: string; cpus: number; memory_mb: number },
): Promise<void> {
  const current = (await flyFetch(
    token,
    `/apps/${encodeURIComponent(appName)}/machines/${encodeURIComponent(machineId)}`,
  )) as { config?: Record<string, unknown> } | null;
  const config = { ...(current?.config ?? {}), guest };
  await flyFetch(
    token,
    `/apps/${encodeURIComponent(appName)}/machines/${encodeURIComponent(machineId)}`,
    { method: "POST", body: JSON.stringify({ config }) },
  );
}

export async function destroyMachine(
  token: string,
  appName: string,
  machineId: string,
): Promise<void> {
  await flyFetch(
    token,
    `/apps/${encodeURIComponent(appName)}/machines/${encodeURIComponent(machineId)}?force=true`,
    { method: "DELETE" },
  );
}

export async function destroyVolume(
  token: string,
  appName: string,
  volumeId: string,
): Promise<void> {
  await flyFetch(
    token,
    `/apps/${encodeURIComponent(appName)}/volumes/${encodeURIComponent(volumeId)}`,
    { method: "DELETE" },
  );
}

export async function createApp(
  token: string,
  orgSlug: string,
  appName: string,
  idempotencyKey?: string,
): Promise<void> {
  await flyFetch(token, `/apps`, {
    method: "POST",
    body: JSON.stringify({
      name: appName,
      org_slug: orgSlug,
      ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
    }),
  });
}

/** An app Fly lets this token see: `visible: false` means it exists but the token can't read it. */
export async function lookupApp(
  token: string,
  appName: string,
): Promise<{ exists: false } | { exists: true; visible: boolean; orgSlug: string | null }> {
  try {
    const app = (await flyFetch(token, `/apps/${encodeURIComponent(appName)}`)) as {
      organization?: { slug?: string };
    } | null;
    return { exists: true, visible: true, orgSlug: app?.organization?.slug ?? null };
  } catch (err) {
    if (err instanceof FlyApiError && err.status === 404) return { exists: false };
    if (err instanceof FlyApiError && err.status === 403) return { exists: true, visible: false, orgSlug: null };
    throw err;
  }
}

export async function allocateIp(token: string, appName: string, type: "shared_v4" | "v6"): Promise<void> {
  await flyFetch(token, `/apps/${encodeURIComponent(appName)}/ip_assignments`, {
    method: "POST",
    body: JSON.stringify({ type }),
  });
}

export async function setSecret(
  token: string,
  appName: string,
  name: string,
  value: string,
): Promise<number | null> {
  const res = (await flyFetch(
    token,
    `/apps/${encodeURIComponent(appName)}/secrets/${encodeURIComponent(name)}`,
    { method: "POST", body: JSON.stringify({ value }) },
  )) as { version?: number } | null;
  return typeof res?.version === "number" ? res.version : null;
}

export async function mintDeployToken(token: string, appName: string): Promise<string> {
  const res = (await flyFetch(token, `/apps/${encodeURIComponent(appName)}/deploy_token`, {
    method: "POST",
    body: JSON.stringify({}),
  })) as { token?: string } | string | null;
  const minted = typeof res === "string" ? res : res?.token;
  if (!minted) throw new FlyApiError(502, "Fly returned no deploy token");
  return minted;
}

export type PlaceholderMachine = {
  region: string;
  cpus: number;
  memoryMb: number;
  minSecretsVersion: number | null;
};

export const PLACEHOLDER_IMAGE = "flyio/hellofly:latest";
export const PLACEHOLDER_PORT = 8080;

export async function createPlaceholderMachine(token: string, appName: string, m: PlaceholderMachine): Promise<void> {
  await flyFetch(token, `/apps/${encodeURIComponent(appName)}/machines`, {
    method: "POST",
    body: JSON.stringify({
      region: m.region,
      ...(m.minSecretsVersion ? { min_secrets_version: m.minSecretsVersion } : {}),
      config: {
        image: PLACEHOLDER_IMAGE,
        guest: { cpu_kind: "shared", cpus: m.cpus, memory_mb: m.memoryMb },
        services: [
          {
            protocol: "tcp",
            internal_port: PLACEHOLDER_PORT,
            autostop: "stop",
            autostart: true,
            min_machines_running: 0,
            ports: [
              { port: 80, handlers: ["http"], force_https: true },
              { port: 443, handlers: ["http", "tls"] },
            ],
          },
        ],
      },
    }),
  });
}

export async function destroyApp(token: string, appName: string): Promise<void> {
  await flyFetch(token, `/apps/${encodeURIComponent(appName)}?force=true`, { method: "DELETE" });
}
