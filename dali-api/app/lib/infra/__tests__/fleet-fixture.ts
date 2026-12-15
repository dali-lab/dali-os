import type { ProjectFleet } from "../dashboard.server";
import type { FlyApp, FlyMachine, NeonBranch, NeonEndpoint, NeonProject } from "../types";

export const machine = (over: Partial<FlyMachine> = {}): FlyMachine => ({
  id: "m1",
  name: "m1",
  appName: "web",
  state: "started",
  region: "iad",
  cpuKind: "shared",
  cpus: 1,
  memoryMb: 1024,
  createdAt: "2026-10-01T00:00:00Z",
  checks: [],
  autostop: true,
  lastEventAt: null,
  ...over,
});

export const app = (name: string, machines: FlyMachine[] = [machine({ appName: name })]): FlyApp => ({
  id: name,
  name,
  status: "deployed",
  machineCount: machines.length,
  machines,
  volumes: [],
});

export const branch = (id: string, name: string, over: Partial<NeonBranch> = {}): NeonBranch => ({
  id,
  name,
  parentId: null,
  createdAt: null,
  default: false,
  logicalSizeBytes: null,
  ...over,
});

export const endpoint = (branchId: string, state: string, over: Partial<NeonEndpoint> = {}): NeonEndpoint => ({
  id: `ep-${branchId}`,
  branchId,
  type: "read_write",
  currentState: state,
  autoscalingMinCu: 0.25,
  autoscalingMaxCu: 8,
  suspendTimeoutSeconds: 300,
  lastActive: null,
  ...over,
});

export const neonProject = (over: Partial<NeonProject> = {}): NeonProject => ({
  id: "np-1",
  name: "Trails database",
  regionId: "aws-us-east-1",
  pgVersion: 16,
  createdAt: null,
  quota: { activeTimeSeconds: null, computeTimeSeconds: null, writtenDataBytes: null, dataTransferBytes: null, logicalSizeBytes: null },
  branches: [],
  endpoints: [],
  ...over,
});

export function fleet(over: Partial<ProjectFleet> = {}): ProjectFleet {
  return {
    projectId: "p1",
    name: "Trail conditions map",
    infraEnabled: true,
    configured: true,
    flyOrgSlug: null,
    flyAppNames: [],
    flyWholeOrg: true,
    neonOrgId: null,
    neonProjectIds: [],
    vaultwardenGroupId: null,
    vault: null,
    vaultOrgUrl: null,
    hasFlyReadToken: true,
    hasFlyWriteToken: true,
    hasFlyOrgToken: true,
    fly: null,
    neon: null,
    flyOrgApps: [],
    neonOrgProjects: [],
    neonPlan: "launch",
    neonCost: null,
    neonBranchUsage: {},
    flyFetchedAt: null,
    neonFetchedAt: null,
    usage: [],
    neonDaily: [],
    flyDaily: [],
    flyCost: null,
    neonMonthUsage: {},
    flyError: null,
    neonAccess: null,
    ...over,
  };
}

export const day = (d: string, app: string, over: Partial<ProjectFleet["flyDaily"][number]> = {}): ProjectFleet["flyDaily"][number] => ({
  day: d,
  app,
  requests: 0,
  errors_5xx: 0,
  p95_ms: null,
  memory_peak_bytes: null,
  memory_total_bytes: null,
  machine_hours: null,
  ...over,
});
