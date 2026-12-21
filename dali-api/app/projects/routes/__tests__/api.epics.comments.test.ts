import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireLabMemberSession: vi.fn(),
  requireProjectEditAccess: vi.fn(),
  forbidden: () => Response.json({ error: "Forbidden" }, { status: 403 }),
}));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    epic: { findUnique: vi.fn() },
    epicComment: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/cors", () => ({ withCors: (_r: Request, res: Response) => res, handlePreflight: () => null }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async () => null) }));
vi.mock("~/projects/lib/board-access.server", () => ({ canReadBoardKind: vi.fn() }));

import { requireLabMemberSession, requireProjectEditAccess } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { canReadBoardKind } from "~/projects/lib/board-access.server";
import { action as commentsAction, loader as commentsLoader } from "~/projects/routes/api.epics.$id.comments";
import { action as commentAction } from "~/projects/routes/api.epic-comments.$id";

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as {
  epic: { findUnique: Fn };
  epicComment: { findMany: Fn; findUnique: Fn; create: Fn; update: Fn; delete: Fn };
  $transaction: Fn;
};

const req = (method: string, body?: unknown) =>
  new Request("http://localhost/x", { method, body: body === undefined ? undefined : JSON.stringify(body) });
const call = (fn: unknown, request: Request, id = "e1") =>
  (fn as (a: unknown) => Promise<Response>)({ request, params: { id } });

const author = { id: "u1", firstName: "Ada", lastName: "Park", photoUrl: null };
const commentRow = { id: "c1", body: "hello", createdAt: new Date("2026-10-07T12:00:00Z"), author };
const shaped = {
  id: "c1",
  body: "hello",
  createdAt: "2026-10-07T12:00:00.000Z",
  author: { id: "u1", name: "Ada Park", photoUrl: null },
};

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  vi.mocked(canReadBoardKind).mockResolvedValue(true);
  db.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "p1", project: { kind: "Standard" } });
});

describe("GET /api/epics/:id/comments", () => {
  it("lists comments oldest first in the shape the comment thread reads", async () => {
    db.epicComment.findMany.mockResolvedValue([commentRow]);
    const res = await call(commentsLoader, req("GET"));
    expect(await res.json()).toEqual({ comments: [shaped] });
    expect(db.epicComment.findMany.mock.calls[0]![0]).toMatchObject({
      where: { epicId: "e1" },
      orderBy: { createdAt: "asc" },
    });
    expect(canReadBoardKind).toHaveBeenCalledWith("u1", "Standard", expect.any(Request));
    expect(requireProjectEditAccess).not.toHaveBeenCalled();
  });

  it("404s a missing epic or a board the caller can't read, and passes through a denied session", async () => {
    db.epic.findUnique.mockResolvedValueOnce(null);
    expect((await call(commentsLoader, req("GET"))).status).toBe(404);
    vi.mocked(canReadBoardKind).mockResolvedValueOnce(false);
    expect((await call(commentsLoader, req("GET"))).status).toBe(404);
    const denied = new Response("no", { status: 403 });
    vi.mocked(requireLabMemberSession).mockResolvedValueOnce({ ok: false, response: denied } as never);
    expect(await call(commentsLoader, req("GET"))).toBe(denied);
    expect(db.epicComment.findMany).not.toHaveBeenCalled();
  });
});

describe("POST /api/epics/:id/comments", () => {
  it("creates a trimmed comment as the caller and emits epic.comment.created", async () => {
    db.epicComment.create.mockResolvedValue(commentRow);
    const res = await call(commentsAction, req("POST", { body: "  hello " }));
    expect(await res.json()).toEqual(shaped);
    expect(db.epicComment.create.mock.calls[0]![0].data).toEqual({ epicId: "e1", authorId: "u1", body: "hello" });
    expect(requireProjectEditAccess).toHaveBeenCalledWith(expect.any(Request), "p1");
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "epic.comment.created",
      entityId: "e1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1", commentId: "c1" },
      request: expect.any(Request),
    });
  });

  it("rejects blank or oversized bodies, other methods, a missing epic and callers without edit access", async () => {
    expect((await call(commentsAction, req("POST", { body: "   " }))).status).toBe(400);
    expect((await call(commentsAction, req("POST", { body: "x".repeat(10_001) }))).status).toBe(400);
    expect((await call(commentsAction, req("POST"))).status).toBe(400);
    expect((await call(commentsAction, req("DELETE"))).status).toBe(405);
    db.epic.findUnique.mockResolvedValueOnce(null);
    expect((await call(commentsAction, req("POST", { body: "hi" }))).status).toBe(404);
    const denied = new Response("no", { status: 403 });
    vi.mocked(requireProjectEditAccess).mockResolvedValueOnce({ ok: false, response: denied } as never);
    expect(await call(commentsAction, req("POST", { body: "hi" }))).toBe(denied);
    expect(db.epicComment.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("PATCH and DELETE /api/epic-comments/:id", () => {
  beforeEach(() => {
    db.epicComment.findUnique.mockResolvedValue({ id: "c1", epicId: "e1", authorId: "u1" });
  });

  it("lets the author edit and delete, emitting updated and deleted", async () => {
    db.epicComment.update.mockResolvedValue({ ...commentRow, body: "edited" });
    const edited = await call(commentAction, req("PATCH", { body: " edited " }), "c1");
    expect(await edited.json()).toEqual({ ...shaped, body: "edited" });
    expect(db.epicComment.update.mock.calls[0]![0]).toMatchObject({ where: { id: "c1" }, data: { body: "edited" } });
    expect(await (await call(commentAction, req("DELETE"), "c1")).json()).toEqual({ ok: true });
    expect(db.epicComment.delete).toHaveBeenCalledWith({ where: { id: "c1" } });
    expect(vi.mocked(emit).mock.calls.map((c) => [c[1].type, c[1].entityId, c[1].data])).toEqual([
      ["epic.comment.updated", "e1", { projectId: "p1", commentId: "c1" }],
      ["epic.comment.deleted", "e1", { projectId: "p1", commentId: "c1" }],
    ]);
  });

  it("forbids anyone but the author", async () => {
    db.epicComment.findUnique.mockResolvedValue({ id: "c1", epicId: "e1", authorId: "someone-else" });
    expect((await call(commentAction, req("PATCH", { body: "x" }), "c1")).status).toBe(403);
    expect((await call(commentAction, req("DELETE"), "c1")).status).toBe(403);
    expect(db.epicComment.update).not.toHaveBeenCalled();
    expect(db.epicComment.delete).not.toHaveBeenCalled();
  });

  it("404s an unknown comment, requires edit access, validates the body and method", async () => {
    db.epicComment.findUnique.mockResolvedValueOnce(null);
    expect((await call(commentAction, req("PATCH", { body: "x" }), "c1")).status).toBe(404);
    const denied = new Response("no", { status: 403 });
    vi.mocked(requireProjectEditAccess).mockResolvedValueOnce({ ok: false, response: denied } as never);
    expect(await call(commentAction, req("DELETE"), "c1")).toBe(denied);
    expect((await call(commentAction, req("PATCH", { body: "  " }), "c1")).status).toBe(400);
    expect((await call(commentAction, req("POST", { body: "x" }), "c1")).status).toBe(405);
    expect(db.epicComment.update).not.toHaveBeenCalled();
    expect(db.epicComment.delete).not.toHaveBeenCalled();
  });
});
