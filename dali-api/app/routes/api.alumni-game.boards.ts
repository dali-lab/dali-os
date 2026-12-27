import type { Route } from "./+types/api.alumni-game.boards";
import { prisma } from "~/lib/db.server";
import { requireLabMemberSession } from "~/lib/auth";
import { NPCS } from "~/components/alumni-game/lab-data";

export const DIRECTORY_MAX = 40;

export type BoardListing = { key: string; name: string; kind: "npc" | "alum"; notes: number; isYou: boolean };

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireLabMemberSession(request);
  if (!session.ok) return session.response;
  const viewer = session.auth.user.sub;
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 60);
  const match = (name: string) => name.toLowerCase().includes(q.toLowerCase());

  const npcs = NPCS.filter((n) => match(n.name));
  const [npcCounts, people] = await Promise.all([
    Promise.all(npcs.map((n) => prisma.pixelBoardItem.count({ where: { npcId: n.id } }))),
    prisma.user.findMany({
      where: {
        pixelAvatar: { isNot: null },
        ...(q
          ? {
              OR: [
                { firstName: { contains: q, mode: "insensitive" as const } },
                { lastName: { contains: q, mode: "insensitive" as const } },
              ],
            }
          : {}),
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      take: DIRECTORY_MAX,
      select: { id: true, firstName: true, lastName: true, _count: { select: { pixelBoardItems: true } } },
    }),
  ]);

  const boards: BoardListing[] = [
    ...npcs.map((n, i) => ({ key: `npc:${n.id}`, name: n.name, kind: "npc" as const, notes: npcCounts[i], isYou: false })),
    ...people.map((p) => ({
      key: p.id,
      name: `${p.firstName} ${p.lastName}`.trim(),
      kind: "alum" as const,
      notes: p._count.pixelBoardItems,
      isYou: p.id === viewer,
    })),
  ];
  return Response.json({ boards });
}
