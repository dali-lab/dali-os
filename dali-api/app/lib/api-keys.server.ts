import { createHash, randomBytes } from "node:crypto";
import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "~/lib/http-error";
import { currentTerm, isAdmin, isLabMemberOrAlum } from "~/lib/roles";

export const MAX_KEYS_PER_OWNER = 10;
import { PERSONAL_EXPIRY_CHOICES, SERVICE_EXPIRY_CHOICES, type KeyExpiryChoice } from "~/lib/api-key-expiry-choices";

export { PERSONAL_EXPIRY_CHOICES, SERVICE_EXPIRY_CHOICES, type KeyExpiryChoice };
export const KEY_EXPIRY_CHOICES = SERVICE_EXPIRY_CHOICES;
export type KeyAccess = "read" | "write";
export type KeyOwner = { kind: "user"; userId: string } | { kind: "serviceAccount"; serviceAccountId: string };

export const PERSONAL_KEY_PREFIX = "dali_pat_";
export const SERVICE_KEY_PREFIX = "dali_sak_";
const DISPLAY_PREFIX_LENGTH = PERSONAL_KEY_PREFIX.length + 4;
const DAY_MS = 86_400_000;

export const SCOPES_BY_ACCESS: Record<KeyAccess, string[]> = {
  read: ["mcp:read"],
  write: ["mcp:read", "mcp:write"],
};

export function hashApiKey(raw: string): string {
  return createHash("sha256").update(raw).digest("base64url");
}

export function keyKindOf(raw: string): "personal" | "service" | null {
  if (raw.startsWith(PERSONAL_KEY_PREFIX)) return "personal";
  if (raw.startsWith(SERVICE_KEY_PREFIX)) return "service";
  return null;
}

export function generateApiKey(kind: "personal" | "service"): { raw: string; prefix: string; hash: string } {
  const raw = (kind === "personal" ? PERSONAL_KEY_PREFIX : SERVICE_KEY_PREFIX) + randomBytes(32).toString("base64url");
  return { raw, prefix: raw.slice(0, DISPLAY_PREFIX_LENGTH), hash: hashApiKey(raw) };
}

export async function resolveExpiry(choice: KeyExpiryChoice, now = new Date()): Promise<Date | null> {
  if (choice === "never") return null;
  if (choice === "1y") return new Date(now.getTime() + 365 * DAY_MS);
  if (choice === "30d") return new Date(now.getTime() + 30 * DAY_MS);
  if (choice === "90d") return new Date(now.getTime() + 90 * DAY_MS);
  const term = await currentTerm();
  if (!term || term.endDate <= now) throw new BadRequestError("There is no current term to expire a key at the end of.");
  return term.endDate;
}

export type ApiKeyStatus = "active" | "expired" | "revoked";

export type ApiKeyView = {
  id: string;
  name: string;
  prefix: string;
  access: KeyAccess;
  scopes: string[];
  createdAt: Date;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  lastUsedIp: string | null;
  revokedAt: Date | null;
  status: ApiKeyStatus;
};

type KeyRow = Omit<ApiKeyView, "access" | "status"> & { hash?: string };

export function toApiKeyView(row: KeyRow, now = new Date()): ApiKeyView {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    access: row.scopes.includes("mcp:write") ? "write" : "read",
    scopes: row.scopes,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    lastUsedAt: row.lastUsedAt,
    lastUsedIp: row.lastUsedIp,
    revokedAt: row.revokedAt,
    status: row.revokedAt ? "revoked" : row.expiresAt && row.expiresAt <= now ? "expired" : "active",
  };
}

const ownerWhere = (owner: KeyOwner) =>
  owner.kind === "user" ? { userId: owner.userId } : { serviceAccountId: owner.serviceAccountId };

export type CreateApiKeyInput = {
  owner: KeyOwner;
  createdById: string;
  name: string;
  access?: KeyAccess;
  expiry: KeyExpiryChoice;
  request?: Request;
  now?: Date;
};

export async function createApiKey(input: CreateApiKeyInput): Promise<{ key: ApiKeyView; raw: string }> {
  const { owner, createdById, request } = input;
  const now = input.now ?? new Date();
  const access = input.access ?? "read";
  const name = input.name.trim();
  if (!name) throw new BadRequestError("Give the key a name.");
  if (name.length > 80) throw new BadRequestError("Key names can be at most 80 characters.");
  const allowed: readonly string[] = owner.kind === "user" ? PERSONAL_EXPIRY_CHOICES : SERVICE_EXPIRY_CHOICES;
  if (!allowed.includes(input.expiry)) {
    throw new BadRequestError(
      (SERVICE_EXPIRY_CHOICES as readonly string[]).includes(input.expiry)
        ? "Personal keys expire in 30 days, 90 days or at the end of the term."
        : "Choose when the key expires.",
    );
  }

  if (owner.kind === "user") {
    if (!(await isLabMemberOrAlum(owner.userId))) throw new ForbiddenError("Only members and alumni can create API keys.");
    if (createdById !== owner.userId) throw new ForbiddenError("Personal keys are created by their owner.");
  } else {
    const account = await prisma.serviceAccount.findUnique({
      where: { id: owner.serviceAccountId },
      select: { policy: true, disabledAt: true },
    });
    if (!account) throw new NotFoundError("Service account not found.");
    if (account.disabledAt) throw new ConflictError("This service account is turned off.");
    if (!(await isAdmin(createdById))) throw new ForbiddenError("Only admins can create service account keys.");
    if (access === "write" && account.policy !== "project") {
      throw new BadRequestError("Only project service accounts can have keys that write.");
    }
  }

  const expiresAt = await resolveExpiry(input.expiry, now);
  const generated = generateApiKey(owner.kind === "user" ? "personal" : "service");
  const where = ownerWhere(owner);
  const lockKey = `api-key-cap:${owner.kind === "user" ? owner.userId : owner.serviceAccountId}`;

  const row = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    const active = await tx.apiKey.count({
      where: { ...where, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    });
    if (active >= MAX_KEYS_PER_OWNER) {
      throw new ConflictError(`At most ${MAX_KEYS_PER_OWNER} keys can be active at once. Revoke one first.`);
    }
    return tx.apiKey.create({
      data: {
        name,
        prefix: generated.prefix,
        hash: generated.hash,
        scopes: SCOPES_BY_ACCESS[access],
        ...where,
        createdById,
        expiresAt,
      },
    });
  });

  await logAuditEvent({
    action: "api_key.create",
    userId: createdById,
    targetId: row.id,
    metadata: { ...where, scopes: row.scopes, expiresAt: expiresAt?.toISOString() ?? null, prefix: row.prefix },
    request,
  });
  return { key: toApiKeyView(row, now), raw: generated.raw };
}

export async function listApiKeys(owner: KeyOwner, now = new Date()): Promise<ApiKeyView[]> {
  const rows = await prisma.apiKey.findMany({ where: ownerWhere(owner), orderBy: { createdAt: "desc" } });
  return rows.map((r) => toApiKeyView(r, now));
}

export async function revokeApiKey(args: { keyId: string; actorUserId: string; request?: Request }): Promise<void> {
  const key = await prisma.apiKey.findUnique({
    where: { id: args.keyId },
    select: { id: true, userId: true, serviceAccountId: true, revokedAt: true },
  });
  if (!key) throw new NotFoundError("Key not found.");
  const allowed = key.userId ? key.userId === args.actorUserId || (await isAdmin(args.actorUserId)) : await isAdmin(args.actorUserId);
  if (!allowed) throw new NotFoundError("Key not found.");
  if (key.revokedAt) return;
  const { count } = await prisma.apiKey.updateMany({
    where: { id: key.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (count === 0) return;
  await logAuditEvent({
    action: "api_key.revoke",
    userId: args.actorUserId,
    targetId: key.id,
    metadata: key.userId ? { userId: key.userId } : { serviceAccountId: key.serviceAccountId },
    request: args.request,
  });
}
