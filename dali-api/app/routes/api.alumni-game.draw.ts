import type { Route } from "./+types/api.alumni-game.draw";
import { prisma } from "~/lib/db.server";
import { requireLabMemberSession } from "~/lib/auth";
import { DRAW_COST, pickDraw } from "~/components/alumni-game/lucky-draw";

export async function action({ request }: Route.ActionArgs) {
  const session = await requireLabMemberSession(request);
  if (!session.ok) return session.response;
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const userId = session.auth.user.sub;
  return prisma.$transaction(async (tx) => {
    const row = await tx.pixelAvatar.findUnique({ where: { userId }, select: { coins: true, owned: true } });
    if (!row) return Response.json({ error: "Save your pixel self first, then you can draw." }, { status: 409 });
    const prize = pickDraw(row.owned, Math.random(), Math.random());
    if (!prize) return Response.json({ error: "You own everything in the machine." }, { status: 400 });
    const { count } = await tx.pixelAvatar.updateMany({
      where: { userId, coins: { gte: DRAW_COST }, NOT: { owned: { has: prize.id } } },
      data: { coins: { decrement: DRAW_COST }, owned: { push: prize.id } },
    });
    if (count === 0) {
      return Response.json({ error: "Not enough coins yet.", coins: row.coins, owned: row.owned }, { status: 400 });
    }
    return Response.json({
      ok: true,
      prize: { id: prize.id, label: prize.label, rarity: prize.rarity },
      coins: row.coins - DRAW_COST,
      owned: [...row.owned, prize.id],
    });
  });
}
