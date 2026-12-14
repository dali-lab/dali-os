// The per-project Infrastructure page's loader data. One read model feeds the
// page, the Overview card and the MCP tool, so all three answer alike and apply
// the same role checks: anyone who can open the project sees status, inventory
// and cost; names and emails of who has access are Core only, and a member sees
// their own state.

import { prisma } from "~/lib/db.server";
import { getUserRoles, currentTerm } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { getInfraProjectInfo } from "./project-infra.server";
import { listKnownOrgs, loadProjectInfra, type KnownOrgs, type ProjectFleet } from "./dashboard.server";
import { loadVaultRosters } from "./vault-read.server";
import { accessSummary, accessSummaryLine, ownAccess, ownAccessLine, teamAccess } from "./infra-access";
import { buildInfraView, chartSeries } from "./infra-view";
import { collectionLabel, isOrgManager, type RosterPerson } from "./vault-scope";
import type { InfraConfigValues } from "~/components/infra/InfraConfigFields";
import type { InfraCardData, InfraPageData, VaultManageData, VaultManageMember } from "./infra-page-types";
export type { InfraCardData, InfraPageData, VaultManageData, VaultManageMember } from "./infra-page-types";
type Base = {
  project: { id: string; name: string };
  fleet: ProjectFleet;
  roster: RosterPerson[];
  core: boolean;
  admin: boolean;
  viewerEmail: string | null;
};

async function loadBase(projectId: string, userId: string, request: Request): Promise<Base | "off" | null> {
  const roles = await getUserRoles(userId, request);
  if (!(await isFeatureEnabled("infra-dashboard", userId, roles, request))) return "off";
  const [project, fleet, rosters, viewer] = await Promise.all([
    prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, kind: true } }),
    loadProjectInfra(projectId),
    loadVaultRosters([projectId]),
    prisma.user.findUnique({ where: { id: userId }, select: { daliEmail: true } }),
  ]);
  if (!project || project.kind !== "Standard") return null;
  if (!fleet) return { project: { id: project.id, name: project.name }, fleet: null as never, roster: [], core: roles.isCore, admin: roles.isAdmin, viewerEmail: null };
  return {
    project: { id: project.id, name: project.name },
    fleet,
    roster: rosters.get(projectId) ?? [],
    core: roles.isCore,
    admin: roles.isAdmin,
    viewerEmail: viewer?.daliEmail?.trim().toLowerCase() ?? null,
  };
}

export async function loadInfraCard(projectId: string, userId: string, request: Request): Promise<InfraCardData | null> {
  const base = await loadBase(projectId, userId, request);
  if (!base || base === "off" || !base.fleet) return null;
  const view = buildInfraView(base.fleet, new Date());
  const line = base.core ? accessSummaryLine(accessSummary(teamAccess(base.fleet, base.roster))) : null;
  return {
    level: view.status.level,
    headline: view.status.line.headline,
    watch: view.status.watch.length,
    neon: view.usage.neon,
    fly: view.usage.fly,
    access: line,
  };
}

export async function loadInfraPage(
  projectId: string,
  userId: string,
  request: Request,
): Promise<InfraPageData | null> {
  const base = await loadBase(projectId, userId, request);
  if (!base || base === "off") return null;
  const { project, core, admin: canLink } = base;
  if (!base.fleet) {
    return {
      project, core, canLink, configured: false, view: null, chart: {}, access: null, own: null, ownLine: null,
      vaultManage: null, vaultOrgUrl: null, vaultGroupUrl: null, flyOrgSlug: null, neonOrgId: null, neonPlan: null,
      setupFlyOrg: null, ...(canLink ? await loadConfig(projectId) : { config: null, knownOrgs: null }),
    };
  }
  const { fleet, roster } = base;
  const view = buildInfraView(fleet, new Date());
  const configData = core ? await loadConfig(projectId) : { config: null, knownOrgs: null };
  const own = core ? null : ownAccess(fleet, roster, base.viewerEmail);
  return {
    project,
    core,
    canLink,
    configured: true,
    view,
    chart: chartSeries(fleet),
    access: core ? teamAccess(fleet, roster) : null,
    own,
    ownLine: own ? ownAccessLine(own) : null,
    vaultManage:
      core && fleet.vault
        ? await loadVaultManage(projectId, fleet, roster).then(
            (manage) =>
              manage && {
                ...manage,
                allCollections: (configData.knownOrgs?.vaultCollections ?? []).map((c) => ({ id: c.id, label: c.name })),
              },
          )
        : null,
    vaultOrgUrl: fleet.vaultOrgUrl,
    vaultGroupUrl: fleet.vaultOrgUrl && fleet.vault ? `${fleet.vaultOrgUrl}/groups` : null,
    flyOrgSlug: fleet.flyOrgSlug,
    neonOrgId: fleet.neonOrgId,
    neonPlan: fleet.neonPlan,
    setupFlyOrg: fleet.flyError ? fleet.flyOrgSlug : null,
    ...configData,
  };
}

async function loadConfig(projectId: string): Promise<{ config: InfraConfigValues; knownOrgs: KnownOrgs }> {
  const [info, knownOrgs] = await Promise.all([getInfraProjectInfo(projectId), listKnownOrgs()]);
  return {
    config: {
      flyOrgSlug: info?.flyOrgSlug ?? null,
      flyAppNames: info?.flyAppNames ?? [],
      vaultwardenGroupId: info?.vaultwardenGroupId ?? null,
      flyWholeOrg: info?.flyWholeOrg ?? false,
      neonOrgId: info?.neonOrgId ?? null,
      neonProjectIds: info?.neonProjectIds ?? [],
      infraEnabled: info?.infraEnabled ?? true,
      hasFlyReadToken: info?.hasFlyReadToken ?? false,
      hasFlyWriteToken: info?.hasFlyWriteToken ?? false,
      hasFlyOrgToken: info?.hasFlyOrgToken ?? false,
    },
    knownOrgs,
  };
}

async function loadVaultManage(projectId: string, fleet: ProjectFleet, roster: RosterPerson[]): Promise<VaultManageData | null> {
  const vault = fleet.vault;
  if (!vault) return null;
  const term = await currentTerm();
  const emails = vault.members.map((m) => m.email);
  const history = emails.length
    ? await prisma.projectAssignment.findMany({
        where: { projectId, user: { daliEmail: { in: emails } } },
        select: {
          termId: true,
          term: { select: { code: true, sortKey: true } },
          domain: { select: { displayName: true } },
          user: { select: { daliEmail: true, firstName: true, lastName: true } },
        },
      })
    : [];
  const byEmail = new Map<string, typeof history>();
  for (const h of history) byEmail.set((h.user.daliEmail ?? "").toLowerCase(), [...(byEmail.get((h.user.daliEmail ?? "").toLowerCase()) ?? []), h]);
  const members: VaultManageMember[] = vault.members.map((m) => {
    const rows = byEmail.get(m.email) ?? [];
    const now = rows.find((r) => r.termId === term?.id);
    const past = rows.filter((r) => r.termId !== term?.id).sort((a, b) => b.term.sortKey - a.term.sortKey)[0];
    const user = rows[0]?.user;
    return {
      id: m.id,
      name: user ? `${user.firstName} ${user.lastName}`.trim() : (m.name ?? m.email),
      email: m.email,
      role: now?.domain.displayName ?? null,
      status: m.status,
      twoFactorEnabled: m.twoFactorEnabled,
      staffed: m.staffed,
      lastTerm: m.staffed ? null : (past?.term.code ?? null),
      manager: isOrgManager(m),
    };
  });
  const inv = vault.collections;
  return {
    groupName: vault.group.name,
    members,
    missing: [...vault.missing].filter((p) => p.email).map((p) => ({ name: p.name, email: p.email! })),
    collections: inv.map((c) => ({ id: c.id, label: collectionLabel(c), items: c.itemCount, opens: c.recentUses })),
    allCollections: [],
    orgUrl: fleet.vaultOrgUrl,
  };
}
