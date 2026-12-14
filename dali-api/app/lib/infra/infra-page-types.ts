// Shapes the Infrastructure page and Overview card render. Client-safe.

import type { KnownOrgs } from "./dashboard.server";
import type { OwnAccess, TeamAccess } from "./infra-access";
import type { ChartMetric, ChartRow, InfraView } from "./infra-view";
import type { InfraConfigValues } from "~/components/infra/InfraConfigFields";

export type VaultManageMember = {
  id: string;
  name: string;
  email: string;
  role: string | null;
  status: -1 | 0 | 1 | 2;
  twoFactorEnabled: boolean;
  staffed: boolean;
  lastTerm: string | null;
  manager: boolean;
};

export type VaultManageData = {
  groupName: string;
  members: VaultManageMember[];
  missing: { name: string; email: string }[];
  collections: { id: string; label: string; items: number; opens: number | null }[];
  allCollections: { id: string; label: string }[];
  orgUrl: string | null;
};

export type InfraPageData = {
  project: { id: string; name: string };
  core: boolean;
  canLink: boolean;
  configured: boolean;
  view: InfraView | null;
  chart: Partial<Record<ChartMetric, ChartRow[]>>;
  access: TeamAccess | null;
  own: OwnAccess | null;
  ownLine: string | null;
  vaultManage: VaultManageData | null;
  vaultOrgUrl: string | null;
  vaultGroupUrl: string | null;
  flyOrgSlug: string | null;
  neonOrgId: string | null;
  neonPlan: string | null;
  setupFlyOrg: string | null;
  config: InfraConfigValues | null;
  knownOrgs: KnownOrgs | null;
};

export type InfraCardData = {
  level: "ok" | "watch" | "down" | "stopped";
  headline: string;
  watch: number;
  neon: { thisMonth: number; lastMonth: number | null } | null;
  fly: { thisMonth: number; lastMonth: number | null } | null;
  access: { text: string; complete: boolean } | null;
};
