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
vi.mock("~/lib/roles", () => ({
  isCore: vi.fn(),
  isLabMemberOrAlum: vi.fn(),
  isProjectMember: vi.fn(),
}));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));
vi.mock("~/lib/collabAuth.server", () => ({ hydrateAuthors: vi.fn().mockResolvedValue([]) }));
vi.mock("~/lib/reactions.server", () => ({
  withEmojiImages: vi.fn(async (items: { reactions: { emoji: string }[] }[]) =>
    items.map((c) => ({
      ...c,
      reactions: c.reactions.map((r) => (r.emoji === ":party:" ? { ...r, imageUrl: "/party.png" } : r)),
    })),
  ),
}));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/lib/mentions.server", () => ({
  extractHandlesFromText: vi.fn(() => []),
  resolveHandles: vi.fn().mockResolvedValue([]),
  notifyMentions: vi.fn(),
  pageDocLink: vi.fn(() => "/"),
}));
vi.mock("~/partners/lib/partner-access", () => ({
  partnerHasProjectAccess: vi.fn().mockResolvedValue(false),
}));
vi.mock("~/projects/lib/file-notifications.server", () => ({
  notifyFileComment: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/pageAccess.server", () => ({
  getPageAccess: vi.fn(),
}));

import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { isCore, isLabMemberOrAlum, isProjectMember } from "~/lib/roles";
import { notifyFileComment } from "~/projects/lib/file-notifications.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { hydrateAuthors } from "~/lib/collabAuth.server";
import { notify } from "~/lib/notify.server";
import { action, loader } from "~/routes/api.comments";

const FILE_ID = "file-1";
const PAGE_ID = "page-1";
const CALLER = "mentor-1";

const mockPrisma = prisma as unknown as {
  projectFile: { findUnique: ReturnType<typeof vi.fn> };
  projectFileVersion: { findFirst: ReturnType<typeof vi.fn> };
  page: { findUnique: ReturnType<typeof vi.fn> };
  docComment: {
    create: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
  };
};

function post(body: unknown) {
  const request = new Request("http://localhost/api/comments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return action({ request, params: {} } as any);
}

function get(params: Record<string, string>) {
  const url = new URL("http://localhost/api/comments");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return loader({ request: new Request(url), params: {} } as any);
}

function fileComment(overrides: Record<string, unknown> = {}) {
  return {
    targetType: "file",
    targetId: FILE_ID,
    body: "Tighten the easing on the logo reveal",
    ...overrides,
  };
}

function docComment(overrides: Record<string, unknown> = {}) {
  return {
    targetType: "doc",
    targetId: PAGE_ID,
    body: "Great section",
    ...overrides,
  };
}

function memberAuth(sub = CALLER) {
  return { ok: true, user: { sub, type: "member" } };
}

function partnerAuth(sub = "partner-1") {
  return { ok: true, user: { sub, type: "partner" } };
}

beforeEach(() => {
  vi.clearAllMocks();
  (prisma as any).$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  vi.mocked(requireAuth).mockResolvedValue(memberAuth() as any);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(isLabMemberOrAlum).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(false);
  // Serves both targetExists gate (archivedAt) and currentVersionId fallback.
  mockPrisma.projectFile.findUnique.mockResolvedValue({
    archivedAt: null,
    projectId: "proj-1",
    currentVersionId: "v-current",
  });
  mockPrisma.page.findUnique.mockResolvedValue({ archivedAt: null });
  mockPrisma.docComment.create.mockResolvedValue({ id: "c1" });
  mockPrisma.docComment.findMany.mockResolvedValue([]);
  vi.mocked(getPageAccess).mockResolvedValue({
    canView: true,
    canEdit: true,
    canComment: true,
  });
});

// ── File version pinning (existing tests, preserved) ────────────────────────
describe("POST /api/comments (file version pinning)", () => {
  it("stamps the version the commenter was viewing", async () => {
    mockPrisma.projectFileVersion.findFirst.mockResolvedValue({ id: "v-old" });

    const res = (await post(fileComment({ versionId: "v-old" }))) as Response;

    expect(res.status).toBe(201);
    expect(mockPrisma.projectFileVersion.findFirst).toHaveBeenCalledWith({
      where: { id: "v-old", fileId: FILE_ID },
      select: { id: true },
    });
    expect(mockPrisma.docComment.create.mock.calls[0][0].data.versionId).toBe("v-old");
  });

  it("rejects a version that doesn't belong to the file", async () => {
    mockPrisma.projectFileVersion.findFirst.mockResolvedValue(null);

    const res = (await post(fileComment({ versionId: "other-files-version" }))) as Response;

    expect(res.status).toBe(400);
    expect(mockPrisma.docComment.create).not.toHaveBeenCalled();
  });

  it("falls back to the current version when the caller doesn't send one", async () => {
    const res = (await post(fileComment())) as Response;

    expect(res.status).toBe(201);
    expect(mockPrisma.projectFileVersion.findFirst).not.toHaveBeenCalled();
    expect(mockPrisma.docComment.create.mock.calls[0][0].data.versionId).toBe("v-current");
  });

  it("notifies the file audience on root comments but not replies", async () => {
    mockPrisma.projectFileVersion.findFirst.mockResolvedValue({ id: "v-old" });

    await post(fileComment({ versionId: "v-old" }));
    expect(notifyFileComment).toHaveBeenCalledTimes(1);

    vi.mocked(notifyFileComment).mockClear();
    mockPrisma.docComment.findUnique.mockResolvedValue({
      targetType: "file",
      targetId: FILE_ID,
      parentId: null,
    });
    await post(fileComment({ versionId: "v-old", parentId: "root-1" }));
    expect(notifyFileComment).not.toHaveBeenCalled();
  });
});

// ── Doc comments — permission model ─────────────────────────────────────────
describe("doc comments permission model", () => {
  it("allows a member who canView to POST a doc comment", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({
      canView: true,
      canEdit: false,
      canComment: true,
    });
    const res = (await post(docComment())) as Response;
    expect(res.status).toBe(201);
    expect(getPageAccess).toHaveBeenCalledWith(CALLER, PAGE_ID, expect.any(Request));
  });

  it("denies a member who cannot canComment on a doc", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({
      canView: false,
      canEdit: false,
      canComment: false,
    });
    const res = (await post(docComment())) as Response;
    expect(res.status).toBe(403);
    expect(mockPrisma.docComment.create).not.toHaveBeenCalled();
  });

  it("allows a partner who canComment (partner-visible page)", async () => {
    vi.mocked(requireAuth).mockResolvedValue(partnerAuth() as any);
    vi.mocked(getPageAccess).mockResolvedValue({
      canView: true,
      canEdit: false,
      canComment: true,
    });
    const res = (await post(docComment())) as Response;
    expect(res.status).toBe(201);
  });

  it("denies a partner who cannot canComment (non-partner-visible)", async () => {
    vi.mocked(requireAuth).mockResolvedValue(partnerAuth() as any);
    vi.mocked(getPageAccess).mockResolvedValue({
      canView: false,
      canEdit: false,
      canComment: false,
    });
    const res = (await post(docComment())) as Response;
    expect(res.status).toBe(403);
  });
});

// ── targetExists: any workspace type (P0-4 fix) ─────────────────────────────
describe("targetExists accepts all workspace types", () => {
  it("accepts a Lab-workspace page", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({ archivedAt: null });
    const res = (await post(docComment())) as Response;
    // If workspaceType were still checked for "Project", this would 404.
    expect(res.status).toBe(201);
  });

  it("rejects an archived page (still checks archivedAt)", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({ archivedAt: new Date() });
    const res = (await post(docComment())) as Response;
    expect(res.status).toBe(404);
    expect(mockPrisma.docComment.create).not.toHaveBeenCalled();
  });
});

// ── GET loader includes updatedAt ────────────────────────────────────────────
describe("GET /api/comments loader", () => {
  it("returns updatedAt on each comment", async () => {
    const now = new Date();
    mockPrisma.docComment.findMany.mockResolvedValue([
      {
        id: "c1",
        parentId: null,
        authorId: "u1",
        body: "hello",
        anchor: null,
        createdAt: now,
        updatedAt: now,
        versionId: null,
        reactions: [],
      },
    ]);
    const res = (await get({ targetType: "file", targetId: FILE_ID })) as Response;
    const data = await res.json();
    expect(data.comments[0]).toHaveProperty("updatedAt");
  });
});

describe("GET /api/comments reactions", () => {
  it("names each reactor and fills in custom emoji images", async () => {
    mockPrisma.docComment.findMany.mockResolvedValue([
      {
        id: "c1",
        parentId: null,
        authorId: "author-1",
        body: "hi",
        bodyJson: null,
        anchor: null,
        createdAt: new Date("2026-11-01T00:00:00Z"),
        updatedAt: new Date("2026-11-01T00:00:00Z"),
        versionId: null,
        reactions: [
          { userId: "reactor-1", emoji: ":party:", createdAt: new Date("2026-11-01T00:00:00Z") },
          { userId: "reactor-2", emoji: "👍", createdAt: new Date("2026-11-01T00:00:00Z") },
        ],
      },
    ]);
    vi.mocked(hydrateAuthors).mockResolvedValue([
      { id: "author-1", name: "Ada Lovelace", photoUrl: null },
      { id: "reactor-1", name: "Grace Hopper", photoUrl: null },
    ] as never);

    const res = (await get({ targetType: "doc", targetId: PAGE_ID })) as Response;
    const { comments } = await res.json();

    expect(vi.mocked(hydrateAuthors).mock.calls[0][0].sort()).toEqual(["author-1", "reactor-1", "reactor-2"]);
    expect(comments[0].reactions).toEqual([
      expect.objectContaining({ userId: "reactor-1", emoji: ":party:", name: "Grace Hopper", imageUrl: "/party.png" }),
      expect.objectContaining({ userId: "reactor-2", emoji: "👍", name: "Unknown" }),
    ]);
  });
});

describe("reply notifications on partner-visible pages", () => {
  async function replyAndWait() {
    mockPrisma.docComment.findUnique.mockResolvedValue({
      targetType: "doc",
      targetId: PAGE_ID,
      parentId: null,
    });
    mockPrisma.docComment.findMany.mockResolvedValue([
      { authorId: "partner-1" },
      { authorId: "member-2" },
    ]);
    await post(docComment({ parentId: "root-1" }));
    await vi.waitFor(() => expect(notify).toHaveBeenCalled());
    return vi.mocked(notify).mock.calls[0][0];
  }

  beforeEach(() => {
    (prisma as any).partnerContact.findMany.mockResolvedValue([{ userId: "partner-1" }]);
  });

  it("sends the partner to their portal copy of the page and members to /documents", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({
      archivedAt: null,
      title: "Kickoff notes",
      kind: "FreeForm",
      partnerVisible: true,
      workspaceType: "Project",
      workspaceId: "proj-1",
    });
    const call = await replyAndWait();
    expect(call.eventType).toBe("collab.comment_reply");
    expect(call.message.link).toBe(`/documents/${PAGE_ID}`);
    expect(call.recipients).toEqual([
      { userId: "partner-1", link: `/partner/projects/proj-1/pages/${PAGE_ID}` },
      { userId: "member-2" },
    ]);
    expect((prisma as any).partnerContact.findMany.mock.calls[0][0].where).toEqual({
      userId: { in: ["partner-1", "member-2"] },
      user: { daliMember: { is: null } },
    });
  });

  it("skips the partner lookup on a page partners can't see", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({
      archivedAt: null,
      title: "Internal",
      kind: "FreeForm",
      partnerVisible: false,
      workspaceType: "Project",
      workspaceId: "proj-1",
    });
    const call = await replyAndWait();
    expect(call.recipients).toEqual([{ userId: "partner-1" }, { userId: "member-2" }]);
    expect((prisma as any).partnerContact.findMany).not.toHaveBeenCalled();
  });
});
