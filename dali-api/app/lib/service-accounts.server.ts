import type { ServiceAccountPolicy } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { BadRequestError, ForbiddenError, NotFoundError } from "~/lib/http-error";
import { notify } from "~/lib/notify.server";
import { adminRecipientIds } from "~/lib/promotion-notify.server";
import type { JobFailures } from "~/lib/job-failures.server";
import { isAdmin, isCurrentMember } from "~/lib/roles";

export const SERVICE_ACCOUNT_POLICIES = ["member_read", "project", "public_site"] as const satisfies readonly ServiceAccountPolicy[];

export type ServiceAccountView = {
  id: string;
  userId: string;
  name: string;
  description: string;
  policy: ServiceAccountPolicy;
  projectId: string | null;
  projectName: string | null;
  responsibleUserId: string;
  responsibleName: string;
  createdAt: Date;
  disabledAt: Date | null;
  activeKeyCount: number;
  webhookCount: number;
};

type Fields = {
  name: string;
  description: string;
  policy: ServiceAccountPolicy;
  projectId: string | null;
  responsibleUserId: string;
};

async function requireAdmin(userId: string): Promise<void> {
  if (!(await isAdmin(userId))) throw new ForbiddenError("Only admins can manage service accounts.");
}

async function validate(fields: Fields, checkResponsible: boolean): Promise<void> {
  if (!fields.name.trim()) throw new BadRequestError("Give the service account a name.");
  if (fields.name.trim().length > 80) throw new BadRequestError("Names can be at most 80 characters.");
  if (!SERVICE_ACCOUNT_POLICIES.includes(fields.policy)) throw new BadRequestError("Choose a policy.");
  if (fields.policy === "project") {
    if (!fields.projectId) throw new BadRequestError("A project service account needs a project.");
    const project = await prisma.project.findUnique({ where: { id: fields.projectId }, select: { id: true } });
    if (!project) throw new BadRequestError("That project does not exist.");
  } else if (fields.projectId) {
    throw new BadRequestError("Only project service accounts take a project.");
  }
  if (checkResponsible && !(await isCurrentMember(fields.responsibleUserId))) {
    throw new BadRequestError("The responsible person must be a current member.");
  }
}

export async function createServiceAccount(args: {
  actorUserId: string;
  name: string;
  description: string;
  policy: ServiceAccountPolicy;
  projectId?: string | null;
  responsibleUserId: string;
  request?: Request;
}): Promise<{ id: string; userId: string }> {
  await requireAdmin(args.actorUserId);
  const fields: Fields = {
    name: args.name.trim(),
    description: args.description.trim(),
    policy: args.policy,
    projectId: args.projectId ?? null,
    responsibleUserId: args.responsibleUserId,
  };
  await validate(fields, true);

  const account = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        isService: true,
        firstName: fields.name,
        lastName: "",
        name: fields.name,
        netId: null,
        daliEmail: null,
        dartmouthEmail: null,
        personalEmail: null,
        email: null,
      },
      select: { id: true },
    });
    return tx.serviceAccount.create({
      data: { ...fields, userId: user.id, createdById: args.actorUserId },
      select: { id: true, userId: true },
    });
  });

  await logAuditEvent({
    action: "service_account.create",
    userId: args.actorUserId,
    targetId: account.id,
    metadata: { policy: fields.policy, projectId: fields.projectId, responsibleUserId: fields.responsibleUserId },
    request: args.request,
  });
  return account;
}

export type UpdateServiceAccountInput = {
  id: string;
  actorUserId: string;
  name?: string;
  description?: string;
  policy?: ServiceAccountPolicy;
  projectId?: string | null;
  responsibleUserId?: string;
  enabled?: boolean;
  request?: Request;
};

export async function updateServiceAccount(args: UpdateServiceAccountInput): Promise<void> {
  await requireAdmin(args.actorUserId);
  const current = await prisma.serviceAccount.findUnique({ where: { id: args.id } });
  if (!current) throw new NotFoundError("Service account not found.");

  const next: Fields = {
    name: args.name?.trim() ?? current.name,
    description: args.description?.trim() ?? current.description,
    policy: args.policy ?? current.policy,
    projectId: args.policy !== undefined || args.projectId !== undefined ? (args.projectId ?? null) : current.projectId,
    responsibleUserId: args.responsibleUserId ?? current.responsibleUserId,
  };
  const reenabling = args.enabled === true && current.disabledAt !== null;
  await validate(next, next.responsibleUserId !== current.responsibleUserId || reenabling);

  const policyChanged = next.policy !== current.policy;
  const projectChanged = next.projectId !== current.projectId;
  await prisma.$transaction(async (tx) => {
    await tx.serviceAccount.update({
      where: { id: current.id },
      data: {
        ...next,
        ...(args.enabled === true ? { disabledAt: null } : {}),
        ...(args.enabled === false && !current.disabledAt ? { disabledAt: new Date() } : {}),
      },
    });
    if (args.enabled === false && !current.disabledAt) await disableAccountWebhooks(tx, current.id);
    if (!policyChanged && !projectChanged) return;
    const revokeAll = current.policy === "public_site" || next.policy === "public_site";
    if (!revokeAll && next.policy === "project") return;
    await tx.apiKey.updateMany({
      where: { serviceAccountId: current.id, revokedAt: null, ...(revokeAll ? {} : { scopes: { has: "mcp:write" } }) },
      data: { revokedAt: new Date() },
    });
  });

  await logAuditEvent({
    action: "service_account.update",
    userId: args.actorUserId,
    targetId: current.id,
    metadata: {
      ...(policyChanged ? { policy: { from: current.policy, to: next.policy } } : {}),
      ...(projectChanged ? { projectId: next.projectId } : {}),
      ...(next.responsibleUserId !== current.responsibleUserId ? { responsibleUserId: next.responsibleUserId } : {}),
      ...(args.enabled !== undefined ? { enabled: args.enabled } : {}),
    },
    request: args.request,
  });
}

const disableAccountWebhooks = (client: Pick<typeof prisma, "webhookSubscription">, serviceAccountId: string) =>
  client.webhookSubscription.updateMany({
    where: { serviceAccountId, disabledAt: null },
    data: { disabledAt: new Date(), disabledReason: "account_disabled" },
  });

export async function disableServiceAccount(args: {
  id: string;
  actorUserId: string | null;
  reason?: "manual" | "owner_offboarded";
  request?: Request;
}): Promise<boolean> {
  if (args.actorUserId !== null) await requireAdmin(args.actorUserId);
  const { count } = await prisma.serviceAccount.updateMany({
    where: { id: args.id, disabledAt: null },
    data: { disabledAt: new Date() },
  });
  if (count === 0) return false;
  await disableAccountWebhooks(prisma, args.id);
  await logAuditEvent({
    action: "service_account.disable",
    userId: args.actorUserId,
    targetId: args.id,
    metadata: { reason: args.reason ?? "manual" },
    request: args.request,
  });
  return true;
}

export async function listServiceAccounts(viewerUserId: string, now = new Date()): Promise<ServiceAccountView[]> {
  await requireAdmin(viewerUserId);
  const rows = await prisma.serviceAccount.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      project: { select: { name: true } },
      _count: { select: { webhookSubscriptions: true } },
      apiKeys: { where: { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } },
    },
  });
  const people = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.responsibleUserId))] } },
    select: { id: true, firstName: true, lastName: true },
  });
  const nameOf = new Map(people.map((p) => [p.id, `${p.firstName} ${p.lastName}`.trim()]));
  return rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    name: r.name,
    description: r.description,
    policy: r.policy,
    projectId: r.projectId,
    projectName: r.project?.name ?? null,
    responsibleUserId: r.responsibleUserId,
    responsibleName: nameOf.get(r.responsibleUserId) ?? "Unknown",
    createdAt: r.createdAt,
    disabledAt: r.disabledAt,
    activeKeyCount: r.apiKeys.length,
    webhookCount: r._count.webhookSubscriptions,
  }));
}

export async function disableAccountsOfOffboardedMembers(failures: JobFailures): Promise<number> {
  const accounts = await prisma.serviceAccount.findMany({
    where: { disabledAt: null },
    select: { id: true, name: true, responsibleUserId: true },
  });
  if (accounts.length === 0) return 0;
  const members = await prisma.dALIMember.findMany({
    where: { userId: { in: [...new Set(accounts.map((a) => a.responsibleUserId))] } },
    select: { userId: true },
  });
  const present = new Set(members.map((m) => m.userId));
  const orphaned = accounts.filter((a) => !present.has(a.responsibleUserId));
  if (orphaned.length === 0) return 0;
  const admins = await adminRecipientIds();
  let disabled = 0;
  for (const account of orphaned) {
    try {
      if (!(await disableServiceAccount({ id: account.id, actorUserId: null, reason: "owner_offboarded" }))) continue;
    } catch (err) {
      failures.record(`turning off service account ${account.id}`, err);
      continue;
    }
    disabled += 1;
    try {
      await notify({
        eventType: "service-account.disabled",
        message: { vars: { itemTitle: account.name }, link: "/admin/accounts/service-accounts" },
        recipients: admins.map((userId) => ({ userId })),
      });
    } catch (err) {
      failures.record(`notice for service account ${account.id}`, err);
    }
  }
  return disabled;
}
