import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/mcp/registry", () => ({
  requireForAction: () => {},
  REGISTRY_TOOLS: [],
  findRegistryTool: () => undefined,
  registryToolDefs: () => [],
}));
const h = vi.hoisted(() => ({
  db: {
    page: { findUnique: vi.fn() },
    projectFile: { findUnique: vi.fn() },
    docComment: { findUnique: vi.fn() },
    docCommentReaction: { upsert: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
  },
  getServicePolicy: vi.fn(),
  getPageAccess: vi.fn(),
  createDocComment: vi.fn(),
  isCore: vi.fn(),
  isLabMemberOrAlum: vi.fn(),
  isProjectMember: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: h.db }));
vi.mock("~/lib/roles", () => ({
  getServicePolicy: h.getServicePolicy,
  isCore: h.isCore,
  isLabMemberOrAlum: h.isLabMemberOrAlum,
  isProjectMember: h.isProjectMember,
}));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: h.getPageAccess }));
vi.mock("~/lib/doc-comments.server", () => ({ createDocComment: h.createDocComment, CommentCreateError: class extends Error {} }));
vi.mock("~/lib/comment-events.server", () => ({ publishCommentChange: vi.fn() }));
vi.mock("~/lib/reactions.server", () => ({ addReaction: vi.fn().mockResolvedValue(null), commentReactionStore: vi.fn() }));

import { runManageComment } from "../manage-comment";

const create = (targetType: "doc" | "file" | "pagedoc", targetId: string) =>
  runManageComment("svc1", { action: "create", targetType, targetId, body: "hi" });

beforeEach(() => {
  vi.resetAllMocks();
  h.isCore.mockResolvedValue(false);
  h.isLabMemberOrAlum.mockResolvedValue(true);
  h.isProjectMember.mockResolvedValue(true);
  h.getPageAccess.mockResolvedValue({ canComment: true });
  h.createDocComment.mockResolvedValue({ id: "c1" });
});

describe("manage_comment as a project service account", () => {
  beforeEach(() => h.getServicePolicy.mockResolvedValue({ policy: "project", projectId: "p1" }));

  it("comments on a doc and a file inside its project", async () => {
    h.db.page.findUnique.mockResolvedValue({ workspaceType: "Project", workspaceId: "p1" });
    h.db.projectFile.findUnique.mockResolvedValue({ projectId: "p1" });
    await create("doc", "page1");
    await create("file", "f1");
    expect(h.createDocComment).toHaveBeenCalledTimes(2);
  });

  it("refuses a lab doc, another project's doc or file, and a page-doc", async () => {
    h.db.page.findUnique.mockResolvedValue({ workspaceType: "Lab", workspaceId: null });
    await expect(create("doc", "lab")).rejects.toMatchObject({ status: 403 });
    h.db.page.findUnique.mockResolvedValue({ workspaceType: "Project", workspaceId: "p2" });
    await expect(create("doc", "other")).rejects.toMatchObject({ status: 403 });
    h.db.projectFile.findUnique.mockResolvedValue({ projectId: "p2" });
    await expect(create("file", "f2")).rejects.toMatchObject({ status: 403 });
    await expect(create("pagedoc", "faq")).rejects.toMatchObject({ status: 403 });
    expect(h.createDocComment).not.toHaveBeenCalled();
  });

  it("refuses to react to a comment outside its project", async () => {
    h.db.docComment.findUnique.mockResolvedValue({ id: "c9", authorId: "u2", targetType: "doc", targetId: "lab", parentId: null });
    h.db.page.findUnique.mockResolvedValue({ workspaceType: "Lab", workspaceId: null });
    await expect(runManageComment("svc1", { action: "react", commentId: "c9", emoji: "👍" })).rejects.toMatchObject({ status: 403 });
  });
});

describe("manage_comment for everyone else", () => {
  it("leaves a human member unaffected by the project check", async () => {
    h.getServicePolicy.mockResolvedValue(null);
    await create("pagedoc", "faq");
    expect(h.createDocComment).toHaveBeenCalled();
    expect(h.db.page.findUnique).not.toHaveBeenCalled();
  });
});
