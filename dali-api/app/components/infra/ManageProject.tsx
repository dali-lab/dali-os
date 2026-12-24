import { useState, type ReactNode } from "react";
import { ExternalLink, Gauge, Play, Plus, RotateCw, Save, SlidersHorizontal, Square, Trash2, X } from "lucide-react";
import { Pill, type Tone } from "~/admin/components/console-ui";
import { useOsChrome } from "~/components/os-chrome";
import { Tooltip } from "~/components/ui/floating";
import { TextInput } from "~/components/ui/TextInput";
import { useDialog } from "~/components/ui/dialog";
import { cn } from "~/lib/cn";
import { buttonClasses } from "~/components/ui/Button";
import type { ProjectFleet } from "~/lib/infra/dashboard.server";
import type { FlyApp, FlyMachine, NeonProject, NeonEndpoint } from "~/lib/infra/types";
import {
  ColWidths,
  consoleUrl,
  ExternalIconLink,
  fmtBytes,
  fmtHours,
  fmtUsd,
  INFRA_COLS,
  NeonBranchUsageTable,
  NeonCostLine,
  plural,
  volumeSummary,
} from "./format";
import { useInfraAction } from "./useInfraAction";

export type ManageContext = { isAdmin: boolean; protectedFly: string[]; protectedNeon: string[] };

type InfraApi = { post: (body: Record<string, unknown>, message: string) => void; busy: boolean };

const PAST = { start: "Started", stop: "Stopped", restart: "Restarted", suspend: "Suspended" } as const;

export function stateTone(state: string): Tone {
  if (state === "started" || state === "active") return "ok";
  if (state === "idle" || state === "stopped" || state === "suspended") return "idle";
  return "warn";
}

/** Machine, database and limit controls for one project, shown when its row opens. */
export function ManageProject({ project: p, data }: { project: ProjectFleet; data: ManageContext }) {
  const { run, busy } = useInfraAction();
  const infra: InfraApi = { post: (body, message) => void run(body, message), busy };
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-4 text-sm">
        {p.flyOrgSlug && (
          <a href={`https://fly.io/dashboard/${p.flyOrgSlug}/billing`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-os-accent-ink hover:text-os-accent-hover">
            Fly billing <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
        {p.neonOrgId && (
          <a href={consoleUrl.neonOrg(p.neonOrgId)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-os-accent-ink hover:text-os-accent-hover">
            Neon billing <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
        <NeonCostLine plan={p.neonPlan} cost={p.neonCost} />
      </div>
      <FlySection project={p} data={data} infra={infra} />
      <NeonSection project={p} data={data} infra={infra} />
    </div>
  );
}

// ── Fly ───────────────────────────────────────────────────────────────────────

const FLY_PRESETS: { label: string; value: string }[] = [
  { label: "shared 1x · 256 MB", value: "shared|1|256" },
  { label: "shared 1x · 512 MB", value: "shared|1|512" },
  { label: "shared 2x · 1 GB", value: "shared|2|1024" },
  { label: "shared 4x · 2 GB", value: "shared|4|2048" },
  { label: "shared 8x · 4 GB", value: "shared|8|4096" },
  { label: "performance 1x · 2 GB", value: "performance|1|2048" },
  { label: "performance 2x · 4 GB", value: "performance|2|4096" },
  { label: "performance 4x · 8 GB", value: "performance|4|8192" },
];

const subTable = {
  wrap: "overflow-x-auto rounded-os-item border border-border",
  th: "whitespace-nowrap px-4 py-2.5 text-left text-xs font-semibold text-os-muted",
  td: "px-4 py-2.5 text-sm",
  row: "border-t border-border",
};

function FlySection({ project: p, data, infra }: { project: ProjectFleet; data: ManageContext; infra: InfraApi }) {
  const dialog = useDialog();
  const apps = p.fly?.apps ?? [];
  if (!p.flyOrgSlug) return null;
  if (apps.length === 0) {
    return <p className="text-sm text-os-muted">Fly: no apps (or no read token, or not swept yet).</p>;
  }
  const canWrite = p.hasFlyWriteToken;

  async function machine(app: FlyApp, m: FlyMachine, kind: "start" | "stop" | "restart" | "suspend") {
    const halts = kind === "stop" || kind === "suspend";
    if (
      !(await dialog.confirm({
        title: `${kind[0]!.toUpperCase()}${kind.slice(1)} ${m.name || m.id}?`,
        description: halts ? "Anything served by this machine goes down until it starts again." : undefined,
        confirmLabel: kind,
        tone: halts ? "destructive" : "default",
      }))
    )
      return;
    infra.post({ intent: "fly.machine", projectId: p.projectId, app: app.name, machineId: m.id, kind }, `${PAST[kind]} machine ${m.name || m.id}`);
  }

  async function scale(app: FlyApp, m: FlyMachine) {
    const current = `${m.cpuKind}|${m.cpus}|${m.memoryMb}`;
    const currentLabel = FLY_PRESETS.find((x) => x.value === current)?.label ?? `${m.cpuKind} ${m.cpus}x · ${fmtBytes(m.memoryMb * 1024 * 1024)}`;
    const choice = await dialog.choice({
      title: `Resize machine ${m.name || m.id}`,
      description: (
        <>
          App <span className="font-mono text-foreground">{app.name}</span> · now{" "}
          <span className="font-medium text-foreground">{currentLabel}</span>. The machine reboots into the new size
          (brief downtime).
        </>
      ),
      options: FLY_PRESETS.map((x) => ({ value: x.value, label: x.label })),
      selected: current,
    });
    if (!choice) return;
    const [cpuKind, cpus, memoryMb] = choice.split("|");
    infra.post(
      { intent: "fly.scale", projectId: p.projectId, app: app.name, machineId: m.id, cpuKind, cpus: Number(cpus), memoryMb: Number(memoryMb) },
      `Resized machine ${m.name || m.id}`,
    );
  }

  async function destroy(app: FlyApp, target: "machine" | "app", m?: FlyMachine) {
    const name = target === "app" ? app.name : m?.name || m?.id || "";
    const typed = await dialog.prompt({
      title: `Destroy ${target} "${name}"?`,
      tone: "destructive",
      description: "This is irreversible.",
      label: `Type "${name}" to confirm`,
      confirmLabel: "Destroy",
      validate: (v) => (v.trim() === name ? null : "Names don't match"),
    });
    if (typed === null) return;
    infra.post(
      { intent: "fly.destroy", projectId: p.projectId, target, app: app.name, ...(m ? { machineId: m.id } : {}) },
      `Destroyed ${target} ${name}`,
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-xs font-semibold text-os-muted">Fly</h3>
      {apps.map((app) => {
        const isProtected = data.protectedFly.includes(app.name);
        return (
          <div key={app.name} className={subTable.wrap}>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <span className="flex items-center gap-2">
                <span className="font-mono text-sm font-medium text-foreground">{app.name}</span>
                <ExternalIconLink href={consoleUrl.flyApp(app.name)} label="Open in Fly" />
                {isProtected && <Pill>Protected</Pill>}
              </span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {app.status && <Pill tone={app.status === "deployed" ? "ok" : "idle"}>{app.status}</Pill>}
                {plural(app.machines.length, "machine")} · {volumeSummary(app.volumes)}
                {data.isAdmin && canWrite && !isProtected && (
                  <IconAction label="Destroy app" danger disabled={infra.busy} onClick={() => destroy(app, "app")}>
                    <Trash2 className="h-4 w-4" />
                  </IconAction>
                )}
              </span>
            </div>
            {app.machines.length > 0 && (
              <table className="w-full min-w-[640px] table-fixed">
                <ColWidths widths={INFRA_COLS.flyConsole} />
                <thead>
                  <tr className={subTable.row}>
                    <th className={subTable.th}>Machine</th>
                    <th className={subTable.th}>Size</th>
                    <th className={subTable.th}>Region</th>
                    <th className={subTable.th}>State</th>
                    <th className={subTable.th} />
                  </tr>
                </thead>
                <tbody>
                  {app.machines.map((m) => (
                    <tr key={m.id} className={subTable.row}>
                      <td className={cn(subTable.td, "font-mono text-sm text-foreground")}>
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate">{m.name || m.id}</span>
                          <ExternalIconLink href={consoleUrl.flyMachine(app.name, m.id)} label="Open machine in Fly" />
                        </span>
                      </td>
                      <td className={cn(subTable.td, "text-muted-foreground")}>
                        {m.cpuKind} {m.cpus}x · {fmtBytes(m.memoryMb * 1024 * 1024)}
                      </td>
                      <td className={cn(subTable.td, "font-mono text-xs uppercase text-muted-foreground")}>{m.region}</td>
                      <td className={subTable.td}>
                        <Pill tone={stateTone(m.state)}>{m.state}</Pill>
                      </td>
                      <td className={cn(subTable.td, "text-right")}>
                        {canWrite ? (
                          <div className="inline-flex justify-end gap-0.5">
                            {m.state === "started" ? (
                              <IconAction label="Stop" disabled={infra.busy} onClick={() => machine(app, m, "stop")}>
                                <Square className="h-4 w-4" />
                              </IconAction>
                            ) : (
                              <IconAction label="Start" disabled={infra.busy} onClick={() => machine(app, m, "start")}>
                                <Play className="h-4 w-4" />
                              </IconAction>
                            )}
                            <IconAction label="Restart" disabled={infra.busy} onClick={() => machine(app, m, "restart")}>
                              <RotateCw className="h-4 w-4" />
                            </IconAction>
                            <IconAction label="Resize" disabled={infra.busy} onClick={() => scale(app, m)}>
                              <Gauge className="h-4 w-4" />
                            </IconAction>
                            {data.isAdmin && !isProtected && (
                              <IconAction label="Destroy machine" danger disabled={infra.busy} onClick={() => destroy(app, "machine", m)}>
                                <Trash2 className="h-4 w-4" />
                              </IconAction>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-os-muted">Read only</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Neon ──────────────────────────────────────────────────────────────────────

function NeonSection({ project: p, data, infra }: { project: ProjectFleet; data: ManageContext; infra: InfraApi }) {
  const dialog = useDialog();
  if (!p.neonOrgId) return null;
  const projects = p.neon?.projects ?? [];

  async function createProject() {
    const name = await dialog.prompt({
      title: "Create a new Neon project",
      label: "Project name",
      confirmLabel: "Create",
      validate: (v) => (v.trim().length >= 1 ? null : "Name required"),
    });
    if (name === null) return;
    infra.post({ intent: "neon.project.create", projectId: p.projectId, name: name.trim() }, `Created the Neon project ${name.trim()}`);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold text-os-muted">Neon</h3>
        {data.isAdmin && (
          <button type="button" disabled={infra.busy} onClick={createProject} className={cn(buttonClasses("secondary"), "disabled:opacity-50")}>
            <Plus className="h-4 w-4" /> New project
          </button>
        )}
      </div>
      {projects.length === 0 ? (
        <p className="text-sm text-os-muted">
          {p.neonProjectIds.length === 0
            ? "No Neon databases linked. Pick them in the project's Infrastructure section."
            : "No projects (or not swept yet)."}
        </p>
      ) : (
        projects.map((np) => <NeonProjectCard key={np.id} project={p} np={np} data={data} infra={infra} />)
      )}
    </div>
  );
}

function NeonProjectCard({ project: p, np, data, infra }: { project: ProjectFleet; np: NeonProject; data: ManageContext; infra: InfraApi }) {
  const dialog = useDialog();
  const [showQuota, setShowQuota] = useState(false);
  const isProtected = data.protectedNeon.includes(np.id);
  const canManage = data.isAdmin && !isProtected;
  const branches = np.branches.filter((b) => !b.default);

  async function endpoint(e: NeonEndpoint, kind: "suspend" | "restart" | "start") {
    const halts = kind === "suspend";
    if (
      !(await dialog.confirm({
        title: `${kind[0]!.toUpperCase()}${kind.slice(1)} compute ${e.id}?`,
        description: halts ? "Queries against this endpoint fail until it starts again." : undefined,
        confirmLabel: kind,
        tone: halts ? "destructive" : "default",
      }))
    )
      return;
    infra.post({ intent: "neon.endpoint", projectId: p.projectId, neonProjectId: np.id, endpointId: e.id, kind }, `${PAST[kind]} compute ${e.id}`);
  }

  async function deleteBranch(branchId: string, name: string) {
    const typed = await dialog.prompt({
      title: `Delete branch "${name}"?`,
      description: "This is irreversible.",
      tone: "destructive",
      label: `Type "${name}" to confirm`,
      confirmLabel: "Delete",
      validate: (v) => (v.trim() === name ? null : "Names don't match"),
    });
    if (typed === null) return;
    infra.post({ intent: "neon.branch.delete", projectId: p.projectId, neonProjectId: np.id, branchId }, `Deleted branch ${name}`);
  }

  async function deleteProject() {
    const typed = await dialog.prompt({
      title: `Delete project "${np.name}"?`,
      description: "This destroys the database and all branches. Irreversible.",
      tone: "destructive",
      label: `Type "${np.name}" to confirm`,
      confirmLabel: "Delete project",
      validate: (v) => (v.trim() === np.name ? null : "Names don't match"),
    });
    if (typed === null) return;
    infra.post({ intent: "neon.project.delete", projectId: p.projectId, neonProjectId: np.id }, `Deleted the Neon project ${np.name}`);
  }

  return (
    <div className={subTable.wrap}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <span className="flex items-center gap-2">
          <span className="font-mono text-sm font-medium text-foreground">{np.name}</span>
          <ExternalIconLink href={consoleUrl.neonProject(np.id)} label="Open in Neon" />
          {isProtected && <Pill>Protected</Pill>}
        </span>
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          {np.regionId} · pg{np.pgVersion ?? "?"} · {plural(np.branches.length, "branch", "branches")}
          {p.neonCost?.byProject[np.id] != null && ` · est. ${fmtUsd(p.neonCost.byProject[np.id])} this month`}
          {canManage && (
            <IconAction
              label={showQuota ? "Hide limits" : "Set limits"}
              active={showQuota}
              disabled={infra.busy}
              onClick={() => setShowQuota((v) => !v)}
            >
              <SlidersHorizontal className="h-4 w-4" />
            </IconAction>
          )}
          {canManage && (
            <IconAction label="Delete project" danger disabled={infra.busy} onClick={deleteProject}>
              <Trash2 className="h-4 w-4" />
            </IconAction>
          )}
        </span>
      </div>

      <table className="w-full min-w-[640px] table-fixed">
        <ColWidths widths={INFRA_COLS.neonConsole} />
        <thead>
          <tr className={subTable.row}>
            <th className={subTable.th}>Compute</th>
            <th className={subTable.th}>Autoscale</th>
            <th className={subTable.th}>Scale to zero</th>
            <th className={subTable.th}>State</th>
            <th className={subTable.th} />
          </tr>
        </thead>
        <tbody>
          {np.endpoints.map((e) => (
            <EndpointRow key={e.id} project={p} np={np} e={e} infra={infra} endpointAction={endpoint} />
          ))}
        </tbody>
      </table>

      {(p.neonBranchUsage[np.id]?.length ?? 0) > 0 && (
        <div className={subTable.row}>
          <NeonBranchUsageTable rows={p.neonBranchUsage[np.id]} />
        </div>
      )}

      <div className={cn(subTable.row, "px-4 py-2.5")}>
        <QuotaSummary np={np} />
      </div>

      {showQuota && canManage && (
        <QuotaEditor project={p} np={np} infra={infra} onClose={() => setShowQuota(false)} />
      )}

      {branches.length > 0 && (
        <div className={cn(subTable.row, "flex flex-col gap-2 px-4 py-2.5")}>
          <p className="text-xs font-semibold text-os-muted">Branches</p>
          <div className="flex flex-wrap gap-1.5">
            {branches.map((b) => (
              <span
                key={b.id}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border border-border py-0.5 text-xs text-foreground",
                  canManage ? "pl-2.5 pr-1" : "px-2.5",
                )}
              >
                {b.name}
                {canManage && (
                  <Tooltip content="Delete branch">
                    <button
                      type="button"
                      disabled={infra.busy}
                      onClick={() => deleteBranch(b.id, b.name)}
                      aria-label={`Delete branch ${b.name}`}
                      className="rounded-full p-0.5 text-os-muted transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Tooltip>
                )}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function EndpointRow({ project: p, np, e, infra, endpointAction }: { project: ProjectFleet; np: NeonProject; e: NeonEndpoint; infra: InfraApi; endpointAction: (e: NeonEndpoint, kind: "suspend" | "restart" | "start") => void }) {
  const [minCu, setMinCu] = useState(String(e.autoscalingMinCu ?? ""));
  const [maxCu, setMaxCu] = useState(String(e.autoscalingMaxCu ?? ""));
  const [timeout, setTimeoutS] = useState(String(e.suspendTimeoutSeconds ?? ""));
  const dirty =
    Number(minCu) !== (e.autoscalingMinCu ?? NaN) ||
    Number(maxCu) !== (e.autoscalingMaxCu ?? NaN) ||
    Number(timeout) !== (e.suspendTimeoutSeconds ?? NaN);

  function saveAutoscale() {
    infra.post(
      {
        intent: "neon.autoscale",
        projectId: p.projectId,
        neonProjectId: np.id,
        endpointId: e.id,
        ...(minCu ? { minCu: Number(minCu) } : {}),
        ...(maxCu ? { maxCu: Number(maxCu) } : {}),
        ...(timeout ? { suspendTimeoutSeconds: Number(timeout) } : {}),
      },
      `Saved the autoscaling for compute ${e.id}`,
    );
  }

  return (
    <tr className={subTable.row}>
      <td className={cn(subTable.td, "truncate font-mono text-sm text-foreground")}>
        {e.id}
        <span className="ml-1.5 font-sans text-xs text-os-muted">{e.type}</span>
      </td>
      <td className={subTable.td}>
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <NumInput value={minCu} onChange={setMinCu} label={`${e.id} minimum CU`} />
          to
          <NumInput value={maxCu} onChange={setMaxCu} label={`${e.id} maximum CU`} /> CU
        </span>
      </td>
      <td className={subTable.td}>
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <NumInput value={timeout} onChange={setTimeoutS} width="w-16" label={`${e.id} suspend timeout in seconds`} /> s
        </span>
      </td>
      <td className={subTable.td}>
        <Pill tone={stateTone(e.currentState)}>{e.currentState}</Pill>
      </td>
      <td className={cn(subTable.td, "text-right")}>
        <div className="inline-flex justify-end gap-0.5">
          {dirty && (
            <IconAction label="Save autoscale" active disabled={infra.busy} onClick={saveAutoscale}>
              <Save className="h-4 w-4" />
            </IconAction>
          )}
          {e.currentState === "idle" ? (
            <IconAction label="Start" disabled={infra.busy} onClick={() => endpointAction(e, "start")}>
              <Play className="h-4 w-4" />
            </IconAction>
          ) : (
            <IconAction label="Suspend" disabled={infra.busy} onClick={() => endpointAction(e, "suspend")}>
              <Square className="h-4 w-4" />
            </IconAction>
          )}
          <IconAction label="Restart" disabled={infra.busy} onClick={() => endpointAction(e, "restart")}>
            <RotateCw className="h-4 w-4" />
          </IconAction>
        </div>
      </td>
    </tr>
  );
}

function QuotaSummary({ np }: { np: NeonProject }) {
  const q = np.quota;
  const parts: string[] = [];
  if (q.computeTimeSeconds) parts.push(`compute ${fmtHours(q.computeTimeSeconds)}`);
  if (q.activeTimeSeconds) parts.push(`active ${fmtHours(q.activeTimeSeconds)}`);
  if (q.writtenDataBytes) parts.push(`written ${fmtBytes(q.writtenDataBytes)}`);
  if (q.dataTransferBytes) parts.push(`egress ${fmtBytes(q.dataTransferBytes)}`);
  if (q.logicalSizeBytes) parts.push(`size ${fmtBytes(q.logicalSizeBytes)}`);
  return <span className="text-xs text-muted-foreground">Limits: {parts.length ? parts.join(" · ") : "none (unlimited)"}</span>;
}

function QuotaEditor({ project: p, np, infra, onClose }: { project: ProjectFleet; np: NeonProject; infra: InfraApi; onClose: () => void }) {
  const dialog = useDialog();
    const [computeHours, setComputeHours] = useState(np.quota.computeTimeSeconds ? String(np.quota.computeTimeSeconds / 3600) : "");
  const [transferGb, setTransferGb] = useState(np.quota.dataTransferBytes ? String(np.quota.dataTransferBytes / 1e9) : "");
  const [sizeGb, setSizeGb] = useState(np.quota.logicalSizeBytes ? String(np.quota.logicalSizeBytes / 1e9) : "");

  async function save() {
    const ok = await dialog.confirm({
      title: "Set project limits?",
      tone: "destructive",
      confirmLabel: "Set limits",
      description:
        "When a usage limit is hit, Neon suspends this project's compute until the quota period resets. A normal connection will NOT wake it. Set 0 to leave unlimited.",
    });
    if (!ok) return;
    const quota: Record<string, number> = {};
    if (computeHours !== "") quota.compute_time_seconds = Math.round(Number(computeHours) * 3600);
    if (transferGb !== "") quota.data_transfer_bytes = Math.round(Number(transferGb) * 1e9);
    if (sizeGb !== "") quota.logical_size_bytes = Math.round(Number(sizeGb) * 1e9);
    if (Object.keys(quota).length === 0) return;
    infra.post({ intent: "neon.quota", projectId: p.projectId, neonProjectId: np.id, quota }, `Saved the limits for ${np.name}`);
    onClose();
  }

  const field = "flex flex-col gap-1 text-xs text-muted-foreground";
  return (
    <div className={cn(subTable.row, "flex flex-wrap items-end gap-4 bg-os-amber/5 px-4 py-3")}>
      <label className={field}>
        Compute (h/mo)
        <NumInput value={computeHours} onChange={setComputeHours} width="w-20" />
      </label>
      <label className={field}>
        Egress (GB/mo)
        <NumInput value={transferGb} onChange={setTransferGb} width="w-20" />
      </label>
      <label className={field}>
        Branch size (GB)
        <NumInput value={sizeGb} onChange={setSizeGb} width="w-20" />
      </label>
      <button type="button" disabled={infra.busy} onClick={save} className={buttonClasses("primary")}>
        Save limits
      </button>
      <span className="text-xs text-os-muted">0 or blank means unlimited</span>
    </div>
  );
}

// ── Small shared bits ─────────────────────────────────────────────────────────

function IconAction({
  label,
  children,
  onClick,
  disabled,
  danger,
  active,
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  active?: boolean;
}) {
  const { iconBtn } = useOsChrome();
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          iconBtn,
          "disabled:opacity-50",
          danger && "hover:bg-destructive/10 hover:text-destructive",
          active && "bg-os-accent-ink/15 text-os-accent-ink",
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

function NumInput({
  value,
  onChange,
  width = "w-14",
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  width?: string;
  label?: string;
}) {
  return (
    <TextInput
      size="sm"
      align="right"
      type="number"
      value={value}
      aria-label={label}
      onChange={(e) => onChange(e.target.value)}
      className={width}
    />
  );
}
