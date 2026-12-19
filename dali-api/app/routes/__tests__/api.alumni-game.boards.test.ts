import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));

import { mockedPrisma } from "~/test-utils/prisma";
import { requireLabMemberSession } from "~/lib/auth";
import { DIRECTORY_MAX, loader } from "../api.alumni-game.boards";

const db = mockedPrisma();

const get = async (q?: string) => {
  const res = (await loader({
    request: new Request(`https://os.example/api/alumni-game/boards${q === undefined ? "" : `?q=${encodeURIComponent(q)}`}`),
  } as never)) as Response;
  return { status: res.status, body: res.status === 200 ? await res.json() : null };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "me" } } } as never);
  db.pixelBoardItem.count.mockResolvedValue(2 as never);
  db.user.findMany.mockResolvedValue([
    { id: "u1", firstName: "Ada", lastName: "Lovelace", _count: { pixelBoardItems: 3 } },
    { id: "me", firstName: "Grace", lastName: "Hopper", _count: { pixelBoardItems: 0 } },
  ] as never);
});

describe("GET /api/alumni-game/boards", () => {
  it("rejects a caller without a member session", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: new Response("no", { status: 403 }) } as never);
    expect((await get()).status).toBe(403);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });

  it("lists the lab characters first, then alumni with a pixel self, with how much is pinned", async () => {
    const { body } = await get();
    expect(body.boards.map((b: { key: string }) => b.key)).toEqual(["npc:lorie", "npc:tim", "npc:jules", "u1", "me"]);
    expect(body.boards[0]).toEqual({ key: "npc:lorie", name: "Lorie", kind: "npc", notes: 2, isYou: false });
    expect(body.boards[3]).toEqual({ key: "u1", name: "Ada Lovelace", kind: "alum", notes: 3, isYou: false });
    expect(body.boards[4].isYou).toBe(true);
    expect(db.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { pixelAvatar: { isNot: null } }, take: DIRECTORY_MAX }),
    );
  });

  it("only returns names and counts, never contact details", async () => {
    await get();
    const select = db.user.findMany.mock.calls[0][0]!.select as Record<string, unknown>;
    expect(Object.keys(select).sort()).toEqual(["_count", "firstName", "id", "lastName"]);
  });

  it("searches characters and alumni by name", async () => {
    const { body } = await get("ti");
    expect(body.boards.filter((b: { kind: string }) => b.kind === "npc").map((b: { name: string }) => b.name)).toEqual(["Tim"]);
    expect(db.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          pixelAvatar: { isNot: null },
          OR: [
            { firstName: { contains: "ti", mode: "insensitive" } },
            { lastName: { contains: "ti", mode: "insensitive" } },
          ],
        },
      }),
    );
  });
});
