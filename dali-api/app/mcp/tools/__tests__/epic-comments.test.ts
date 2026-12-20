import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    project: { findUnique: vi.fn() },
    epic: { findUnique: vi.fn() },
    $transaction: vi.fn(),
    epicComment: { create: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isProjectMember: vi.fn() }));
vi.mock("~/lib/collabAuth.server", () => ({
  hydrateAuthors: vi.fn().mockResolvedValue([{ id: "u2", name: "Ada Lovelace", photoUrl: null }]),
}));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { runAddEpicComment } from "~/mcp/tools/add-epic-comment";
import { LIST_COMMENTS_TOOL, runListComments } from "~/mcp/tools/docs/comments";
import { MANAGE_EPIC_TOOL } from "~/mcp/tools/faceted/manage-epic";

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as {
  epic: { findUnique: Fn };
  epicComment: { create: Fn; findMany: Fn; count: Fn };
};

beforeEach(() => {
  vi.clearAllMocks();
  (prisma as unknown as { $transaction: unknown }).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(true);
  db.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "p1", project: { kind: "Standard" } });
});

describe("manage_epic comment", () => {
  it("creates a trimmed comment as the caller", async () => {
    db.epicComment.create.mockResolvedValue({ id: "c1", createdAt: new Date("2026-01-01T00:00:00Z") });
    const out = await runAddEpicComment("u1", { epicId: "e1", body: "  looks good " });
    expect(db.epicComment.create.mock.calls[0]![0].data).toEqual({ epicId: "e1", authorId: "u1", body: "looks good" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "epic.comment.created",
      entityId: "e1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1", commentId: "c1" },
      request: undefined,
    });
    expect(out).toEqual({ id: "c1", epicId: "e1", createdAt: "2026-01-01T00:00:00.000Z" });
  });

  it("rejects an empty or oversized body, a missing epic and a caller without edit access", async () => {
    await expect(runAddEpicComment("u1", { epicId: "e1", body: "  " })).rejects.toMatchObject({ status: 400 });
    await expect(runAddEpicComment("u1", { epicId: "e1", body: "x".repeat(10_001) })).rejects.toMatchObject({ status: 400 });
    db.epic.findUnique.mockResolvedValueOnce(null);
    await expect(runAddEpicComment("u1", { epicId: "x", body: "hi" })).rejects.toMatchObject({ status: 404 });
    vi.mocked(isProjectMember).mockResolvedValue(false);
    await expect(runAddEpicComment("u1", { epicId: "e1", body: "hi" })).rejects.toMatchObject({ status: 403 });
    expect(db.epicComment.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("list_comments epic", () => {
  it("offers epic as a target type", () => {
    expect(LIST_COMMENTS_TOOL.inputSchema.properties.targetType.enum).toContain("epic");
  });

  it("lists an epic's comments oldest first with author names", async () => {
    db.epicComment.findMany.mockResolvedValue([
      { id: "c1", authorId: "u2", body: "hi", createdAt: new Date("2026-01-01T00:00:00Z") },
    ]);
    db.epicComment.count.mockResolvedValue(1);
    const out = await runListComments("u1", { targetType: "epic", targetId: "e1" });
    expect(out.comments).toEqual([
      { id: "c1", author: "Ada Lovelace", authorId: "u2", body: "hi", createdAt: "2026-01-01T00:00:00.000Z" },
    ]);
    expect(out.page).toMatchObject({ hasMore: false, total: 1 });
    expect(db.epicComment.findMany.mock.calls[0]![0]).toMatchObject({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    expect(JSON.stringify(db.epicComment.findMany.mock.calls[0]![0].where)).toContain('"epicId":"e1"');
    expect(db.epicComment.count).toHaveBeenCalledWith({ where: { epicId: "e1" } });
  });

  it("keeps Core board epics from non-Core callers and 404s a missing epic", async () => {
    db.epic.findUnique.mockResolvedValueOnce({ id: "e1", project: { kind: "CoreBoard" } });
    await expect(runListComments("u1", { targetType: "epic", targetId: "e1" })).rejects.toMatchObject({ status: 403 });
    db.epic.findUnique.mockResolvedValueOnce(null);
    await expect(runListComments("u1", { targetType: "epic", targetId: "x" })).rejects.toMatchObject({ status: 404 });
    expect(db.epicComment.findMany).not.toHaveBeenCalled();
  });
});

describe("manage_epic routing", () => {
  const ctx = { user: { id: "u1" } } as never;

  it("offers the comment action with a body field", () => {
    const props = MANAGE_EPIC_TOOL.def.inputSchema.properties as Record<string, any>;
    expect(props.action.enum).toContain("comment");
    expect(props.body.maxLength).toBe(10_000);
  });

  it("requires epicId and body for comment and routes it to the handler", async () => {
    await expect(MANAGE_EPIC_TOOL.run(ctx, { action: "comment", epicId: "e1" })).rejects.toMatchObject({ status: 400 });
    await expect(MANAGE_EPIC_TOOL.run(ctx, { action: "comment", body: "hi" })).rejects.toMatchObject({ status: 400 });
    db.epicComment.create.mockResolvedValue({ id: "c1", createdAt: new Date() });
    await MANAGE_EPIC_TOOL.run(ctx, { action: "comment", epicId: "e1", body: "hi" });
    expect(db.epicComment.create).toHaveBeenCalled();
  });
});
