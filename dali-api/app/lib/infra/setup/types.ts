export const SETUP_STEP_KEYS = ["database", "app", "repo", "connect", "deployFiles", "team", "firstDeploy"] as const;
export type SetupStepKey = (typeof SETUP_STEP_KEYS)[number];

export type SetupStepStatus = "not_started" | "running" | "done" | "failed" | "skipped";
export type SetupRunStatus = "running" | "failed" | "cancelled" | "finished";

export const FLY_REGION = "iad";

export const SIZE_PRESETS = [
  { key: "shared-1x-512", label: "shared 1x, 512 MB", cpus: 1, memoryMb: 512 },
  { key: "shared-1x-1gb", label: "shared 1x, 1 GB", cpus: 1, memoryMb: 1024 },
  { key: "shared-1x-2gb", label: "shared 1x, 2 GB", cpus: 1, memoryMb: 2048 },
  { key: "shared-2x-2gb", label: "shared 2x, 2 GB", cpus: 2, memoryMb: 2048 },
] as const;
export type SizeKey = (typeof SIZE_PRESETS)[number]["key"];
export const DEFAULT_SIZE: SizeKey = "shared-1x-1gb";

export const EMPTY_TEMPLATE = "";

export type SetupOptions = {
  database?: { orgId: string; name: string; stagingBranch: boolean };
  app?: { orgSlug: string; name: string; size: SizeKey };
  repo?: { template: string; name: string; teamAccess: boolean };
  connect: boolean;
};

export type SetupStepState = {
  status: SetupStepStatus;
  message?: string;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
  checkedAt?: string;
  link?: { label: string; href: string };
};

export type SetupResourceKind = "neon-project" | "neon-branch" | "fly-app" | "github-repo";

export type SetupResource = {
  kind: SetupResourceKind;
  id: string;
  name: string;
  step: SetupStepKey;
  projectId?: string;
};

export type SetupRunView = {
  id: string;
  projectId: string;
  status: SetupRunStatus;
  cancelRequested: boolean;
  startedByName: string | null;
  createdAt: string;
  finishedAt: string | null;
  steps: Record<SetupStepKey, SetupStepState>;
  resources: SetupResource[];
  siteUrl: string | null;
  flyInvite: { orgSlug: string; membersUrl: string; emails: string[] } | null;
  executing: boolean;
};

export const STEP_TITLES: Record<SetupStepKey, { todo: string; done: string }> = {
  database: { todo: "Database", done: "Database created" },
  app: { todo: "App", done: "App created" },
  repo: { todo: "Repo", done: "Repo created" },
  connect: { todo: "Connect", done: "Connected" },
  deployFiles: { todo: "Deploy files", done: "Deploy files added" },
  team: { todo: "Team access", done: "Team access set up" },
  firstDeploy: { todo: "First deploy", done: "First deploy finished" },
};

export const FLY_APP_NAME = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
export const REPO_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
export const FLY_ORG_SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;

export type TemplateBadge = "deploys" | "adds-files" | "needs-dockerfile";

export type SetupTemplate = {
  name: string;
  description: string | null;
  pushedAt: string | null;
  badge: TemplateBadge;
};

export const BADGE_LABELS: Record<TemplateBadge, string> = {
  deploys: "Deploys to Fly",
  "adds-files": "Adds deploy files",
  "needs-dockerfile": "Needs a Dockerfile",
};

export type SetupFormOptions = {
  neonOrgs: string[];
  flyOrgs: string[];
  existing: { database: boolean; app: boolean; repo: boolean };
  suggestedName: string;
  rosterCount: number;
  githubTeamSlug: string | null;
  githubOrg: string | null;
};
