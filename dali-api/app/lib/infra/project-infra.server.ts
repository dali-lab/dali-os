// Per-project cloud infra config lives on the Project row, and Fly org tokens on
// InfraFlyOrgToken. This module reads/decrypts that config for the sweep +
// console actions, and builds the Project update for the config editor. Fly
// tokens are decrypted only here and never returned to the client.

import { prisma } from "~/lib/db.server";
import { decryptSecret, encryptSecret } from "./crypto.server";

const CONFIG_SELECT = {
  id: true,
  name: true,
  flyOrgSlug: true,
  flyAppNames: true,
  neonOrgId: true,
  neonProjectIds: true,
  vaultwardenGroupId: true,
  flyReadTokenEnc: true,
  flyWriteTokenEnc: true,
  flyWholeOrg: true,
  infraEnabled: true,
} as const;

type ConfigRow = {
  id: string;
  name: string;
  flyOrgSlug: string | null;
  flyAppNames: string[];
  neonOrgId: string | null;
  neonProjectIds: string[];
  vaultwardenGroupId: string | null;
  flyReadTokenEnc: string | null;
  flyWriteTokenEnc: string | null;
  flyWholeOrg: boolean;
  infraEnabled: boolean;
};

type OrgTokens = Map<string, string>;

async function loadOrgTokens(rows: { flyOrgSlug: string | null }[]): Promise<OrgTokens> {
  const slugs = [...new Set(rows.flatMap((r) => (r.flyOrgSlug ? [r.flyOrgSlug] : [])))];
  if (slugs.length === 0) return new Map();
  const tokens = await prisma.infraFlyOrgToken.findMany({
    where: { orgSlug: { in: slugs } },
    select: { orgSlug: true, tokenEnc: true },
  });
  return new Map(tokens.map((t) => [t.orgSlug, t.tokenEnc]));
}

function orgTokenFor(r: { flyOrgSlug: string | null }, orgTokens: OrgTokens): string | null {
  return (r.flyOrgSlug && orgTokens.get(r.flyOrgSlug)) || null;
}

// Server-side resolved credentials — tokens decrypted for the adapters. Never
// serialize this to the client.
export type InfraProjectCreds = {
  projectId: string;
  name: string;
  flyOrgSlug: string | null;
  flyAppNames: string[];
  neonOrgId: string | null;
  neonProjectIds: string[];
  vaultwardenGroupId: string | null;
  flyReadToken: string | null;
  flyWriteToken: string | null;
  flyWholeOrg: boolean;
  infraEnabled: boolean;
};

function toCreds(r: ConfigRow, orgTokens: OrgTokens): InfraProjectCreds {
  const orgToken = orgTokenFor(r, orgTokens);
  const org = orgToken ? decryptSecret(orgToken) : null;
  return {
    projectId: r.id,
    name: r.name,
    flyOrgSlug: r.flyOrgSlug,
    flyAppNames: r.flyAppNames,
    neonOrgId: r.neonOrgId,
    neonProjectIds: r.neonProjectIds,
    vaultwardenGroupId: r.vaultwardenGroupId,
    flyReadToken: org ?? (r.flyReadTokenEnc ? decryptSecret(r.flyReadTokenEnc) : null),
    flyWriteToken: org ?? (r.flyWriteTokenEnc ? decryptSecret(r.flyWriteTokenEnc) : null),
    flyWholeOrg: r.flyWholeOrg,
    infraEnabled: r.infraEnabled,
  };
}

export async function getProjectInfraCreds(projectId: string): Promise<InfraProjectCreds | null> {
  const r = await prisma.project.findUnique({ where: { id: projectId }, select: CONFIG_SELECT });
  return r ? toCreds(r, await loadOrgTokens([r])) : null;
}

/** The org token for an org, else a write token from a project in it. */
export async function getFlyWriteTokenForOrg(orgSlug: string): Promise<string | null> {
  const org = await prisma.infraFlyOrgToken.findUnique({ where: { orgSlug }, select: { tokenEnc: true } });
  if (org) return decryptSecret(org.tokenEnc);
  const project = await prisma.project.findFirst({
    where: { flyOrgSlug: orgSlug, flyWriteTokenEnc: { not: null } },
    select: { flyWriteTokenEnc: true },
    orderBy: { name: "asc" },
  });
  return project?.flyWriteTokenEnc ? decryptSecret(project.flyWriteTokenEnc) : null;
}

// Projects with infra configured AND enabled — the sweep + fleet set.
export async function listEnabledInfraProjectCreds(): Promise<InfraProjectCreds[]> {
  const rows = await prisma.project.findMany({
    where: {
      infraEnabled: true,
      OR: [{ flyOrgSlug: { not: null } }, { neonOrgId: { not: null } }],
    },
    select: CONFIG_SELECT,
  });
  const orgTokens = await loadOrgTokens(rows);
  return rows.map((r) => toCreds(r, orgTokens));
}

// Config-presence view for the fleet console (no token plaintext).
export type InfraProjectInfo = {
  projectId: string;
  name: string;
  flyOrgSlug: string | null;
  flyAppNames: string[];
  neonOrgId: string | null;
  neonProjectIds: string[];
  vaultwardenGroupId: string | null;
  flyWholeOrg: boolean;
  infraEnabled: boolean;
  hasFlyReadToken: boolean;
  hasFlyWriteToken: boolean;
  hasFlyOrgToken: boolean;
};

const CONFIGURED = {
  OR: [
    { flyOrgSlug: { not: null } },
    { neonOrgId: { not: null } },
    { flyReadTokenEnc: { not: null } },
    { vaultwardenGroupId: { not: null } },
  ],
};

/**
 * Config-presence view for the fleet console (no token plaintext). By default
 * only configured projects; `all` lists every project, optionally scoped to
 * one term, so the console can show which ones still need setting up.
 */
export async function listInfraProjects(
  opts: { all?: boolean; termId?: string | null } = {},
): Promise<InfraProjectInfo[]> {
  const rows = await prisma.project.findMany({
    where: opts.all
      ? opts.termId
        ? { OR: [{ projectTerms: { some: { termId: opts.termId } } }, CONFIGURED] }
        : undefined
      : CONFIGURED,
    select: CONFIG_SELECT,
    orderBy: { name: "asc" },
  });
  const orgTokens = await loadOrgTokens(rows);
  return rows.map((r) => toInfo(r, orgTokens));
}

export async function getInfraProjectInfo(projectId: string): Promise<InfraProjectInfo | null> {
  const r = await prisma.project.findUnique({ where: { id: projectId }, select: CONFIG_SELECT });
  return r ? toInfo(r, await loadOrgTokens([r])) : null;
}

function toInfo(r: ConfigRow, orgTokens: OrgTokens): InfraProjectInfo {
  const hasOrg = !!orgTokenFor(r, orgTokens);
  return {
    projectId: r.id,
    name: r.name,
    flyOrgSlug: r.flyOrgSlug,
    flyAppNames: r.flyAppNames,
    neonOrgId: r.neonOrgId,
    neonProjectIds: r.neonProjectIds,
    vaultwardenGroupId: r.vaultwardenGroupId,
    flyWholeOrg: r.flyWholeOrg,
    infraEnabled: r.infraEnabled,
    hasFlyReadToken: hasOrg || !!r.flyReadTokenEnc,
    hasFlyWriteToken: hasOrg || !!r.flyWriteTokenEnc,
    hasFlyOrgToken: hasOrg,
  };
}

// Whether a project has enough infra config to show/sweep anything.
export function hasInfraConfig(p: {
  flyOrgSlug: string | null;
  neonOrgId: string | null;
  vaultwardenGroupId?: string | null;
}): boolean {
  return Boolean(p.flyOrgSlug || p.neonOrgId || p.vaultwardenGroupId);
}

type InfraConfigData = {
  flyOrgSlug?: string | null;
  flyAppNames?: string[];
  neonOrgId?: string | null;
  neonProjectIds?: string[];
  vaultwardenGroupId?: string | null;
  flyWholeOrg?: boolean;
  infraEnabled?: boolean;
  flyReadTokenEnc?: string;
  flyWriteTokenEnc?: string;
};

function cleanIds(ids: string[]): string[] {
  return [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
}

// Build the Project update for the config editor. Token fields are write-only:
// undefined/empty = leave unchanged; non-empty = set (encrypted). Never logs
// plaintext.
export function buildInfraConfigUpdate(input: {
  flyOrgSlug?: string | null;
  flyAppNames?: string[];
  neonOrgId?: string | null;
  neonProjectIds?: string[];
  vaultwardenGroupId?: string | null;
  flyWholeOrg?: boolean;
  infraEnabled?: boolean;
  flyReadToken?: string;
  flyWriteToken?: string;
}): InfraConfigData {
  const data: InfraConfigData = {};
  if (input.flyOrgSlug !== undefined) data.flyOrgSlug = input.flyOrgSlug || null;
  if (input.flyAppNames !== undefined) data.flyAppNames = cleanIds(input.flyAppNames);
  if (input.neonOrgId !== undefined) data.neonOrgId = input.neonOrgId || null;
  if (input.neonProjectIds !== undefined) data.neonProjectIds = cleanIds(input.neonProjectIds);
  if (input.vaultwardenGroupId !== undefined) data.vaultwardenGroupId = input.vaultwardenGroupId || null;
  if (input.flyWholeOrg !== undefined) data.flyWholeOrg = input.flyWholeOrg;
  if (input.infraEnabled !== undefined) data.infraEnabled = input.infraEnabled;
  if (input.flyReadToken) data.flyReadTokenEnc = encryptSecret(input.flyReadToken);
  if (input.flyWriteToken) data.flyWriteTokenEnc = encryptSecret(input.flyWriteToken);
  return data;
}

export function infraConfigFromForm(form: FormData): Parameters<typeof buildInfraConfigUpdate>[0] {
  const str = (k: string) => ((form.get(k) as string | null) ?? "").trim();
  return {
    flyOrgSlug: str("flyOrgSlug"),
    flyAppNames: form.getAll("flyAppNames").map(String),
    neonOrgId: str("neonOrgId"),
    neonProjectIds: form.getAll("neonProjectIds").map(String),
    ...(form.has("vaultwardenGroupId") ? { vaultwardenGroupId: str("vaultwardenGroupId") } : {}),
    flyWholeOrg: form.get("flyWholeOrg") != null,
    infraEnabled: form.get("infraEnabled") != null,
    flyReadToken: str("flyReadToken") || undefined,
    flyWriteToken: str("flyWriteToken") || undefined,
  };
}
