import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  blogPost: { findMany: vi.fn() },
  auditLog: { findMany: vi.fn() },
  projectShowcase: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/blog/lib/blog-post.server", () => ({ BLOG_LISTING_ORDER: [{ publishedAt: "desc" }] }));
vi.mock("~/blog/lib/story-cover.server", () => ({
  resolveStoryCover: vi.fn(async (src: string | null) => ({ coverImageUrl: src, coverThumbUrl: src ? `thumb:${src}` : null })),
}));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (k: string | null) => k) }));
vi.mock("~/projects/lib/project-cover.server", () => ({
  resolveProjectCoverThumb: vi.fn(async (k: string | null) => (k ? `thumb:${k}` : null)),
}));

import { HOME_UPDATE_LIMIT, loadHomeUpdates } from "../home-updates.server";

const now = new Date("2026-12-29T12:00:00Z");
const story = (id: string, publishedAt: string) => ({
  id,
  title: `Story ${id}`,
  summary: null,
  excerpt: "",
  customCoverUrl: "cover.jpg",
  coverImageUrl: null,
  publishedAt: new Date(publishedAt),
  author: { firstName: "Ada", lastName: "Lovelace" },
});
const showcase = (projectId: string, tagline: string | null) => ({
  projectId,
  displayName: null,
  tagline,
  heroImageUrl: null,
  project: { name: "Dining Line Map", imageUrl: null },
});

beforeEach(() => {
  vi.clearAllMocks();
  db.blogPost.findMany.mockResolvedValue([]);
  db.auditLog.findMany.mockResolvedValue([]);
  db.projectShowcase.findMany.mockResolvedValue([]);
});

describe("loadHomeUpdates", () => {
  it("mixes stories and newly published projects, newest first", async () => {
    db.blogPost.findMany.mockResolvedValue([story("s1", "2026-12-20T00:00:00Z"), story("s2", "2026-12-10T00:00:00Z")]);
    db.auditLog.findMany.mockResolvedValue([{ targetId: "p1", createdAt: new Date("2026-12-15T00:00:00Z") }]);
    db.projectShowcase.findMany.mockResolvedValue([showcase("p1", "Finds a table before you stand in line")]);
    const updates = await loadHomeUpdates(now);
    expect(updates.map((u) => u.id)).toEqual(["story:s1", "project:p1", "story:s2"]);
    expect(updates[0]).toMatchObject({ source: "Story by Ada Lovelace", href: "/stories/s1", imageUrl: "thumb:cover.jpg" });
    expect(updates[1]).toMatchObject({
      at: "2026-12-15T00:00:00.000Z",
      title: "Finds a table before you stand in line",
      source: "Dining Line Map",
      href: "/projects/p1/showcase",
      imageUrl: null,
    });
  });

  it("asks only for published stories and showcases", async () => {
    db.auditLog.findMany.mockResolvedValue([{ targetId: "p1", createdAt: now }]);
    await loadHomeUpdates(now);
    expect(db.blogPost.findMany.mock.calls[0][0].where.publishedAt).toMatchObject({ not: null });
    expect(db.auditLog.findMany.mock.calls[0][0].where).toMatchObject({
      action: "project.showcase-status",
      metadata: { path: ["status"], equals: "Published" },
    });
    expect(db.projectShowcase.findMany.mock.calls[0][0].where).toEqual({
      projectId: { in: ["p1"] },
      status: "Published",
    });
  });

  it("drops a project that has been taken down since", async () => {
    db.auditLog.findMany.mockResolvedValue([{ targetId: "p1", createdAt: now }]);
    expect(await loadHomeUpdates(now)).toEqual([]);
  });

  it("names a project with no tagline", async () => {
    db.auditLog.findMany.mockResolvedValue([{ targetId: "p1", createdAt: now }]);
    db.projectShowcase.findMany.mockResolvedValue([showcase("p1", " ")]);
    expect(await loadHomeUpdates(now)).toMatchObject([{ title: "Dining Line Map", source: "New in the showcase" }]);
  });

  it("stops at the limit", async () => {
    db.blogPost.findMany.mockResolvedValue(
      Array.from({ length: HOME_UPDATE_LIMIT + 2 }, (_, i) => story(`s${i}`, `2026-12-${10 + i}T00:00:00Z`)),
    );
    expect(await loadHomeUpdates(now)).toHaveLength(HOME_UPDATE_LIMIT);
  });
});
