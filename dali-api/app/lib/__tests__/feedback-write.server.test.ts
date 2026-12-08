import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  feedbackPost: { create: vi.fn(), findFirst: vi.fn(), delete: vi.fn() },
  feedbackComment: { create: vi.fn(), findFirst: vi.fn(), delete: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { emit } from "~/lib/events/emit.server";
import {
  createFeedbackComment,
  createFeedbackPost,
  deleteFeedbackComment,
  deleteFeedbackPost,
} from "../feedback-write.server";

const request = new Request("http://x/feedback");
const member = { userId: "ada", core: false };
const core = { userId: "core1", core: true };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.feedbackPost.create.mockResolvedValue({ id: "f1" });
  db.feedbackComment.create.mockResolvedValue({ id: "c1" });
  db.feedbackPost.findFirst.mockResolvedValue({ id: "f1" });
  db.feedbackComment.findFirst.mockResolvedValue({ id: "c1", postId: "f1" });
});

describe("feedback posts", () => {
  it("emits created with the author as actor", async () => {
    await createFeedbackPost({ authorId: "ada", body: "b", screenshotKey: null, pagePath: null, alumni: false }, request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "feedback_post.created",
      entityId: "f1",
      actor: { kind: "member", userId: "ada" },
      data: {},
      request,
    });
  });

  it("emits nothing when the insert throws", async () => {
    db.feedbackPost.create.mockRejectedValue(new Error("down"));
    await expect(
      createFeedbackPost({ authorId: "ada", body: "b", screenshotKey: null, pagePath: null, alumni: false }),
    ).rejects.toThrow("down");
    expect(emit).not.toHaveBeenCalled();
  });

  it("scopes a member's delete to their own post and Core's to any", async () => {
    await deleteFeedbackPost("f1", member, request);
    expect(db.feedbackPost.findFirst).toHaveBeenLastCalledWith({ where: { id: "f1", authorId: "ada" }, select: { id: true } });
    await deleteFeedbackPost("f1", core, request);
    expect(db.feedbackPost.findFirst).toHaveBeenLastCalledWith({ where: { id: "f1" }, select: { id: true } });
    expect(emit).toHaveBeenLastCalledWith(db, {
      type: "feedback_post.deleted",
      entityId: "f1",
      actor: { kind: "member", userId: "core1" },
      data: {},
      request,
    });
  });

  it("deletes and emits nothing for a post that isn't theirs", async () => {
    db.feedbackPost.findFirst.mockResolvedValue(null);
    await deleteFeedbackPost("f1", member);
    expect(db.feedbackPost.delete).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("feedback comments", () => {
  it("emits created with the post id", async () => {
    await createFeedbackComment({ postId: "f1", authorId: "ada", body: "b" }, request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "feedback_comment.created",
      entityId: "c1",
      actor: { kind: "member", userId: "ada" },
      data: { postId: "f1" },
      request,
    });
  });

  it("emits deleted with the post id the comment was on", async () => {
    await deleteFeedbackComment("c1", core, request);
    expect(db.feedbackComment.delete).toHaveBeenCalledWith({ where: { id: "c1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "feedback_comment.deleted",
      entityId: "c1",
      actor: { kind: "member", userId: "core1" },
      data: { postId: "f1" },
      request,
    });
  });

  it("emits nothing when the comment isn't deletable by the viewer", async () => {
    db.feedbackComment.findFirst.mockResolvedValue(null);
    await deleteFeedbackComment("c1", member);
    expect(emit).not.toHaveBeenCalled();
  });
});
