// Normalized shapes for the infrastructure dashboard. Pure types (no runtime),
// shared by the server adapters, the cached InfraSnapshot payload, and the UI.
// Usage metrics only; Neon dollar estimates are derived in neon-cost.ts.

export type InfraProvider = "fly" | "neon";

// ── Fly ──────────────────────────────────────────────────────────────────────

export type FlyMachine = {
  id: string;
  name: string;
  appName: string;
  state: string; // started | stopped | suspended | destroyed | ...
  region: string;
  cpuKind: string; // shared | performance
  cpus: number;
  memoryMb: number;
  createdAt: string | null;
  /** Health checks from the Machines list; absent on snapshots swept before they were read. */
  checks?: FlyMachineCheck[];
  /** The machine's services stop it when idle and start it on demand. */
  autostop?: boolean;
  /** When the machine's latest event happened. */
  lastEventAt?: string | null;
};

export type FlyMachineCheck = { name: string; status: string };

export type FlyVolume = {
  id: string;
  name: string;
  appName: string;
  region: string;
  sizeGb: number;
  state: string;
  attachedMachineId: string | null;
};

export type FlyApp = {
  id: string;
  name: string;
  status: string | null;
  machineCount: number;
  machines: FlyMachine[];
  volumes: FlyVolume[];
};

export type FlyInventory = {
  orgSlug: string;
  apps: FlyApp[];
  /** Lowercased emails of the org's members; null when Fly's members read failed. */
  memberEmails?: string[] | null;
};

// ── Neon ─────────────────────────────────────────────────────────────────────

export type NeonEndpoint = {
  id: string;
  branchId: string;
  type: string; // read_write | read_only
  currentState: string; // active | idle | init
  autoscalingMinCu: number | null;
  autoscalingMaxCu: number | null;
  suspendTimeoutSeconds: number | null;
  lastActive: string | null;
};

export type NeonBranch = {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string | null;
  default: boolean;
  /** Logical size in bytes; absent when Neon's list response omits it. */
  logicalSizeBytes?: number | null;
};

// Per-project spend guardrails (0/absent = unlimited). logical_size is per
// branch; the rest are per-project per billing period. See spec §5 foot-gun.
export type NeonQuota = {
  activeTimeSeconds: number | null;
  computeTimeSeconds: number | null;
  writtenDataBytes: number | null;
  dataTransferBytes: number | null;
  logicalSizeBytes: number | null;
};

export type NeonProject = {
  id: string;
  name: string;
  regionId: string;
  pgVersion: number | null;
  createdAt: string | null;
  quota: NeonQuota;
  branches: NeonBranch[];
  endpoints: NeonEndpoint[];
};

export type NeonInventory = {
  orgId: string;
  /** Org plan (free | launch | scale | ...); absent on snapshots swept before it was read. */
  plan?: string | null;
  projects: NeonProject[];
};

// ── Vaultwarden ──────────────────────────────────────────────────────────────

/** -1 revoked, 0 invited, 1 accepted (waiting to be confirmed), 2 confirmed. */
export type VaultMemberStatus = -1 | 0 | 1 | 2;

export type VaultMember = {
  id: string;
  email: string;
  name: string | null;
  status: VaultMemberStatus;
  /** 0 owner, 1 admin, 2 user, 3 manager. */
  type: number;
  twoFactorEnabled: boolean;
};

export type VaultGroup = {
  id: string;
  name: string;
  externalId: string | null;
  memberIds: string[];
  collectionIds: string[];
};

export type VaultCollection = {
  id: string;
  /** Collection names are encrypted with the org key; externalId is the only plaintext label. */
  externalId: string | null;
  itemCount: number;
  /** Item views and copies in the last 30 days; null when org events are off. */
  recentUses: number | null;
};

export type VaultInventory = {
  orgId: string;
  groups: VaultGroup[];
  members: VaultMember[];
  collections: VaultCollection[];
};

// ── Snapshot payloads (stored in InfraSnapshot.payload) ──────────────────────

export type FlySnapshotPayload = FlyInventory;
export type NeonSnapshotPayload = NeonInventory;

// ── Access snapshots (stored per project beside the inventories) ─────────────

/** Emails holding each Neon database grant, keyed by Neon project id. */
export type NeonAccessPayload = { grants: Record<string, string[]> };

/** Why the Fly sweep for a project stopped, kept while its newest inventory ages. */
export type FlyErrorPayload = { status: number; at: string };
