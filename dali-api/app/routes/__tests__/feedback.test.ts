import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  feedbackPost: { findFirst: vi.fn() },
  feedbackComment: {},
  feedbackReaction: { deleteMany: vi.fn(), upsert: vi.fn(), findMany: vi.fn() },
  customEmoji: { count: vi.fn() },
}));
const mentions = vi.hoisted(() => ({
  extractHandlesFromText: vi.fn((text: string) =>
    [...text.matchAll(/@([a-z0-9_]+)/gi)].map((m) => m[1].toLowerCase()),
  ),
  resolveHandles: vi.fn(async (handles: string[]) => handles.map((h) => `id-${h}`)),
  notifyMentions: vi.fn(),
}));

vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/mentions.server", () => mentions);
vi.mock("~/lib/rate-limit", () => ({ checkRateLimit: vi.fn(() => null) }));
vi.mock("~/lib/s3.server", () => ({ isS3Configured: () => false, getDownloadUrl: vi.fn() }));
vi.mock("~/lib/feedback.server", () => ({
  requireFeedbackViewer: vi.fn(async () => ({ user: { sub: "me" }, core: false, alumni: false })),
}));
vi.mock("~/lib/feedback-write.server", () => ({
  createFeedbackPost: vi.fn(),
  createFeedbackComment: vi.fn(),
  deleteFeedbackPost: vi.fn(),
  deleteFeedbackComment: vi.fn(),
}));
vi.mock("~/lib/feedback-feed.server", () => ({ loadFeedbackPage: vi.fn(async () => ({ items: [], nextCursor: null })) }));

import {
  createFeedbackComment,
  createFeedbackPost,
  deleteFeedbackComment,
  deleteFeedbackPost,
} from "~/lib/feedback-write.server";
import { requireFeedbackViewer } from "~/lib/feedback.server";
import { loadFeedbackPage } from "~/lib/feedback-feed.server";
import { action, loader } from "../feedback";

function asAlum() {
  vi.mocked(requireFeedbackViewer).mockResolvedValueOnce({ user: { sub: "me" }, core: false, alumni: true } as never);
}

function run(fields: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return action({
    request: new Request("http://x/feedback", { method: "POST", body: form }),
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  db.feedbackPost.findFirst.mockResolvedValue({ id: "p1" });
  db.feedbackReaction.deleteMany.mockResolvedValue({ count: 0 });
  db.feedbackReaction.findMany.mockResolvedValue([]);
});

describe("comment", () => {
  it("notifies the people it mentions, linking to the feed", async () => {
    await run({ intent: "comment", postId: "p1", body: "cc @ada and @grace" });
    expect(createFeedbackComment).toHaveBeenCalledWith(
      { postId: "p1", authorId: "me", body: "cc @ada and @grace" },
      expect.any(Request),
    );
    expect(mentions.notifyMentions).toHaveBeenCalledWith({
      recipientUserIds: ["id-ada", "id-grace"],
      actorId: "me",
      link: "/feedback",
      copyKey: "mention.comment",
      preview: "cc @ada and @grace",
    });
  });

  it("doesn't notify when the comment isn't saved", async () => {
    await run({ intent: "comment", postId: "p1", body: "  " });
    expect(mentions.notifyMentions).not.toHaveBeenCalled();
  });
});

describe("react", () => {
  it("takes back a reaction without validating it, so a deleted emoji can be removed", async () => {
    db.feedbackReaction.deleteMany.mockResolvedValue({ count: 1 });
    await run({ intent: "react", postId: "p1", emoji: ":gone:" });
    expect(db.customEmoji.count).not.toHaveBeenCalled();
    expect(db.feedbackReaction.upsert).not.toHaveBeenCalled();
  });

  it("adds any standard emoji", async () => {
    await run({ intent: "react", postId: "p1", emoji: "🦄" });
    expect(db.feedbackReaction.upsert).toHaveBeenCalled();
  });

  it("refuses a deleted custom emoji as a new reaction", async () => {
    db.customEmoji.count.mockResolvedValue(0);
    await run({ intent: "react", postId: "p1", emoji: ":gone:" });
    expect(db.feedbackReaction.upsert).not.toHaveBeenCalled();
  });

  it("refuses a new emoji at the cap", async () => {
    db.feedbackReaction.findMany.mockResolvedValue(
      Array.from({ length: 20 }, (_, i) => ({ emoji: `:e${i}:` })),
    );
    await run({ intent: "react", postId: "p1", emoji: "🦄" });
    expect(db.feedbackReaction.upsert).not.toHaveBeenCalled();
  });
});

describe("create", () => {
  it("stores no page for a request written on the feed", async () => {
    await run({ intent: "create", body: "A request", pagePath: "" });
    expect(vi.mocked(createFeedbackPost).mock.calls[0][0].pagePath).toBeNull();
  });

  it("hands the post to its owner with the author and screenshot", async () => {
    await run({ intent: "create", body: "A request", pagePath: "/tasks" });
    expect(createFeedbackPost).toHaveBeenCalledWith(
      { authorId: "me", body: "A request", screenshotKey: null, pagePath: "/tasks", alumni: false },
      expect.any(Request),
    );
  });

  it("tags a post an alum writes", async () => {
    asAlum();
    await run({ intent: "create", body: "A bug", pagePath: "/connect" });
    expect(vi.mocked(createFeedbackPost).mock.calls[0][0].alumni).toBe(true);
  });

  it("writes nothing for an empty body", async () => {
    await run({ intent: "create", body: " " });
    expect(createFeedbackPost).not.toHaveBeenCalled();
  });
});

describe("delete", () => {
  it("routes post and comment deletes through their owners as the viewer", async () => {
    await run({ intent: "delete", postId: "p1" });
    expect(deleteFeedbackPost).toHaveBeenCalledWith("p1", { userId: "me", core: false }, expect.any(Request));
    await run({ intent: "delete-comment", commentId: "c1" });
    expect(deleteFeedbackComment).toHaveBeenCalledWith("c1", { userId: "me", core: false }, expect.any(Request));
  });
});

describe("alumni separation", () => {
  it("looks a member's target post up across both feeds", async () => {
    await run({ intent: "comment", postId: "p1", body: "Same here" });
    expect(db.feedbackPost.findFirst).toHaveBeenCalledWith({ where: { id: "p1" }, select: { id: true } });
  });

  it("refuses an alum's comment or reaction on a member post", async () => {
    db.feedbackPost.findFirst.mockResolvedValue(null);
    asAlum();
    const res = await run({ intent: "comment", postId: "p1", body: "Same here" });
    expect((res as { init: { status: number } }).init.status).toBe(404);
    expect(db.feedbackPost.findFirst).toHaveBeenCalledWith({ where: { id: "p1", alumni: true }, select: { id: true } });
    expect(createFeedbackComment).not.toHaveBeenCalled();

    asAlum();
    await run({ intent: "react", postId: "p1", emoji: "👍" });
    expect(db.feedbackReaction.upsert).not.toHaveBeenCalled();
  });
});

describe("loader", () => {
  const load = (qs = "") => loader({ request: new Request(`http://x/feedback${qs}`) } as never);

  it("applies a member's source filter and keeps the filter visible", async () => {
    const page = await load("?from=alumni");
    expect(loadFeedbackPage).toHaveBeenCalledWith(null, { userId: "me", core: false, alumni: false }, "alumni");
    expect(page).toMatchObject({ alumniView: false, source: "alumni" });
  });

  it("gives an alum their own feed and ignores a source filter", async () => {
    asAlum();
    const page = await load("?from=members");
    expect(loadFeedbackPage).toHaveBeenCalledWith(null, { userId: "me", core: false, alumni: true }, "all");
    expect(page).toMatchObject({ alumniView: true, source: "all" });
  });
});
