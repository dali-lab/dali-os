import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { refreshProjectInfra } from "~/jobs/infra-snapshot.server";
import { buildInfraConfigUpdate, infraConfigFromForm } from "./project-infra.server";
import { createProjectVaultGroup } from "./vault-sync.server";
import { NEW_VAULT_GROUP } from "./vault-scope";
import { assertInfraLinkable, infraLinkRefusal } from "./link-guard.server";

export async function saveInfraConfig(opts: {
  userId: string;
  projectId: string;
  form: FormData;
  request: Request;
  canLinkVault: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const data = buildInfraConfigUpdate(infraConfigFromForm(opts.form));
  if (!opts.canLinkVault) delete data.vaultwardenGroupId;
  const current = await prisma.project.findUnique({ where: { id: opts.projectId }, select: { neonProjectIds: true } });
  try {
    await assertInfraLinkable(
      opts.projectId,
      { neonProjectIds: data.neonProjectIds, flyAppNames: data.flyAppNames },
      { linkedNeonIds: current?.neonProjectIds ?? [] },
    );
  } catch (err) {
    return { ok: false, error: infraLinkRefusal(err) ?? "Neon couldn't confirm the database you added. Check the id and try again." };
  }
  if (data.vaultwardenGroupId && data.vaultwardenGroupId !== NEW_VAULT_GROUP) {
    const taken = await prisma.project.findFirst({
      where: { vaultwardenGroupId: data.vaultwardenGroupId, id: { not: opts.projectId } },
      select: { name: true },
    });
    if (taken) return { ok: false, error: `That Vaultwarden group is already linked to ${taken.name}.` };
  }
  const wantsNewGroup = data.vaultwardenGroupId === NEW_VAULT_GROUP;
  if (wantsNewGroup) delete data.vaultwardenGroupId;
  await prisma.project.update({ where: { id: opts.projectId }, data });
  let vaultError: string | null = null;
  if (wantsNewGroup) {
    vaultError = await createProjectVaultGroup(opts.projectId).then(
      () => null,
      (err) => (err instanceof Error ? err.message : "The Vaultwarden group couldn't be created."),
    );
  }
  await refreshProjectInfra(opts.projectId);
  await logAuditEvent({
    action: "infra.config",
    userId: opts.userId,
    targetId: opts.projectId,
    metadata: {
      flyOrgSlug: data.flyOrgSlug ?? null,
      flyAppNames: data.flyAppNames ?? null,
      neonOrgId: data.neonOrgId ?? null,
      neonProjectIds: data.neonProjectIds ?? null,
      vaultwardenGroupId: wantsNewGroup ? NEW_VAULT_GROUP : (data.vaultwardenGroupId ?? null),
      flyWholeOrg: data.flyWholeOrg ?? null,
      infraEnabled: data.infraEnabled ?? null,
      setFlyReadToken: !!data.flyReadTokenEnc,
      setFlyWriteToken: !!data.flyWriteTokenEnc,
    },
    request: opts.request,
  });
  return vaultError ? { ok: false, error: `Saved, but the Vaultwarden group wasn't created: ${vaultError}` } : { ok: true };
}
