import type { ServiceAccountPolicy } from "~/generated/prisma/client";
import { parseBearerHeader } from "~/lib/cookies";
import { prisma } from "~/lib/db.server";
import { apiError } from "~/lib/api-v1.server";
import { hashApiKey, keyKindOf } from "~/lib/api-keys.server";
import { recordApiKeyUsage } from "~/lib/api-key-usage.server";
import { checkRateLimit, getClientIp, isRateLimited } from "~/lib/rate-limit";

export const FAILED_KEY_CHECK_LIMIT = { max: 30, windowMs: 10 * 60_000 };
export const LAST_USED_INTERVAL_MS = 60_000;

export type ApiKeySurface = "tools" | "public";

export type ApiKeyAuthSuccess = {
  ok: true;
  keyId: string;
  keyName: string;
  scopes: string[];
  user: {
    id: string;
    daliEmail: string | null;
    dartmouthEmail: string | null;
    netId: string | null;
    firstName: string;
    lastName: string;
  };
  serviceAccount: { id: string; policy: ServiceAccountPolicy; projectId: string | null } | null;
};

export type ApiKeyAuthResult = ApiKeyAuthSuccess | { ok: false; response: Response };

const USER_SELECT = {
  id: true,
  daliEmail: true,
  dartmouthEmail: true,
  netId: true,
  firstName: true,
  lastName: true,
  isService: true,
} as const;

function unauthorized(message: string): ApiKeyAuthResult {
  return {
    ok: false,
    response: apiError(401, message, { "WWW-Authenticate": 'Bearer realm="dali-os-api"' }),
  };
}

function unknownKey(request: Request, message: string): ApiKeyAuthResult {
  if (isRateLimited(failKey(request), FAILED_KEY_CHECK_LIMIT)) {
    return { ok: false, response: apiError(429, "Too many failed attempts. Try again later.", { "Retry-After": "600" }) };
  }
  checkRateLimit(request, FAILED_KEY_CHECK_LIMIT, failKey(request));
  return unauthorized(message);
}

const failKey = (request: Request) => `apikey-fail:${getClientIp(request)}`;

export async function authenticateApiKey(
  request: Request,
  opts: { surface: ApiKeySurface } = { surface: "tools" },
): Promise<ApiKeyAuthResult> {
  const raw = parseBearerHeader(request);
  const kind = raw ? keyKindOf(raw) : null;
  if (!raw || !kind) return unknownKey(request, "Send an API key as a Bearer token.");

  const key = await prisma.apiKey.findUnique({
    where: { hash: hashApiKey(raw) },
    include: {
      user: { select: USER_SELECT },
      serviceAccount: { include: { user: { select: USER_SELECT } } },
    },
  });
  const now = new Date();
  if (!key) return unknownKey(request, "This API key is not valid.");
  if (key.revokedAt || (key.expiresAt && key.expiresAt <= now)) return unauthorized("This API key is not valid.");

  let user: NonNullable<typeof key.user> | null = null;
  let serviceAccount: ApiKeyAuthSuccess["serviceAccount"] = null;
  if (key.serviceAccount) {
    const account = key.serviceAccount;
    if (kind !== "service" || account.disabledAt || !account.user.isService) {
      return unauthorized("This API key is not valid.");
    }
    user = account.user;
    serviceAccount = { id: account.id, policy: account.policy, projectId: account.projectId };
  } else if (key.user) {
    if (kind !== "personal" || key.user.isService) return unauthorized("This API key is not valid.");
    const member = await prisma.dALIMember.findUnique({ where: { userId: key.user.id }, select: { id: true } });
    if (!member) return unauthorized("This API key is not valid.");
    user = key.user;
  }
  if (!user) return unauthorized("This API key is not valid.");

  const isPublicKey = serviceAccount?.policy === "public_site";
  if ((opts.surface === "public") !== isPublicKey) return unauthorized("This API key is not valid here.");

  if (!key.lastUsedAt || now.getTime() - key.lastUsedAt.getTime() >= LAST_USED_INTERVAL_MS) {
    prisma.apiKey
      .updateMany({
        where: {
          id: key.id,
          OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: new Date(now.getTime() - LAST_USED_INTERVAL_MS) } }],
        },
        data: { lastUsedAt: now, lastUsedIp: getClientIp(request) },
      })
      .catch(() => {});
  }

  recordApiKeyUsage(key.id, request.url, now).catch(() => {});

  const { isService: _isService, ...person } = user;
  return { ok: true, keyId: key.id, keyName: key.name, scopes: key.scopes, user: person, serviceAccount };
}
