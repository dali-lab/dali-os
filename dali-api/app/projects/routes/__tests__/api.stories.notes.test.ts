import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireLabMemberSession: vi.fn(),
  requireProjectEditAccess: vi.fn(),
  forbidden: () => Response.json({ error: "Forbidden" }, { status: 403 }),
}));
vi.mock("~/lib/db.server");
vi.mock("~/lib/cors", () => ({ withCors: (_r: Request, res: Response) => res, handlePreflight: () => null }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async () => null) }));
vi.mock("~/projects/lib/board-access.server", () => ({ canReadBoardKind: vi.fn() }));

import { requireLabMemberSession, requireProjectEditAccess } from "~/lib/auth";
import { canReadBoardKind } from "~/projects/lib/board-access.server";
import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { action as checklistAction, loader as checklistLoader } from "~/projects/routes/api.stories.$id.checklist";
import { action as commentsAction, loader as commentsLoader } from "~/projects/routes/api.stories.$id.comments";
import { action as commentAction } from "~/projects/routes/api.story-comments.$id";

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as {
  userStory: { findUnique: Fn; update: Fn };
  storyComment: { findMany: Fn; findUnique: Fn; create: Fn; update: Fn; delete: Fn };
};

const req = (method: string, body?: unknown) =>
  new Request("http://localhost/x", { method, body: body === undefined ? undefined : JSON.stringify(body) });
const call = (fn: unknown, request: Request, id = "s1") =>
  (fn as (a: unknown) => Promise<Response>)({ request, params: { id } });

const author = { id: "u1", firstName: "Ada", lastName: "Park", photoUrl: null };
const commentRow = { id: "c1", body: "hello", createdAt: new Date("2026-10-07T12:00:00Z"), author };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  vi.mocked(canReadBoardKind).mockResolvedValue(true);
  db.userStory.findUnique.mockResolvedValue({
    id: "s1",
    epic: { projectId: "p1", project: { kind: "Standard" } },
    checklist: [{ text: "a", done: true }],
  });
  db.userStory.update.mockResolvedValue({});
  (prisma as any).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
});

describe("story access", () => {
  it("404s a missing story and returns the project gate's response when a write is denied", async () => {
    db.userStory.findUnique.mockResolvedValue(null);
    expect((await call(checklistLoader, req("GET"))).status).toBe(404);
    expect((await call(commentsLoader, req("GET"))).status).toBe(404);
    expect((await call(commentsAction, req("POST", { body: "hi" }))).status).toBe(404);
    db.userStory.findUnique.mockResolvedValue({ id: "s1", epic: { projectId: "p1", project: { kind: "Standard" } } });
    const denied = new Response("no", { status: 403 });
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: false, response: denied } as never);
    expect(await call(commentsAction, req("POST", { body: "hi" }))).toBe(denied);
    expect(await call(checklistAction, req("PUT", { checklist: [] }))).toBe(denied);
    expect(requireProjectEditAccess).toHaveBeenCalledWith(expect.any(Request), "p1");
    expect(db.userStory.update).not.toHaveBeenCalled();
    expect(db.storyComment.create).not.toHaveBeenCalled();
  });

  it("lets a board reader without edit access read comments and the checklist", async () => {
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: false, response: new Response("no", { status: 403 }) } as never);
    db.storyComment.findMany.mockResolvedValue([commentRow]);
    const comments = await call(commentsLoader, req("GET"));
    expect(comments.status).toBe(200);
    expect((await comments.json()).comments).toHaveLength(1);
    const checklist = await call(checklistLoader, req("GET"));
    expect(await checklist.json()).toEqual({ checklist: [{ text: "a", done: true }] });
    expect(canReadBoardKind).toHaveBeenCalledWith("u1", "Standard", expect.any(Request));
    expect(requireProjectEditAccess).not.toHaveBeenCalled();
  });

  it("404s reads for someone who cannot read the board", async () => {
    db.userStory.findUnique.mockResolvedValue({ id: "s1", epic: { projectId: "p1", project: { kind: "CoreBoard" } } });
    vi.mocked(canReadBoardKind).mockResolvedValue(false);
    expect((await call(commentsLoader, req("GET"))).status).toBe(404);
    expect((await call(checklistLoader, req("GET"))).status).toBe(404);
    expect(canReadBoardKind).toHaveBeenCalledWith("u1", "CoreBoard", expect.any(Request));
    expect(db.storyComment.findMany).not.toHaveBeenCalled();
  });

  it("returns the session gate's response to a signed-out caller", async () => {
    const signedOut = new Response("no", { status: 401 });
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: signedOut } as never);
    expect(await call(commentsLoader, req("GET"))).toBe(signedOut);
    expect(db.userStory.findUnique).not.toHaveBeenCalled();
  });
});

describe("story checklist", () => {
  it("reads the checklist, defaulting to empty", async () => {
    expect(await (await call(checklistLoader, req("GET"))).json()).toEqual({ checklist: [{ text: "a", done: true }] });
    db.userStory.findUnique.mockResolvedValue({ id: "s1", epic: { projectId: "p1", project: { kind: "Standard" } }, checklist: null });
    expect(await (await call(checklistLoader, req("GET"))).json()).toEqual({ checklist: [] });
  });

  it("replaces the checklist with normalized items", async () => {
    const res = await call(checklistAction, req("PUT", { checklist: [{ text: " one ", done: false }, { text: "  " }] }));
    expect(await res.json()).toEqual({ checklist: [{ text: "one", done: false }] });
    expect(db.userStory.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { checklist: [{ text: "one", done: false }] },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "story.updated",
      entityId: "s1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1", fields: ["checklist"] },
      request: expect.any(Request),
    });
  });

  it("clears on null or empty, and rejects bad shapes and methods", async () => {
    await call(checklistAction, req("PUT", { checklist: null }));
    expect(db.userStory.update.mock.calls[0]![0].data.checklist).toBeDefined();
    expect((await call(checklistAction, req("PUT", { checklist: "x" }))).status).toBe(400);
    expect((await call(checklistAction, req("PUT", { checklist: [{ text: 4 }] }))).status).toBe(400);
    expect((await call(checklistAction, req("PUT", {}))).status).toBe(400);
    expect((await call(checklistAction, req("POST", { checklist: [] }))).status).toBe(405);
  });
});

describe("story comments", () => {
  it("lists comments oldest first", async () => {
    db.storyComment.findMany.mockResolvedValue([commentRow]);
    const res = await call(commentsLoader, req("GET"));
    expect(await res.json()).toEqual({
      comments: [
        { id: "c1", body: "hello", createdAt: "2026-10-07T12:00:00.000Z", author: { id: "u1", name: "Ada Park", photoUrl: null } },
      ],
    });
    expect(db.storyComment.findMany.mock.calls[0]![0]).toMatchObject({
      where: { storyId: "s1" },
      orderBy: { createdAt: "asc" },
    });
  });

  it("creates a trimmed comment as the caller and rejects blank or oversized bodies", async () => {
    db.storyComment.create.mockResolvedValue(commentRow);
    expect((await call(commentsAction, req("POST", { body: "  hello " }))).status).toBe(200);
    expect(db.storyComment.create.mock.calls[0]![0].data).toEqual({ storyId: "s1", authorId: "u1", body: "hello" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "story.comment.created",
      entityId: "s1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1", commentId: "c1" },
      request: expect.any(Request),
    });
    db.storyComment.create.mockClear();
    expect((await call(commentsAction, req("POST", { body: "   " }))).status).toBe(400);
    expect((await call(commentsAction, req("POST", { body: "x".repeat(10_001) }))).status).toBe(400);
    expect((await call(commentsAction, req("DELETE"))).status).toBe(405);
    expect(db.storyComment.create).not.toHaveBeenCalled();
  });
});

describe("story comment edit and delete", () => {
  beforeEach(() => {
    db.storyComment.findUnique.mockResolvedValue({ id: "c1", storyId: "s1", authorId: "u1" });
  });

  it("lets the author edit and delete", async () => {
    db.storyComment.update.mockResolvedValue({ ...commentRow, body: "edited" });
    const edited = await call(commentAction, req("PATCH", { body: "edited" }), "c1");
    expect((await edited.json()).body).toBe("edited");
    expect(db.storyComment.update.mock.calls[0]![0]).toMatchObject({ where: { id: "c1" }, data: { body: "edited" } });
    expect(await (await call(commentAction, req("DELETE"), "c1")).json()).toEqual({ ok: true });
    expect(db.storyComment.delete).toHaveBeenCalledWith({ where: { id: "c1" } });
    expect(vi.mocked(emit).mock.calls.map((c) => c[1].type)).toEqual([
      "story.comment.updated",
      "story.comment.deleted",
    ]);
    expect(vi.mocked(emit).mock.calls[1]![1]).toMatchObject({
      entityId: "s1",
      data: { projectId: "p1", commentId: "c1" },
    });
  });

  it("refuses anyone but the author, even with project access", async () => {
    db.storyComment.findUnique.mockResolvedValue({ id: "c1", storyId: "s1", authorId: "someone-else" });
    expect((await call(commentAction, req("PATCH", { body: "x" }), "c1")).status).toBe(403);
    expect((await call(commentAction, req("DELETE"), "c1")).status).toBe(403);
    expect(db.storyComment.update).not.toHaveBeenCalled();
    expect(db.storyComment.delete).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("404s an unknown comment, requires story access, validates the body and method", async () => {
    db.storyComment.findUnique.mockResolvedValue(null);
    expect((await call(commentAction, req("PATCH", { body: "x" }), "c1")).status).toBe(404);
    db.storyComment.findUnique.mockResolvedValue({ id: "c1", storyId: "s1", authorId: "u1" });
    expect((await call(commentAction, req("PATCH", { body: " " }), "c1")).status).toBe(400);
    expect((await call(commentAction, req("POST", { body: "x" }), "c1")).status).toBe(405);
    const denied = new Response("no", { status: 403 });
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: false, response: denied } as never);
    expect(await call(commentAction, req("DELETE"), "c1")).toBe(denied);
  });
});
