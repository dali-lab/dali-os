import type { Route } from "./+types/api.alumni-game.avatar";
import { prisma } from "~/lib/db.server";
import { requireLabMemberSession } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { markLabStepIfUnset } from "~/alumni/lib/alumni-onboarding.server";
import { claimCoinGrants } from "~/lib/coin-earnings.server";
import { isAvatarConfig, storeEntry, unownedParts, wornItems } from "~/components/alumni-game/pixel-avatar";

export async function action({ request }: Route.ActionArgs) {
  const session = await requireLabMemberSession(request);
  if (!session.ok) return session.response;
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const body = await request.json().catch(() => null);
  if (!isAvatarConfig(body)) {
    return Response.json({ error: "Invalid avatar" }, { status: 400 });
  }

  const userId = session.auth.user.sub;
  const owned = (await prisma.pixelAvatar.findUnique({ where: { userId }, select: { owned: true } }))?.owned ?? [];
  const missing = unownedParts(body, owned);
  if (missing.length > 0) {
    const names = missing.map((id) => storeEntry(id)?.label ?? id).join(", ");
    return Response.json({ error: `Buy ${names} in the store first.` }, { status: 400 });
  }
  const data = {
    skinTone: body.skinTone,
    eyeColor: body.eyeColor,
    hairColor: body.hairColor,
    hairstyle: body.hairstyle,
    outfit: body.outfit ?? "dali",
    bottom: body.bottom ?? "pants",
    shoes: body.shoes ?? "sneakers",
    face: body.face ?? "default",
    items: wornItems(body),
    item: wornItems(body)[0] ?? "none",
  };
  await prisma.pixelAvatar.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
  await claimCoinGrants(userId, new Date());
  if ((await getUserRoles(userId, request)).hasAlumniView) await markLabStepIfUnset(userId);
  return Response.json({ ok: true });
}
