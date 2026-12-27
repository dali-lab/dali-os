import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));

import { mockedPrisma } from "~/test-utils/prisma";
import { requireLabMemberSession } from "~/lib/auth";
import { BOARD_MAX, BOARD_PER_AUTHOR, NOTE_MAX } from "~/components/alumni-game/social";
import { action, loader } from "../api.alumni-game.board";

const db = mockedPrisma();

const get = (user?: string) =>
  loader({
    request: new Request(`https://os.example/api/alumni-game/board${user === undefined ? "" : `?board=${user}`}`),
  } as never) as Promise<Response>;

const post = (body: unknown, method = "POST") =>
  action({
    request: new Request("https://os.example/api/alumni-game/board", {
      method,
      body: method === "POST" ? JSON.stringify(body) : undefined,
      headers: { "Content-Type": "application/json" },
    }),
  } as never) as Promise<Response>;

const row = (over: Record<string, unknown> = {}) => ({
  id: "i1",
  boardId: "owner",
  authorId: "u2",
  text: "hi",
  sticker: null,
  color: "yellow",
  x: 0.5,
  y: 0.5,
  createdAt: new Date("2026-12-19T12:00:00Z"),
  author: { firstName: "Grace" },
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "me" } } } as never);
  db.user.findFirst.mockResolvedValue({ id: "owner", firstName: "Ada" } as never);
  db.pixelBoardItem.count.mockResolvedValue(0 as never);
});

describe("GET /api/alumni-game/board", () => {
  it("rejects a caller without a member session", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: new Response("no", { status: 403 }) } as never);
    expect((await get("owner")).status).toBe(403);
    expect(db.pixelBoardItem.findMany).not.toHaveBeenCalled();
  });

  it("only opens boards of people who made a pixel self", async () => {
    db.user.findFirst.mockResolvedValue(null as never);
    expect((await get("ghost")).status).toBe(404);
    expect(db.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "ghost", pixelAvatar: { isNot: null } } }),
    );
    expect((await get()).status).toBe(404);
  });

  it("lists the board oldest first, with who wrote each item and what the viewer may remove", async () => {
    db.pixelBoardItem.findMany.mockResolvedValue([
      row(),
      row({ id: "i2", authorId: "me", text: null, sticker: "heart", color: null, author: { firstName: "Me" } }),
    ] as never);
    const body = await (await get("owner")).json();
    expect(db.pixelBoardItem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { boardId: "owner" }, orderBy: { createdAt: "asc" }, take: BOARD_MAX }),
    );
    expect(body.owner).toEqual({ id: "owner", name: "Ada", isYou: false });
    expect(body.items.map((i: { id: string; canRemove: boolean; author: { name: string } }) => [i.id, i.canRemove, i.author.name])).toEqual([
      ["i1", false, "Grace"],
      ["i2", true, "Me"],
    ]);
    expect(body.canAdd).toBe(true);
  });

  it("lets the owner take down anything on their own board", async () => {
    db.user.findFirst.mockResolvedValue({ id: "me", firstName: "Me" } as never);
    db.pixelBoardItem.findMany.mockResolvedValue([row({ boardId: "me" })] as never);
    const body = await (await get("me")).json();
    expect(body.owner.isYou).toBe(true);
    expect(body.items[0].canRemove).toBe(true);
  });

  it("stops offering to add once the viewer has used their share", async () => {
    db.pixelBoardItem.findMany.mockResolvedValue(
      Array.from({ length: BOARD_PER_AUTHOR }, (_, i) => row({ id: `i${i}`, authorId: "me" })) as never,
    );
    expect((await (await get("owner")).json()).canAdd).toBe(false);
  });
});

describe("POST /api/alumni-game/board", () => {
  it("rejects a caller without a member session, and non-POST methods", async () => {
    expect((await post(undefined, "PUT")).status).toBe(405);
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: new Response("no", { status: 403 }) } as never);
    expect((await post({ intent: "add", board: "owner", text: "hi", x: 0.5, y: 0.5 })).status).toBe(403);
    expect(db.pixelBoardItem.create).not.toHaveBeenCalled();
  });

  it("pins a note in the chosen color and spot", async () => {
    db.pixelBoardItem.create.mockResolvedValue(row({ authorId: "me", color: "mint", text: "miss you all" }) as never);
    const res = await post({ intent: "add", board: "owner", text: "  miss   you all ", color: "mint", x: 0.2, y: 0.3 });
    expect(res.status).toBe(200);
    expect(db.pixelBoardItem.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { boardId: "owner", authorId: "me", x: 0.2, y: 0.3, text: "miss you all", color: "mint" } }),
    );
    expect((await res.json()).item).toEqual(expect.objectContaining({ text: "miss you all", canRemove: true }));
  });

  it("falls back to a yellow note for an unknown color, and keeps spots on the board", async () => {
    db.pixelBoardItem.create.mockResolvedValue(row() as never);
    await post({ intent: "add", board: "owner", text: "hi", color: "plaid", x: 4, y: -1 });
    expect(db.pixelBoardItem.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ color: "yellow", x: 0.95, y: 0.05 }) }),
    );
  });

  it("places a sticker", async () => {
    db.pixelBoardItem.create.mockResolvedValue(row({ text: null, sticker: "pizza" }) as never);
    expect((await post({ intent: "add", board: "owner", sticker: "pizza", x: 0.5, y: 0.5 })).status).toBe(200);
    expect(db.pixelBoardItem.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { boardId: "owner", authorId: "me", x: 0.5, y: 0.5, sticker: "pizza" } }),
    );
  });

  it("rejects empty, long or mixed items, unknown stickers and missing spots", async () => {
    for (const bad of [
      { text: "   " },
      { text: "x".repeat(NOTE_MAX + 1) },
      { text: "hi", sticker: "heart" },
      { sticker: "skull" },
      {},
      { text: "hi", x: "left" },
    ]) {
      expect((await post({ intent: "add", board: "owner", x: 0.5, y: 0.5, ...bad })).status).toBe(400);
    }
    expect((await post({ intent: "shout" })).status).toBe(400);
    expect(db.pixelBoardItem.create).not.toHaveBeenCalled();
  });

  it("won't write on a board that doesn't exist", async () => {
    db.user.findFirst.mockResolvedValue(null as never);
    expect((await post({ intent: "add", board: "ghost", text: "hi", x: 0.5, y: 0.5 })).status).toBe(404);
    expect(db.pixelBoardItem.create).not.toHaveBeenCalled();
  });

  it("caps what one person can leave on a board, and the board itself", async () => {
    db.pixelBoardItem.count.mockResolvedValueOnce(BOARD_PER_AUTHOR as never).mockResolvedValueOnce(BOARD_PER_AUTHOR as never);
    expect((await post({ intent: "add", board: "owner", text: "hi", x: 0.5, y: 0.5 })).status).toBe(409);
    db.pixelBoardItem.count.mockResolvedValueOnce(0 as never).mockResolvedValueOnce(BOARD_MAX as never);
    const full = await post({ intent: "add", board: "owner", text: "hi", x: 0.5, y: 0.5 });
    expect(full.status).toBe(409);
    expect((await full.json()).error).toBe("This board is full.");
    expect(db.pixelBoardItem.create).not.toHaveBeenCalled();
  });

  it("removes only the caller's own items or anything on the caller's board", async () => {
    db.pixelBoardItem.deleteMany.mockResolvedValue({ count: 1 } as never);
    expect((await post({ intent: "remove", id: "i1" })).status).toBe(200);
    expect(db.pixelBoardItem.deleteMany).toHaveBeenCalledWith({
      where: { id: "i1", OR: [{ authorId: "me" }, { boardId: "me" }] },
    });
    db.pixelBoardItem.deleteMany.mockResolvedValue({ count: 0 } as never);
    expect((await post({ intent: "remove", id: "someone-elses" })).status).toBe(404);
    expect((await post({ intent: "remove" })).status).toBe(400);
  });
});

describe("lab characters' boards", () => {
  it("opens Tim's board by its npc key without looking up a user", async () => {
    db.pixelBoardItem.findMany.mockResolvedValue([row({ boardId: null, npcId: "tim" })] as never);
    const body = await (await get("npc:tim")).json();
    expect(db.user.findFirst).not.toHaveBeenCalled();
    expect(db.pixelBoardItem.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { npcId: "tim" } }));
    expect(body.owner).toEqual({ id: "npc:tim", name: "Tim", isYou: false });
  });

  it("has no board for a character that isn't in the lab", async () => {
    expect((await get("npc:bob")).status).toBe(404);
    expect((await post({ intent: "add", board: "npc:bob", x: 0.5, y: 0.5, sticker: "star" })).status).toBe(404);
  });

  it("pins onto a character's board, counting shares against that board", async () => {
    db.pixelBoardItem.create.mockResolvedValue(row({ boardId: null, npcId: "lorie", authorId: "me", text: null, sticker: "star" }) as never);
    expect((await post({ intent: "add", board: "npc:lorie", x: 0.5, y: 0.5, sticker: "star" })).status).toBe(200);
    expect(db.pixelBoardItem.count).toHaveBeenCalledWith({ where: { npcId: "lorie", authorId: "me" } });
    expect(db.pixelBoardItem.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ npcId: "lorie", authorId: "me", sticker: "star" }) }),
    );
  });

  it("lets only the author take things down from a character's board", async () => {
    db.pixelBoardItem.findMany.mockResolvedValue([row({ boardId: null, npcId: "tim" })] as never);
    const body = await (await get("npc:tim")).json();
    expect(body.items[0].canRemove).toBe(false);
  });
});
