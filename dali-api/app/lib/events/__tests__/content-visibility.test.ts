import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  canSeeForm: vi.fn(),
  canBuildForm: vi.fn(),
  loadHubAccess: vi.fn(),
  storiesAccess: vi.fn(),
  authorizeCollabDoc: vi.fn(),
  canReadCommentTarget: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    blogPost: { findUnique: vi.fn() },
    collabDocumentVersion: { findUnique: vi.fn() },
    docComment: { findUnique: vi.fn() },
  },
}));
vi.mock("~/forms/lib/form-access.server", () => ({ canSeeForm: h.canSeeForm, canBuildForm: h.canBuildForm }));
vi.mock("~/resources/lib/resources.server", () => ({ loadHubAccess: h.loadHubAccess }));
vi.mock("~/lib/stories.server", () => ({ storiesAccess: h.storiesAccess }));
vi.mock("~/lib/collabAuth.server", () => ({ authorizeCollabDoc: h.authorizeCollabDoc }));
vi.mock("~/lib/doc-comments.server", () => ({ canReadCommentTarget: h.canReadCommentTarget }));

import { prisma } from "~/lib/db.server";
import { VISIBILITY } from "../visibility.server";
import type { EventRow } from "../types";

const db = prisma as unknown as {
  blogPost: { findUnique: ReturnType<typeof vi.fn> };
  collabDocumentVersion: { findUnique: ReturnType<typeof vi.fn> };
  docComment: { findUnique: ReturnType<typeof vi.fn> };
};
const row = (entityId: string): EventRow => ({
  id: "e1", type: "x", entityType: "X", entityId, actorId: "a1", actorKind: "member",
  data: {}, occurredAt: new Date(0), position: 1n,
});
const request = new Request("http://x");
const viewer = { userId: "u2" };

beforeEach(() => vi.clearAllMocks());

describe("forms", () => {
  it("lets whoever can see the form see its events", async () => {
    h.canSeeForm.mockResolvedValue(true);
    expect(await VISIBILITY["forms-view"]!(row("f1"), viewer, request)).toBe(true);
    expect(h.canSeeForm).toHaveBeenCalledWith("u2", "f1", request);
    h.canSeeForm.mockResolvedValue(false);
    expect(await VISIBILITY["forms-view"]!(row("f1"), viewer, request)).toBe(false);
  });

  it("limits response and settings events to form builders", async () => {
    h.canBuildForm.mockResolvedValue(false);
    expect(await VISIBILITY["forms-builder"]!(row("f1"), viewer, request)).toBe(false);
    h.canBuildForm.mockResolvedValue(true);
    expect(await VISIBILITY["forms-builder"]!(row("f1"), viewer, request)).toBe(true);
    expect(h.canBuildForm).toHaveBeenCalledWith("u2", "f1", request);
  });
});

describe("resources", () => {
  it("shows hub events to whoever can open the hub, and edit events to editors only", async () => {
    h.loadHubAccess.mockResolvedValue({ canEdit: false });
    expect(await VISIBILITY["resources-view"]!(row("h1"), viewer, request)).toBe(true);
    expect(await VISIBILITY["resources-edit"]!(row("h1"), viewer, request)).toBe(false);
    h.loadHubAccess.mockResolvedValue({ canEdit: true });
    expect(await VISIBILITY["resources-edit"]!(row("h1"), viewer, request)).toBe(true);
    expect(h.loadHubAccess).toHaveBeenCalledWith("u2", { hubId: "h1" }, request);
    h.loadHubAccess.mockResolvedValue(null);
    expect(await VISIBILITY["resources-view"]!(row("h1"), viewer, request)).toBe(false);
  });
});

describe("blog", () => {
  const post = (over: Record<string, unknown> = {}) => ({ authorId: "author", publishedAt: null, ...over });

  it("shows a published story to anyone with Stories access", async () => {
    h.storiesAccess.mockResolvedValue({ core: false });
    db.blogPost.findUnique.mockResolvedValue(post({ publishedAt: new Date() }));
    expect(await VISIBILITY["blog-post-view"]!(row("p1"), viewer, request)).toBe(true);
  });

  it("keeps a draft to its author and Core", async () => {
    db.blogPost.findUnique.mockResolvedValue(post());
    h.storiesAccess.mockResolvedValue({ core: false });
    expect(await VISIBILITY["blog-post-view"]!(row("p1"), viewer, request)).toBe(false);
    expect(await VISIBILITY["blog-post-view"]!(row("p1"), { userId: "author" }, request)).toBe(true);
    h.storiesAccess.mockResolvedValue({ core: true });
    expect(await VISIBILITY["blog-post-view"]!(row("p1"), viewer, request)).toBe(true);
  });

  it("shows nothing to someone without Stories access or for a missing post", async () => {
    db.blogPost.findUnique.mockResolvedValue(post({ publishedAt: new Date() }));
    h.storiesAccess.mockResolvedValue(null);
    expect(await VISIBILITY["blog-post-view"]!(row("p1"), viewer, request)).toBe(false);
    h.storiesAccess.mockResolvedValue({ core: true });
    db.blogPost.findUnique.mockResolvedValue(null);
    expect(await VISIBILITY["blog-post-view"]!(row("p1"), viewer, request)).toBe(false);
  });

  it("limits staff events to the author and Core even once published", async () => {
    db.blogPost.findUnique.mockResolvedValue(post({ publishedAt: new Date() }));
    h.storiesAccess.mockResolvedValue({ core: false });
    expect(await VISIBILITY["blog-post-staff"]!(row("p1"), viewer, request)).toBe(false);
    expect(await VISIBILITY["blog-post-staff"]!(row("p1"), { userId: "author" }, request)).toBe(true);
    h.storiesAccess.mockResolvedValue({ core: true });
    expect(await VISIBILITY["blog-post-staff"]!(row("p1"), viewer, request)).toBe(true);
  });
});

describe("collab", () => {
  it("follows document access for the version's document", async () => {
    db.collabDocumentVersion.findUnique.mockResolvedValue({ name: "doc:p1:body" });
    h.authorizeCollabDoc.mockResolvedValue({ allowed: true, readOnly: true });
    expect(await VISIBILITY["collab-version-view"]!(row("v1"), viewer, request)).toBe(true);
    expect(h.authorizeCollabDoc).toHaveBeenCalledWith("u2", "doc:p1:body");
    h.authorizeCollabDoc.mockResolvedValue({ allowed: false, readOnly: false });
    expect(await VISIBILITY["collab-version-view"]!(row("v1"), viewer, request)).toBe(false);
  });

  it("denies when the version is gone", async () => {
    db.collabDocumentVersion.findUnique.mockResolvedValue(null);
    expect(await VISIBILITY["collab-version-view"]!(row("v1"), viewer, request)).toBe(false);
  });
});

describe("comments", () => {
  it("follows read access to the comment's target", async () => {
    db.docComment.findUnique.mockResolvedValue({ targetType: "doc", targetId: "page1" });
    h.canReadCommentTarget.mockResolvedValue(true);
    expect(await VISIBILITY["comment-target"]!(row("c1"), viewer, request)).toBe(true);
    expect(h.canReadCommentTarget).toHaveBeenCalledWith("u2", "doc", "page1", request);
    h.canReadCommentTarget.mockResolvedValue(false);
    expect(await VISIBILITY["comment-target"]!(row("c1"), viewer, request)).toBe(false);
  });

  it("denies when the comment is gone", async () => {
    db.docComment.findUnique.mockResolvedValue(null);
    expect(await VISIBILITY["comment-target"]!(row("c1"), viewer, request)).toBe(false);
  });
});
