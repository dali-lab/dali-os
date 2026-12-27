import type { Prisma } from "~/generated/prisma/client";
import { getDownloadUrl, isS3Configured } from "~/lib/s3.server";

export type GalleryViewer = { id: string; core: boolean; name: string };

/** Hidden posts stay visible to Core and to the person who posted them. A post you reported is gone for you. */
export function visibleTo(viewer: GalleryViewer): Prisma.GalleryPostWhereInput {
  if (viewer.core) return {};
  return {
    OR: [{ hiddenAt: null }, { authorId: viewer.id }],
    reports: { none: { reporterId: viewer.id } },
  };
}

const IMAGE_URL_WINDOW_S = 3600;

// Gallery images never change once uploaded, so each gets a link that stays
// the same for an hour and that S3 serves with an immutable Cache-Control:
// the browser loads a photo once rather than on every visit. Without S3 (local
// dev) the session-authed redirect route still works.
export async function galleryImageUrl(key: string) {
  if (/^https?:\/\//.test(key)) return key;
  if (!isS3Configured()) return `/api/upload/raw?key=${encodeURIComponent(key)}`;
  return getDownloadUrl(key, { cacheFor: IMAGE_URL_WINDOW_S });
}
