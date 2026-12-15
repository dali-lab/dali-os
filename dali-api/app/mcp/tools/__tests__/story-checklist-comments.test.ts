import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    project: { findUnique: vi.fn() },
    userStory: { findUnique: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
    storyComment: { create: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  },
  Prisma: { JsonNull: Symbol.for("Prisma.JsonNull") },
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

import { prisma, Prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { runSetStoryChecklist } from "~/mcp/tools/set-story-checklist";
import { runAddStoryComment } from "~/mcp/tools/add-story-comment";
import { runListComments } from "~/mcp/tools/docs/comments";
import { MANAGE_STORY_TOOL } from "~/mcp/tools/faceted/manage-story";

const db = prisma as unknown as {
  userStory: { findUnique: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  storyComment: { create: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn>; count: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.clearAllMocks();
  (prisma as unknown as { $transaction: unknown }).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(true);
  db.userStory.findUnique.mockResolvedValue({ id: "s1", epic: { projectId: "p1", project: { kind: "Standard" } } });
});

describe("manage_story set_checklist", () => {
  it("stores trimmed items and reports the count", async () => {
    const out = await runSetStoryChecklist("u1", { storyId: "s1", items: [{ text: " a ", done: true }, { text: "b" }] });
    expect(db.userStory.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { checklist: [{ text: "a", done: true }, { text: "b", done: false }] },
    });
    expect(out).toEqual({ ok: true, storyId: "s1", count: 2 });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "story.updated",
      entityId: "s1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1", fields: ["checklist"] },
      request: undefined,
    });
  });

  it("clears the column for an empty list", async () => {
    await runSetStoryChecklist("u1", { storyId: "s1", items: [] });
    expect(db.userStory.update.mock.calls[0][0].data.checklist).toBe(Prisma.JsonNull);
  });

  it("rejects a bad shape, a missing story and a caller without edit access", async () => {
    await expect(runSetStoryChecklist("u1", { storyId: "s1", items: "nope" })).rejects.toMatchObject({ status: 400 });
    db.userStory.findUnique.mockResolvedValueOnce(null);
    await expect(runSetStoryChecklist("u1", { storyId: "x", items: [] })).rejects.toMatchObject({ status: 404 });
    vi.mocked(isProjectMember).mockResolvedValue(false);
    await expect(runSetStoryChecklist("u1", { storyId: "s1", items: [] })).rejects.toMatchObject({ status: 403 });
    expect(db.userStory.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("manage_story comment", () => {
  it("creates a comment as the caller", async () => {
    db.storyComment.create.mockResolvedValue({ id: "c1", createdAt: new Date("2026-01-01T00:00:00Z") });
    const out = await runAddStoryComment("u1", { storyId: "s1", body: "  looks good " });
    expect(db.storyComment.create.mock.calls[0][0].data).toEqual({ storyId: "s1", authorId: "u1", body: "looks good" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "story.comment.created",
      entityId: "s1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1", commentId: "c1" },
      request: undefined,
    });
    expect(out).toEqual({ id: "c1", storyId: "s1", createdAt: "2026-01-01T00:00:00.000Z" });
  });

  it("rejects an empty body, a missing story and a caller without edit access", async () => {
    await expect(runAddStoryComment("u1", { storyId: "s1", body: "  " })).rejects.toMatchObject({ status: 400 });
    db.userStory.findUnique.mockResolvedValueOnce(null);
    await expect(runAddStoryComment("u1", { storyId: "x", body: "hi" })).rejects.toMatchObject({ status: 404 });
    vi.mocked(isProjectMember).mockResolvedValue(false);
    await expect(runAddStoryComment("u1", { storyId: "s1", body: "hi" })).rejects.toMatchObject({ status: 403 });
    expect(db.storyComment.create).not.toHaveBeenCalled();
  });
});

describe("list_comments story", () => {
  it("lists a story's comments oldest first with author names", async () => {
    db.storyComment.findMany.mockResolvedValue([
      { id: "c1", authorId: "u2", body: "hi", createdAt: new Date("2026-01-01T00:00:00Z") },
    ]);
    db.storyComment.count.mockResolvedValue(1);
    const out = await runListComments("u1", { targetType: "story", targetId: "s1" });
    expect(out.comments).toEqual([
      { id: "c1", author: "Ada Lovelace", authorId: "u2", body: "hi", createdAt: "2026-01-01T00:00:00.000Z" },
    ]);
    expect(out.page).toMatchObject({ hasMore: false, total: 1 });
  });

  it("keeps Core board stories from non-Core callers and 404s a missing story", async () => {
    db.userStory.findUnique.mockResolvedValueOnce({ id: "s1", epic: { project: { kind: "CoreBoard" } } });
    await expect(runListComments("u1", { targetType: "story", targetId: "s1" })).rejects.toMatchObject({ status: 403 });
    db.userStory.findUnique.mockResolvedValueOnce(null);
    await expect(runListComments("u1", { targetType: "story", targetId: "x" })).rejects.toMatchObject({ status: 404 });
  });
});

describe("manage_story routing", () => {
  const ctx = { user: { id: "u1" } } as never;

  it("requires items for set_checklist and body for comment", async () => {
    await expect(MANAGE_STORY_TOOL.run(ctx, { action: "set_checklist", storyId: "s1" })).rejects.toMatchObject({ status: 400 });
    await expect(MANAGE_STORY_TOOL.run(ctx, { action: "comment", storyId: "s1" })).rejects.toMatchObject({ status: 400 });
  });

  it("routes set_checklist and comment to their handlers", async () => {
    await MANAGE_STORY_TOOL.run(ctx, { action: "set_checklist", storyId: "s1", items: [] });
    expect(db.userStory.update).toHaveBeenCalled();
    db.storyComment.create.mockResolvedValue({ id: "c1", createdAt: new Date() });
    await MANAGE_STORY_TOOL.run(ctx, { action: "comment", storyId: "s1", body: "hi" });
    expect(db.storyComment.create).toHaveBeenCalled();
  });

  it("offers statusOverride that accepts null", () => {
    const props = MANAGE_STORY_TOOL.def.inputSchema.properties as Record<string, any>;
    expect(props.statusOverride.type).toEqual(["string", "null"]);
    expect(props.statusOverride.enum).toContain(null);
  });
});
