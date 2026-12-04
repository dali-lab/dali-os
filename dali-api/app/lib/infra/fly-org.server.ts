import { prisma } from "~/lib/db.server";
import { encryptSecret } from "./crypto.server";
import * as fly from "./fly.server";

export type FlyTokenCheck = { ok: true; apps: number } | { ok: false; status: 400 | 502; error: string };

export async function verifyFlyOrgToken(token: string, orgSlug: string): Promise<FlyTokenCheck> {
  try {
    const apps = await fly.listApps(token, orgSlug);
    return { ok: true, apps: apps.length };
  } catch (err) {
    if (err instanceof fly.FlyApiError && [401, 403, 404].includes(err.status)) {
      return {
        ok: false,
        status: 400,
        error: `Fly didn't accept this token for ${orgSlug}. It needs to be an org token for that org.`,
      };
    }
    return { ok: false, status: 502, error: "Fly couldn't be reached to check the token. Try again." };
  }
}

export async function saveFlyOrgToken(orgSlug: string, token: string, userId: string): Promise<{ replaced: boolean }> {
  const existing = await prisma.infraFlyOrgToken.findUnique({ where: { orgSlug }, select: { orgSlug: true } });
  const tokenEnc = encryptSecret(token);
  await prisma.infraFlyOrgToken.upsert({
    where: { orgSlug },
    create: { orgSlug, tokenEnc, createdById: userId },
    update: { tokenEnc, createdById: userId },
  });
  return { replaced: !!existing };
}
