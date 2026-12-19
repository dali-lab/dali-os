import { redirect } from "react-router";
import { requireAuth } from "~/lib/auth";
import { pickSafeLoginNext, redirectToLogin } from "~/lib/login-next";
import { prisma } from "~/lib/db.server";
import { readOnlyRoles } from "~/lib/read-only-roles.server";
import { canEnterPixelLab } from "~/lib/pixel-lab-access.server";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { STARTING_COINS, storedAvatar, wornItems } from "~/components/alumni-game/pixel-avatar";

export async function loadWardrobe(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const userId = auth.user.sub;
  const roles = await readOnlyRoles(userId, request);
  if (!(await canEnterPixelLab(userId, roles, request))) return redirect("/");

  const [avatar, journeys] = await Promise.all([
    prisma.pixelAvatar.findUnique({
      where: { userId },
      select: { skinTone: true, eyeColor: true, hairColor: true, hairstyle: true, outfit: true, bottom: true, shoes: true, face: true, item: true, items: true, coins: true, owned: true },
    }),
    isFeatureEnabled("onboarding-journeys", userId, roles, request),
  ]);
  const next = pickSafeLoginNext(new URL(request.url).searchParams.get("next"));
  const config = avatar
    ? { skinTone: avatar.skinTone, eyeColor: avatar.eyeColor, hairColor: avatar.hairColor, hairstyle: avatar.hairstyle, outfit: avatar.outfit, bottom: avatar.bottom, shoes: avatar.shoes, face: avatar.face, items: wornItems(avatar) }
    : null;
  return {
    avatar: storedAvatar(config),
    coins: avatar?.coins ?? STARTING_COINS,
    owned: avatar?.owned ?? [],
    journeys,
    next,
  };
}

export type WardrobeData = Exclude<Awaited<ReturnType<typeof loadWardrobe>>, Response>;
