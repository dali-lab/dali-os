import { prisma } from "~/lib/db.server";
import { logError } from "~/lib/log.server";
import { refreshVaultSnapshot } from "~/jobs/infra-snapshot.server";
import * as vw from "./vaultwarden.server";
import { projectVault, syncedEmails, vaultGroupExternalId } from "./vault-scope";
import { loadVaultRosters } from "./vault-read.server";

export type VaultSyncResult = { added: number; removed: number; noEmail: number };

export function syncProjectVault(projectId: string): Promise<VaultSyncResult> {
  return updateGroupMembers(projectId, { remove: [], addMissing: true });
}

export function removeFromProjectVault(projectId: string, emails: string[]): Promise<VaultSyncResult> {
  return updateGroupMembers(projectId, { remove: emails, addMissing: false });
}

async function updateGroupMembers(
  projectId: string,
  opts: { remove: string[]; addMissing: boolean },
): Promise<VaultSyncResult> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, vaultwardenGroupId: true },
  });
  if (!project?.vaultwardenGroupId) throw new vw.VaultwardenError("No Vaultwarden group is linked to this project.");
  const [inv, rosters] = await Promise.all([vw.getVaultInventory(), loadVaultRosters([projectId])]);
  const vault = projectVault(inv, project.vaultwardenGroupId, rosters.get(projectId) ?? []);
  const group = inv.groups.find((g) => g.id === project.vaultwardenGroupId);
  if (!vault || !group) throw new vw.VaultwardenError("The linked Vaultwarden group no longer exists.");

  // The import finds groups by externalId, so a hand-made group needs one or it gets a twin.
  const externalId = group.externalId || vaultGroupExternalId(projectId);
  if (!group.externalId) await vw.setGroupExternalId(group.id, externalId);

  const emails = syncedEmails(vault, opts);
  const listed = new Set(emails);
  const revoked = inv.members.filter((m) => m.status === -1 && listed.has(m.email));
  await vw.syncGroup({ externalId, name: group.name, emails });

  const failed: string[] = [];
  for (const m of revoked) {
    await vw.memberAction(m.id, "revoke").catch((err) => {
      logError("infra.vault.rerevoke", err, { projectId, memberId: m.id });
      failed.push(m.email);
    });
  }
  await refreshVaultSnapshot().catch((err) => logError("infra.vault.refresh", err, { projectId }));
  if (failed.length > 0) {
    throw new vw.VaultwardenError(
      `Updating the group restored revoked members, and revoking them again failed for ${failed.join(", ")}. They are still active in Vaultwarden.`,
    );
  }
  const drop = new Set(opts.remove.map((e) => e.toLowerCase()));
  return {
    added: opts.addMissing ? vault.missing.filter((p) => !drop.has(p.email!.toLowerCase())).length : 0,
    removed: vault.members.filter((m) => drop.has(m.email)).length,
    noEmail: vault.noEmail.length,
  };
}

export async function createProjectVaultGroup(projectId: string): Promise<string> {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true } });
  if (!project) throw new vw.VaultwardenError("Unknown project");
  const externalId = vaultGroupExternalId(projectId);
  let group = await vw.findGroupByExternalId(externalId);
  if (!group) {
    await vw.syncGroup({ externalId, name: project.name, emails: [] });
    group = await vw.findGroupByExternalId(externalId);
  }
  if (!group) throw new vw.VaultwardenError("Vaultwarden didn't create the group. Groups need ORG_GROUPS_ENABLED on the server.");
  await prisma.project.update({ where: { id: projectId }, data: { vaultwardenGroupId: group.id } });
  await syncProjectVault(projectId);
  return group.id;
}
