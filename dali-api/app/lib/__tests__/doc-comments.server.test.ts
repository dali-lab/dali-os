import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isLabMemberOrAlum: vi.fn(), isProjectMember: vi.fn() }));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/lib/mentions.server", () => ({
  extractHandlesFromText: vi.fn(() => []),
  resolveHandles: vi.fn().mockResolvedValue([]),
  notifyMentions: vi.fn().mockResolvedValue(undefined),
  pageDocLink: vi.fn(() => "/guide"),
}));
vi.mock("~/lib/comment-events.server", () => ({ publishCommentChange: vi.fn() }));
vi.mock("~/lib/comment-links.server", () => ({
  docCommentContext: vi.fn().mockResolvedValue({
    title: "Plan",
    link: "/documents/page1?comment=c9",
    replyLink: "/documents/page1",
    partnerReplyLink: null,
  }),
}));
vi.mock("~/projects/lib/file-notifications.server", () => ({
  notifyFileComment: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { emit } from "~/lib/events/emit.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { isCore, isLabMemberOrAlum, isProjectMember } from "~/lib/roles";
import { extractHandlesFromText, notifyMentions, resolveHandles } from "~/lib/mentions.server";
import { publishCommentChange } from "~/lib/comment-events.server";
import { notifyFileComment } from "~/projects/lib/file-notifications.server";
import {
  canReadCommentTarget,
  CommentCreateError,
  createDocComment,
  deleteDocComment,
  updateDocCommentBody,
} from "../doc-comments.server";

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as {
  page: { findUnique: Fn };
  pageDoc: { findUnique: Fn };
  projectFile: { findUnique: Fn };
  projectFileVersion: { findFirst: Fn };
  docComment: { findUnique: Fn; findMany: Fn; create: Fn; update: Fn; delete: Fn };
  $transaction: Fn;
};

const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  vi.clearAllMocks();
  db.page.findUnique.mockResolvedValue({ archivedAt: null, kind: "Doc" });
  db.projectFile.findUnique.mockResolvedValue({ archivedAt: null, currentVersionId: "v1" });
  db.docComment.create.mockResolvedValue({ id: "c9" });
  db.docComment.findMany.mockResolvedValue([]);
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  vi.mocked(extractHandlesFromText).mockReturnValue([]);
  vi.mocked(resolveHandles).mockResolvedValue([]);
});

const doc = { targetType: "doc" as const, targetId: "page1", authorId: "u1", body: "hello" };

describe("createDocComment", () => {
  it("404s a missing or archived target", async () => {
    db.page.findUnique.mockResolvedValue({ archivedAt: new Date() });
    await expect(createDocComment(doc)).rejects.toMatchObject({ status: 404 });
    expect(db.docComment.create).not.toHaveBeenCalled();
  });

  it("rejects a reply to a reply or to another target", async () => {
    db.docComment.findUnique.mockResolvedValue({ targetType: "doc", targetId: "page1", parentId: "root" });
    await expect(createDocComment({ ...doc, parentId: "c1" })).rejects.toBeInstanceOf(CommentCreateError);
    db.docComment.findUnique.mockResolvedValue({ targetType: "doc", targetId: "other", parentId: null });
    await expect(createDocComment({ ...doc, parentId: "c1" })).rejects.toMatchObject({ status: 400 });
  });

  it("rejects a slide anchor on a page that is not a slide deck", async () => {
    await expect(
      createDocComment({ ...doc, anchor: { kind: "slide", slideId: "s1" } as never }),
    ).rejects.toMatchObject({ status: 400, message: "Slide anchors only apply to slide decks" });
  });

  it("drops anchors on non-doc targets", async () => {
    await createDocComment({ ...doc, targetType: "file", targetId: "f1", anchor: { kind: "slide", slideId: "s1" } });
    expect(db.docComment.create.mock.calls[0]![0].data.anchor).toBeUndefined();
  });

  it("pins a file comment to the current version when none is given", async () => {
    await createDocComment({ ...doc, targetType: "file", targetId: "f1" });
    expect(db.docComment.create.mock.calls[0]![0].data).toMatchObject({ fileId: "f1", versionId: "v1" });
  });

  it("rejects a version that is not on the file", async () => {
    db.projectFileVersion.findFirst.mockResolvedValue(null);
    await expect(
      createDocComment({ ...doc, targetType: "file", targetId: "f1", versionId: "bad" }),
    ).rejects.toMatchObject({ status: 400, message: "Invalid version" });
  });

  it("publishes a change event for doc comments only", async () => {
    await createDocComment(doc);
    expect(publishCommentChange).toHaveBeenCalledWith("page1");
  });

  it("notifies the file audience of a root file comment but not of a reply", async () => {
    await createDocComment({ ...doc, targetType: "file", targetId: "f1" });
    expect(notifyFileComment).toHaveBeenCalledWith({ fileId: "f1", authorId: "u1", body: "hello" });
    vi.mocked(notifyFileComment).mockClear();
    db.docComment.findUnique.mockResolvedValue({ targetType: "file", targetId: "f1", parentId: null });
    db.projectFile.findUnique.mockResolvedValue({ archivedAt: null, currentVersionId: "v1", title: "Spec" });
    await createDocComment({ ...doc, targetType: "file", targetId: "f1", parentId: "c1" });
    expect(notifyFileComment).not.toHaveBeenCalled();
  });

  it("notifies prior thread participants of a reply, excluding the author", async () => {
    db.docComment.findUnique.mockResolvedValue({ targetType: "doc", targetId: "page1", parentId: null });
    db.docComment.findMany.mockResolvedValue([{ authorId: "u2" }, { authorId: "u1" }, { authorId: "u2" }]);
    await createDocComment({ ...doc, parentId: "c1" });
    await settle();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(vi.mocked(notify).mock.calls[0]![0]).toMatchObject({
      eventType: "collab.comment_reply",
      recipients: [{ userId: "u2" }],
    });
  });

  it("does not notify when the author is the only thread participant", async () => {
    db.docComment.findUnique.mockResolvedValue({ targetType: "doc", targetId: "page1", parentId: null });
    db.docComment.findMany.mockResolvedValue([{ authorId: "u1" }]);
    await createDocComment({ ...doc, parentId: "c1" });
    await settle();
    expect(notify).not.toHaveBeenCalled();
  });

  it("resolves @handles in the plain body", async () => {
    vi.mocked(extractHandlesFromText).mockReturnValue(["ada"]);
    vi.mocked(resolveHandles).mockResolvedValue(["u2"]);
    await createDocComment({ ...doc, body: "hi @ada" });
    await settle();
    expect(notifyMentions).toHaveBeenCalledWith(
      expect.objectContaining({ recipientUserIds: ["u2"], actorId: "u1", preview: "hi @ada" }),
    );
  });

  it("uses bodyJson mentions on doc targets without resolving handles", async () => {
    await createDocComment({
      ...doc,
      body: "hi @Ada",
      bodyJson: [{ type: "mention", userId: "u3", label: "Ada" }],
    });
    await settle();
    expect(resolveHandles).not.toHaveBeenCalled();
    expect(vi.mocked(notifyMentions).mock.calls[0]![0].recipientUserIds).toEqual(["u3"]);
  });

  it("dedupes a user named in both bodyJson and a handle on a file target", async () => {
    vi.mocked(resolveHandles).mockResolvedValue(["u3"]);
    await createDocComment({
      ...doc,
      targetType: "file",
      targetId: "f1",
      bodyJson: [{ type: "mention", userId: "u3", label: "Ada" }],
    });
    await settle();
    expect(vi.mocked(notifyMentions).mock.calls[0]![0].recipientUserIds).toEqual(["u3"]);
  });
});

describe("comment events", () => {
  const request = new Request("http://localhost/");
  const ref = { id: "c1", authorId: "u2", targetType: "doc" as const, targetId: "page1" };

  it("emits comment.created for the author with the target and parent", async () => {
    db.docComment.findUnique.mockResolvedValue({ targetType: "doc", targetId: "page1", parentId: null });
    await createDocComment({ ...doc, parentId: "root", request });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "comment.created",
      entityId: "c9",
      actor: { kind: "member", userId: "u1" },
      data: { targetType: "doc", targetId: "page1", parentId: "root" },
      request,
    });
  });

  it("emits nothing and notifies no one when the create throws", async () => {
    db.docComment.create.mockRejectedValue(new Error("boom"));
    await expect(createDocComment(doc)).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
    expect(publishCommentChange).not.toHaveBeenCalled();
    expect(notifyFileComment).not.toHaveBeenCalled();
  });

  it("emits comment.updated and publishes the change after the update", async () => {
    await updateDocCommentBody({ comment: ref, body: "new", bodyJson: [{ type: "text", text: "new" }], actorId: "u2", request });
    expect(db.docComment.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { body: "new", bodyJson: [{ type: "text", text: "new" }] },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "comment.updated",
      entityId: "c1",
      actor: { kind: "member", userId: "u2" },
      data: { targetType: "doc", targetId: "page1" },
      request,
    });
    expect(publishCommentChange).toHaveBeenCalledWith("page1");
  });

  it("leaves bodyJson alone when none is given", async () => {
    await updateDocCommentBody({ comment: { ...ref, targetType: "file", targetId: "f1" }, body: "new", actorId: "u2" });
    expect(db.docComment.update).toHaveBeenCalledWith({ where: { id: "c1" }, data: { body: "new" } });
    expect(publishCommentChange).not.toHaveBeenCalled();
  });

  it("emits comment.deleted with the old audit details, and nothing when the delete throws", async () => {
    await deleteDocComment({ comment: ref, actorId: "core1", request });
    expect(db.docComment.delete).toHaveBeenCalledWith({ where: { id: "c1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "comment.deleted",
      entityId: "c1",
      actor: { kind: "member", userId: "core1" },
      data: { targetType: "doc", targetId: "page1" },
      auditMetadata: { authorId: "u2", parentTargetId: "page1" },
      request,
    });
    expect(publishCommentChange).toHaveBeenCalledWith("page1");

    vi.mocked(emit).mockClear();
    vi.mocked(publishCommentChange).mockClear();
    db.docComment.delete.mockRejectedValue(new Error("boom"));
    await expect(deleteDocComment({ comment: ref, actorId: "core1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
    expect(publishCommentChange).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { docComment: { delete: vi.fn() } };
    await deleteDocComment({ comment: ref, actorId: "core1" }, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "comment.deleted" }));
  });
});

describe("canReadCommentTarget", () => {
  it("lets any lab member read a page-doc thread", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await canReadCommentTarget("u1", "pagedoc", "d1")).toBe(true);
  });

  it("follows page comment access for a doc", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ canComment: true } as never);
    expect(await canReadCommentTarget("u1", "doc", "page1")).toBe(true);
    vi.mocked(getPageAccess).mockResolvedValue({ canComment: false } as never);
    expect(await canReadCommentTarget("u1", "doc", "page1")).toBe(false);
  });

  it("lets Core or a member of the file's project read a file thread, and no one else", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canReadCommentTarget("u1", "file", "f1")).toBe(true);
    vi.mocked(isCore).mockResolvedValue(false);
    db.projectFile.findUnique.mockResolvedValue({ projectId: "p1" });
    vi.mocked(isProjectMember).mockResolvedValue(true);
    expect(await canReadCommentTarget("u1", "file", "f1")).toBe(true);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    expect(await canReadCommentTarget("u1", "file", "f1")).toBe(false);
    db.projectFile.findUnique.mockResolvedValue({ projectId: null });
    expect(await canReadCommentTarget("u1", "file", "f1")).toBe(false);
  });
});
