import type { PrismaClient } from "~/generated/prisma/client";
import { planAlbumBackfill, type BackfillPlan } from "./gallery-backfill";

type Db = Pick<PrismaClient, "galleryPost" | "galleryAlbum" | "$transaction">;

export async function planFromDb(db: Pick<PrismaClient, "galleryPost">): Promise<BackfillPlan> {
  const posts = await db.galleryPost.findMany({
    where: { albumId: null },
    select: { id: true, authorId: true, caption: true, feedAt: true, createdAt: true, albumId: true },
    orderBy: [{ feedAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  return planAlbumBackfill(posts);
}

/** Writes each planned album, reusing one with the same title, and clears the hashtag-only captions. */
export async function applyBackfillPlan(db: Db, plan: BackfillPlan, onAlbum?: (title: string) => void) {
  for (const album of plan.albums) {
    await db.$transaction(async (tx) => {
      const existing = await tx.galleryAlbum.findFirst({
        where: { title: { equals: album.title, mode: "insensitive" } },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      const id =
        existing?.id ??
        (
          await tx.galleryAlbum.create({
            data: { title: album.title, createdById: album.creatorId },
            select: { id: true },
          })
        ).id;
      await tx.galleryPost.updateMany({ where: { id: { in: album.postIds }, albumId: null }, data: { albumId: id } });
      if (album.clearCaptions.length) {
        await tx.galleryPost.updateMany({
          where: { id: { in: album.clearCaptions.map((c) => c.id) }, albumId: id },
          data: { caption: null },
        });
      }
    });
    onAlbum?.(album.title);
  }
}
