import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { BLOG_LISTING_ORDER } from "~/blog/lib/blog-post.server";
import { blogListing } from "~/blog/lib/blog-preview";
import { resolveStoryCover } from "~/blog/lib/story-cover.server";
import { resolvePhotoUrl } from "~/lib/photo";
import { resolveProjectCoverThumb } from "~/projects/lib/project-cover.server";
import type { HomeUpdate } from "~/components/home/alumni/home-updates";

export const HOME_UPDATE_LIMIT = 7;
const WINDOW_DAYS = 180;

/**
 * What the lab has published lately, newest first. Everything here is already open to every alum:
 * published stories and published showcases, never meeting notes, tasks or internal project pages.
 */
export async function loadHomeUpdates(now: Date = new Date()): Promise<HomeUpdate[]> {
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const [stories, projects] = await Promise.all([loadStories(since), loadProjects(since)]);
  return [...stories, ...projects].sort((a, b) => b.at.localeCompare(a.at)).slice(0, HOME_UPDATE_LIMIT);
}

async function loadStories(since: Date): Promise<HomeUpdate[]> {
  const rows = await prisma.blogPost.findMany({
    where: { publishedAt: { not: null, gte: since } },
    orderBy: BLOG_LISTING_ORDER,
    take: HOME_UPDATE_LIMIT,
    select: {
      id: true,
      title: true,
      summary: true,
      excerpt: true,
      customCoverUrl: true,
      coverImageUrl: true,
      publishedAt: true,
      author: { select: { firstName: true, lastName: true } },
    },
  });
  return Promise.all(
    rows.map(async (s): Promise<HomeUpdate> => {
      const cover = await resolveStoryCover(blogListing(s).coverImageUrl);
      const author = fullName(s.author);
      return {
        id: `story:${s.id}`,
        kind: "story",
        at: s.publishedAt!.toISOString(),
        title: s.title,
        source: author ? `Story by ${author}` : "Story",
        href: `/stories/${s.id}`,
        imageUrl: cover.coverThumbUrl ?? cover.coverImageUrl,
      };
    }),
  );
}

/* The showcase row keeps no publish date and `updatedAt` moves on every edit, so the date comes from
   the audited status change. Showcases imported already published have none and stay out. */
async function loadProjects(since: Date): Promise<HomeUpdate[]> {
  const publishes = await prisma.auditLog.findMany({
    where: {
      action: "project.showcase-status",
      createdAt: { gte: since },
      targetId: { not: null },
      metadata: { path: ["status"], equals: "Published" },
    },
    orderBy: { createdAt: "desc" },
    distinct: ["targetId"],
    take: HOME_UPDATE_LIMIT * 2,
    select: { targetId: true, createdAt: true },
  });
  if (publishes.length === 0) return [];
  const publishedAt = new Map(publishes.map((p) => [p.targetId!, p.createdAt]));
  const rows = await prisma.projectShowcase.findMany({
    where: { projectId: { in: [...publishedAt.keys()] }, status: "Published" },
    select: {
      projectId: true,
      displayName: true,
      tagline: true,
      heroImageUrl: true,
      project: { select: { name: true, imageUrl: true } },
    },
  });
  return Promise.all(
    rows.map(async (r): Promise<HomeUpdate> => {
      const name = r.displayName || r.project.name;
      const tagline = r.tagline?.trim();
      const cover = r.heroImageUrl ?? r.project.imageUrl;
      return {
        id: `project:${r.projectId}`,
        kind: "project",
        at: publishedAt.get(r.projectId)!.toISOString(),
        title: tagline || name,
        source: tagline ? name : "New in the showcase",
        href: `/projects/${r.projectId}/showcase`,
        imageUrl: (await resolveProjectCoverThumb(cover)) ?? (await resolvePhotoUrl(cover)),
      };
    }),
  );
}
