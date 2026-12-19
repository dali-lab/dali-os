import type { Route } from "./+types/api.alumni-game.guide";
import { prisma } from "~/lib/db.server";
import { requireLabMemberSession } from "~/lib/auth";
import { GUIDE_REWARD } from "~/components/alumni-game/lorie";

export async function action({ request }: Route.ActionArgs) {
  const session = await requireLabMemberSession(request);
  if (!session.ok) return session.response;
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  const userId = session.auth.user.sub;
  const { count } = await prisma.pixelAvatar.updateMany({
    where: { userId, guideDoneAt: null },
    data: { guideDoneAt: new Date(), coins: { increment: GUIDE_REWARD } },
  });
  const row = await prisma.pixelAvatar.findUnique({ where: { userId }, select: { coins: true } });
  if (!row) return Response.json({ error: "Save your pixel self first." }, { status: 409 });
  return Response.json({ ok: true, rewarded: count > 0 ? GUIDE_REWARD : 0, coins: row.coins });
}
