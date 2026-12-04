import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => Response.json({ error: "Forbidden" }, { status: 403 })),
}));
vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/comment-events.server", () => ({ publishCommentChange: vi.fn() }));
vi.mock("~/lib/roles", () => ({
  isCore: vi.fn(),
  isLabMemberOrAlum: vi.fn(),
}));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));
vi.mock("~/lib/pageAccess.server", () => ({
  getPageAccess: vi.fn(),
}));
vi.mock("~/lib/s3.server", () => ({ isS3Configured: vi.fn(), getDownloadUrl: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { publishCommentChange } from "~/lib/comment-events.server";
import { isCore } from "~/lib/roles";
import { getPageAccess } from "~/lib/pageAccess.server";
import { action } from "~/routes/api.comments.$id";

const mockPrismaTyped = prisma as any;

const COMMENT_ID = "cmt-1";
const AUTHOR_ID = "author-1";
const OTHER_ID = "other-1";
const PAGE_ID = "page-1";

const mockPrisma = prisma as any;

function baseComment(overrides: Record<string, unknown> = {}) {
  return {
    id: COMMENT_ID,
    authorId: AUTHOR_ID,
    targetType: "doc",
    targetId: PAGE_ID,
    parentId: null,
    ...overrides,
  };
}

function post(intent: string, sub = AUTHOR_ID, overrides: Record<string, unknown> = {}) {
  const request = new Request(`http://localhost/api/comments/${COMMENT_ID}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ intent, ...overrides }),
  });
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub, type: "member" } } as any);
  return action({ request, params: { id: COMMENT_ID } } as any);
}

function del(sub = AUTHOR_ID) {
  const request = new Request(`http://localhost/api/comments/${COMMENT_ID}`, {
    method: "DELETE",
  });
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub, type: "member" } } as any);
  return action({ request, params: { id: COMMENT_ID } } as any);
}

beforeEach(() => {
  vi.clearAllMocks();
  (prisma as any).$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  vi.mocked(isCore).mockResolvedValue(false);
  mockPrisma.docComment.findUnique.mockResolvedValue(baseComment());
  mockPrisma.docComment.update.mockResolvedValue({});
  mockPrisma.docComment.delete.mockResolvedValue({});
  mockPrisma.pageDoc.findUnique.mockResolvedValue(null);
  vi.mocked(getPageAccess).mockResolvedValue({
    canView: true,
    canEdit: true,
    canComment: true,
  });
});

// ── 404 on missing comment ───────────────────────────────────────────────────
describe("comment not found", () => {
  it("returns 404 when the comment doesn't exist", async () => {
    mockPrisma.docComment.findUnique.mockResolvedValue(null);
    const res = (await post("resolve")) as Response;
    expect(res.status).toBe(404);
  });
});

// ── edit intent ──────────────────────────────────────────────────────────────
describe("edit intent", () => {
  it("allows the author to edit their comment body", async () => {
    const res = (await post("edit", AUTHOR_ID, { body: "Updated text" })) as Response;
    expect(res.status).toBe(200);
    expect(mockPrisma.docComment.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { body: "Updated text" } }),
    );
  });

  it("rejects a non-author editing someone else's comment", async () => {
    const res = (await post("edit", OTHER_ID, { body: "Malicious edit" })) as Response;
    expect(res.status).toBe(403);
    expect(mockPrisma.docComment.update).not.toHaveBeenCalled();
  });

  it("rejects an empty body", async () => {
    const res = (await post("edit", AUTHOR_ID, { body: "   " })) as Response;
    expect(res.status).toBe(400);
  });

  it("works on any target type (file comment edit)", async () => {
    mockPrisma.docComment.findUnique.mockResolvedValue(
      baseComment({ targetType: "file", targetId: "file-1" }),
    );
    const res = (await post("edit", AUTHOR_ID, { body: "Updated file comment" })) as Response;
    expect(res.status).toBe(200);
  });

  it("works on pagedoc target", async () => {
    mockPrisma.docComment.findUnique.mockResolvedValue(
      baseComment({ targetType: "pagedoc", targetId: "pd-1" }),
    );
    const res = (await post("edit", AUTHOR_ID, { body: "Updated FAQ" })) as Response;
    expect(res.status).toBe(200);
  });
});

describe("live comment updates", () => {
  beforeEach(() => {
    vi.mocked(publishCommentChange).mockClear();
    mockPrisma.docComment.findUnique.mockResolvedValue(baseComment());
    mockPrisma.docComment.update.mockResolvedValue({});
    mockPrisma.docCommentReaction.upsert.mockResolvedValue({});
    mockPrisma.docCommentReaction.deleteMany.mockResolvedValue({ count: 1 });
    vi.mocked(getPageAccess).mockResolvedValue({ canComment: true } as never);
  });

  it.each([
    ["set-anchor", { anchor: { kind: "blocknote" } }],
    ["react", { emoji: "👍" }],
    ["unreact", { emoji: "👍" }],
  ])("%s tells other viewers of the doc", async (intent, body) => {
    await post(intent, AUTHOR_ID, body);
    expect(publishCommentChange).toHaveBeenCalledExactlyOnceWith(PAGE_ID);
  });

  it("doesn't publish reactions on non-doc targets", async () => {
    mockPrisma.docComment.findUnique.mockResolvedValue(baseComment({ targetType: "file" }));
    await post("react", AUTHOR_ID, { emoji: "👍" });
    expect(publishCommentChange).not.toHaveBeenCalled();
  });
});

// ── set-anchor intent ────────────────────────────────────────────────────────
describe("set-anchor intent", () => {
  it("allows author to set anchor on a doc comment", async () => {
    const anchor = { kind: "blocknote" };
    const res = (await post("set-anchor", AUTHOR_ID, { anchor })) as Response;
    expect(res.status).toBe(200);
    expect(mockPrisma.docComment.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { anchor } }),
    );
  });

  it("rejects a legacy {from, to} anchor", async () => {
    const res = (await post("set-anchor", AUTHOR_ID, { anchor: { from: "a", to: "b" } })) as Response;
    expect(res.status).toBe(400);
  });

  it("rejects non-author setting anchor", async () => {
    const res = (await post("set-anchor", OTHER_ID, { anchor: { kind: "blocknote" } })) as Response;
    expect(res.status).toBe(403);
  });

  it("rejects set-anchor on non-doc target", async () => {
    mockPrisma.docComment.findUnique.mockResolvedValue(
      baseComment({ targetType: "file", targetId: "file-1" }),
    );
    const res = (await post("set-anchor", AUTHOR_ID, { anchor: {} })) as Response;
    expect(res.status).toBe(400);
  });
});

describe("set-anchor on slide decks", () => {
  it("accepts a slide-scoped text anchor on a deck", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({ kind: "Slides" });
    const anchor = { kind: "blocknote", slideId: "s1", elementId: "body" };
    const res = (await post("set-anchor", AUTHOR_ID, { anchor })) as Response;
    expect(res.status).toBe(200);
    expect(mockPrisma.docComment.update).toHaveBeenCalledWith(expect.objectContaining({ data: { anchor } }));
  });

  it("rejects a malformed anchor", async () => {
    const res = (await post("set-anchor", AUTHOR_ID, { anchor: { kind: "slide" } })) as Response;
    expect(res.status).toBe(400);
    expect(mockPrisma.docComment.update).not.toHaveBeenCalled();
  });

  it("rejects a slide anchor on a page that is not a deck", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({ kind: "Doc" });
    const res = (await post("set-anchor", AUTHOR_ID, { anchor: { kind: "blocknote", slideId: "s1" } })) as Response;
    expect(res.status).toBe(400);
    expect(mockPrisma.docComment.update).not.toHaveBeenCalled();
  });
});

// ── retired intents ─────────────────────────────────────────────────────────
// Comments have no open/resolved state, so "resolve"/"reopen" are no longer
// intents this route knows about.
describe("resolve/reopen intents are gone", () => {
  it("rejects a resolve intent as unknown", async () => {
    const res = (await post("resolve", AUTHOR_ID)) as Response;
    expect(res.status).toBe(400);
    expect(mockPrisma.docComment.update).not.toHaveBeenCalled();
  });

  it("rejects a reopen intent as unknown", async () => {
    const res = (await post("reopen", AUTHOR_ID)) as Response;
    expect(res.status).toBe(400);
    expect(mockPrisma.docComment.update).not.toHaveBeenCalled();
  });
});

// ── DELETE ───────────────────────────────────────────────────────────────────
describe("DELETE", () => {
  it("allows author to delete their own doc comment", async () => {
    const res = (await del(AUTHOR_ID)) as Response;
    expect(res.status).toBe(200);
    expect(mockPrisma.docComment.delete).toHaveBeenCalledWith({ where: { id: COMMENT_ID } });
  });

  it("emits comment.deleted as the deleter with whose comment it was, without the comment text", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.docComment.findUnique.mockResolvedValue(baseComment({ body: "secret words" }));

    await del("core-user");

    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "comment.deleted",
      entityId: COMMENT_ID,
      actor: { kind: "member", userId: "core-user" },
      data: { targetType: "doc", targetId: PAGE_ID },
      auditMetadata: { authorId: AUTHOR_ID, parentTargetId: PAGE_ID },
      request: expect.any(Request),
    });
  });

  it("emits nothing for a refused delete or a non-delete intent", async () => {
    await del(OTHER_ID);
    await post("react", AUTHOR_ID, { emoji: "x" });
    expect(emit).not.toHaveBeenCalled();
  });

  it("allows Core to delete any doc comment", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const res = (await del("core-user")) as Response;
    expect(res.status).toBe(200);
  });

  it("denies a non-author, non-Core user from deleting a doc comment", async () => {
    const res = (await del(OTHER_ID)) as Response;
    expect(res.status).toBe(403);
    expect(mockPrisma.docComment.delete).not.toHaveBeenCalled();
  });

  it("denies non-Core from deleting file comments", async () => {
    mockPrisma.docComment.findUnique.mockResolvedValue(
      baseComment({ targetType: "file", targetId: "file-1" }),
    );
    // Non-Core author — file comments are Core-only to delete
    const res = (await del(AUTHOR_ID)) as Response;
    expect(res.status).toBe(403);
  });

  it("allows Core to delete file comments", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.docComment.findUnique.mockResolvedValue(
      baseComment({ targetType: "file", targetId: "file-1" }),
    );
    const res = (await del("core-user")) as Response;
    expect(res.status).toBe(200);
  });

  it("allows pagedoc author to delete their own comment", async () => {
    mockPrisma.docComment.findUnique.mockResolvedValue(
      baseComment({ targetType: "pagedoc", targetId: "pd-1" }),
    );
    const res = (await del(AUTHOR_ID)) as Response;
    expect(res.status).toBe(200);
  });
});

// ── react / unreact ──────────────────────────────────────────────────────────
describe("react intent", () => {
  beforeEach(() => {
    vi.mocked(getPageAccess).mockResolvedValue({
      canView: true,
      canEdit: false,
      canComment: true,
    });
    mockPrismaTyped.docCommentReaction.upsert.mockResolvedValue({});
    mockPrismaTyped.docCommentReaction.findMany.mockResolvedValue([{ emoji: "❤️" }]);
  });

  it("refuses with 400 when the emoji isn't an emoji", async () => {
    const res = (await post("react", AUTHOR_ID, { emoji: "not-an-emoji" })) as Response;
    expect(res.status).toBe(400);
    expect(mockPrismaTyped.docCommentReaction.upsert).not.toHaveBeenCalled();
  });

  it("refuses with 409 when the comment already has the most distinct emoji", async () => {
    const full = Array.from({ length: 20 }, (_, i) => ({ emoji: `e${i}` }));
    mockPrismaTyped.docCommentReaction.findMany.mockResolvedValue(full);
    const res = (await post("react", AUTHOR_ID, { emoji: "👍" })) as Response;
    expect(res.status).toBe(409);
    expect(mockPrismaTyped.docCommentReaction.upsert).not.toHaveBeenCalled();
  });

  it("upserts a reaction row for a valid emoji", async () => {
    const res = (await post("react", AUTHOR_ID, { emoji: "👍" })) as Response;
    expect(res.status).toBe(200);
    expect(mockPrismaTyped.docCommentReaction.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: { commentId: COMMENT_ID, userId: AUTHOR_ID, emoji: "👍" },
      }),
    );
  });

  it("rejects react with missing emoji", async () => {
    const res = (await post("react", AUTHOR_ID, {})) as Response;
    expect(res.status).toBe(400);
    expect(mockPrismaTyped.docCommentReaction.upsert).not.toHaveBeenCalled();
  });

  it("rejects react when canComment is false on a doc target", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({
      canView: true,
      canEdit: false,
      canComment: false,
    });
    const res = (await post("react", OTHER_ID, { emoji: "👍" })) as Response;
    expect(res.status).toBe(403);
    expect(mockPrismaTyped.docCommentReaction.upsert).not.toHaveBeenCalled();
  });

  it("allows react on file/pagedoc targets without extra access check", async () => {
    mockPrisma.docComment.findUnique.mockResolvedValue(
      baseComment({ targetType: "pagedoc", targetId: "pd-1" }),
    );
    const res = (await post("react", OTHER_ID, { emoji: "❤️" })) as Response;
    expect(res.status).toBe(200);
    // getPageAccess should NOT be called for non-doc targets
    expect(getPageAccess).not.toHaveBeenCalled();
  });
});

describe("unreact intent", () => {
  beforeEach(() => {
    vi.mocked(getPageAccess).mockResolvedValue({
      canView: true,
      canEdit: false,
      canComment: true,
    });
    mockPrismaTyped.docCommentReaction.deleteMany.mockResolvedValue({ count: 1 });
  });

  it("deletes a reaction row for a valid emoji", async () => {
    const res = (await post("unreact", AUTHOR_ID, { emoji: "👍" })) as Response;
    expect(res.status).toBe(200);
    expect(mockPrismaTyped.docCommentReaction.deleteMany).toHaveBeenCalledWith({
      where: { commentId: COMMENT_ID, userId: AUTHOR_ID, emoji: "👍" },
    });
  });

  it("is idempotent — no error when the reaction doesn't exist", async () => {
    mockPrismaTyped.docCommentReaction.deleteMany.mockResolvedValue({ count: 0 });
    const res = (await post("unreact", AUTHOR_ID, { emoji: "🚀" })) as Response;
    expect(res.status).toBe(200);
  });

  it("rejects unreact with empty emoji string", async () => {
    const res = (await post("unreact", AUTHOR_ID, { emoji: "" })) as Response;
    expect(res.status).toBe(400);
    expect(mockPrismaTyped.docCommentReaction.deleteMany).not.toHaveBeenCalled();
  });
});
