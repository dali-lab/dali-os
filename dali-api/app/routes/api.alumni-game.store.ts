import type { Route } from "./+types/api.alumni-game.store";
import { prisma } from "~/lib/db.server";
import { requireLabMemberSession } from "~/lib/auth";
import { storeEntry } from "~/components/alumni-game/pixel-avatar";

export async function action({ request }: Route.ActionArgs) {
  const session = await requireLabMemberSession(request);
  if (!session.ok) return session.response;
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const body = (await request.json().catch(() => null)) as { item?: unknown } | null;
  const entry = storeEntry(body?.item);
  if (!entry) return Response.json({ error: "That isn't in the store." }, { status: 400 });

  const userId = session.auth.user.sub;
  const { count } = await prisma.pixelAvatar.updateMany({
    where: { userId, coins: { gte: entry.price }, NOT: { owned: { has: entry.id } } },
    data: { coins: { decrement: entry.price }, owned: { push: entry.id } },
  });
  const row = await prisma.pixelAvatar.findUnique({ where: { userId }, select: { coins: true, owned: true } });
  if (!row) return Response.json({ error: "Save your pixel self first, then you can shop." }, { status: 409 });
  if (count === 0 && !row.owned.includes(entry.id)) {
    return Response.json({ error: "Not enough coins yet.", coins: row.coins, owned: row.owned }, { status: 400 });
  }
  return Response.json({ ok: true, coins: row.coins, owned: row.owned });
}
