import { prisma } from "~/lib/db.server";
import { ACTIVE_LAB_MEMBER_WHERE } from "~/lib/prisma-shapes";
import { fullName } from "~/lib/display";
import { listServiceAccounts, type ServiceAccountView } from "~/lib/service-accounts.server";

export type ServiceAccountRowDTO = {
  id: string;
  name: string;
  description: string;
  policy: ServiceAccountView["policy"];
  projectId: string | null;
  projectName: string | null;
  responsibleUserId: string;
  responsibleName: string;
  disabled: boolean;
  keyCount: number;
  webhookCount: number;
  lastActiveAt: string | null;
};

export type ServiceAccountFormOptions = {
  members: { id: string; name: string }[];
  projects: { id: string; name: string }[];
};

export function policyLabel(policy: ServiceAccountView["policy"], projectName: string | null): string {
  if (policy === "member_read") return "Member · Read";
  if (policy === "public_site") return "Public site";
  return `Project · ${projectName ?? "Unknown"}`;
}

export async function loadServiceAccountRows(viewerUserId: string): Promise<ServiceAccountRowDTO[]> {
  const accounts = await listServiceAccounts(viewerUserId);
  const used = await prisma.apiKey.groupBy({
    by: ["serviceAccountId"],
    where: { serviceAccountId: { in: accounts.map((a) => a.id) } },
    _max: { lastUsedAt: true },
  });
  const lastUsed = new Map(used.map((u) => [u.serviceAccountId, u._max.lastUsedAt]));
  return accounts.map((a) => ({
    id: a.id,
    name: a.name,
    description: a.description,
    policy: a.policy,
    projectId: a.projectId,
    projectName: a.projectName,
    responsibleUserId: a.responsibleUserId,
    responsibleName: a.responsibleName,
    disabled: a.disabledAt !== null,
    keyCount: a.activeKeyCount,
    webhookCount: a.webhookCount,
    lastActiveAt: lastUsed.get(a.id)?.toISOString() ?? null,
  }));
}

export async function loadServiceAccountFormOptions(): Promise<ServiceAccountFormOptions> {
  const [members, projects] = await Promise.all([
    prisma.user.findMany({
      where: ACTIVE_LAB_MEMBER_WHERE,
      select: { id: true, firstName: true, lastName: true },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    }),
    prisma.project.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return { members: members.map((m) => ({ id: m.id, name: fullName(m) })), projects };
}
