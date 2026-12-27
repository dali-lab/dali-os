import type { Route } from "./+types/api.alumni-game.board";
import { prisma } from "~/lib/db.server";
import { requireLabMemberSession } from "~/lib/auth";
import {
  BOARD_MAX,
  BOARD_PER_AUTHOR,
  boardSpot,
  isNoteColor,
  isSticker,
  noteText,
} from "~/components/alumni-game/social";
import { NPCS } from "~/components/alumni-game/lab-data";

const ITEM_SELECT = {
  id: true,
  boardId: true,
  authorId: true,
  text: true,
  sticker: true,
  color: true,
  x: true,
  y: true,
  createdAt: true,
  author: { select: { firstName: true } },
} as const;

type Row = {
  id: string;
  boardId: string | null;
  authorId: string;
  text: string | null;
  sticker: string | null;
  color: string | null;
  x: number;
  y: number;
  createdAt: Date;
  author: { firstName: string };
};

function shape(row: Row, viewer: string) {
  return {
    id: row.id,
    text: row.text,
    sticker: row.sticker,
    color: row.color,
    x: row.x,
    y: row.y,
    createdAt: row.createdAt.toISOString(),
    author: { id: row.authorId, name: row.author.firstName },
    canRemove: row.authorId === viewer || (row.boardId !== null && row.boardId === viewer),
  };
}

type Board = { key: string; name: string; userId: string | null; where: { boardId: string } | { npcId: string } };

// Lab characters' boards are keyed "npc:<id>"; only people who have made a pixel self have one.
async function findBoard(key: unknown): Promise<Board | null> {
  if (typeof key !== "string" || key.length === 0 || key.length > 64) return null;
  if (key.startsWith("npc:")) {
    const npc = NPCS.find((n) => `npc:${n.id}` === key);
    return npc ? { key, name: npc.name, userId: null, where: { npcId: npc.id } } : null;
  }
  const user = await prisma.user.findFirst({
    where: { id: key, pixelAvatar: { isNot: null } },
    select: { id: true, firstName: true },
  });
  return user ? { key: user.id, name: user.firstName, userId: user.id, where: { boardId: user.id } } : null;
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireLabMemberSession(request);
  if (!session.ok) return session.response;
  const viewer = session.auth.user.sub;
  const owner = await findBoard(new URL(request.url).searchParams.get("board"));
  if (!owner) return Response.json({ error: "That board doesn't exist." }, { status: 404 });
  const rows = await prisma.pixelBoardItem.findMany({
    where: owner.where,
    orderBy: { createdAt: "asc" },
    take: BOARD_MAX,
    select: ITEM_SELECT,
  });
  const mine = rows.filter((r) => r.authorId === viewer).length;
  return Response.json({
    owner: { id: owner.key, name: owner.name, isYou: owner.userId === viewer },
    items: rows.map((r) => shape(r, viewer)),
    canAdd: mine < BOARD_PER_AUTHOR && rows.length < BOARD_MAX,
  });
}

export async function action({ request }: Route.ActionArgs) {
  const session = await requireLabMemberSession(request);
  if (!session.ok) return session.response;
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const viewer = session.auth.user.sub;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;

  if (body?.intent === "remove") {
    if (typeof body.id !== "string") return Response.json({ error: "Pick something to take down." }, { status: 400 });
    const { count } = await prisma.pixelBoardItem.deleteMany({
      where: { id: body.id, OR: [{ authorId: viewer }, { boardId: viewer }] },
    });
    if (count === 0) return Response.json({ error: "You can only take down your own notes, or anything on your board." }, { status: 404 });
    return Response.json({ ok: true });
  }

  if (body?.intent !== "add") return Response.json({ error: "Unknown request." }, { status: 400 });
  const x = boardSpot(body.x);
  const y = boardSpot(body.y);
  const text = body.text === undefined ? null : noteText(body.text);
  const sticker = isSticker(body.sticker) ? body.sticker : null;
  if (x === null || y === null || (text === null) === (sticker === null) || (body.text !== undefined && text === null)) {
    return Response.json({ error: "Write a short note or pick a sticker." }, { status: 400 });
  }
  const owner = await findBoard(body.board);
  if (!owner) return Response.json({ error: "That board doesn't exist." }, { status: 404 });

  const [mine, total] = await Promise.all([
    prisma.pixelBoardItem.count({ where: { ...owner.where, authorId: viewer } }),
    prisma.pixelBoardItem.count({ where: owner.where }),
  ]);
  if (mine >= BOARD_PER_AUTHOR) {
    return Response.json({ error: `You've left ${BOARD_PER_AUTHOR} things here already. Take one down to add more.` }, { status: 409 });
  }
  if (total >= BOARD_MAX) return Response.json({ error: "This board is full." }, { status: 409 });

  const row = await prisma.pixelBoardItem.create({
    data: {
      ...owner.where,
      authorId: viewer,
      x,
      y,
      ...(text !== null ? { text, color: isNoteColor(body.color) ? body.color : "yellow" } : { sticker }),
    },
    select: ITEM_SELECT,
  });
  return Response.json({ ok: true, item: shape(row, viewer) });
}
