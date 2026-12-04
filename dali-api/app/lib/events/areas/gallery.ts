import { z } from "zod";
import type { EventDef } from "../types";

const albumId = z.string().nullable();

export const GALLERY_EVENTS = {
  "gallery_post.created": {
    label: "Gallery photo posted",
    area: "gallery",
    entity: "GalleryPost",
    data: z.object({ albumId }),
    visibility: "gallery-post",
    audit: false,
  },
  "gallery_post.deleted": {
    label: "Gallery photo deleted",
    area: "gallery",
    entity: "GalleryPost",
    data: z.object({ albumId }),
    visibility: "gallery-lab",
    audit: false,
  },
  "gallery_post.hidden": {
    label: "Gallery photo hidden",
    area: "gallery",
    entity: "GalleryPost",
    data: z.object({ reason: z.enum(["moderation", "reports"]) }),
    visibility: "gallery-moderation",
    audit: { action: "gallery.post.hide" },
  },
  "gallery_post.restored": {
    label: "Gallery photo restored",
    area: "gallery",
    entity: "GalleryPost",
    data: z.object({}),
    visibility: "gallery-moderation",
    audit: { action: "gallery.post.restore" },
  },
  "gallery_post.album_changed": {
    label: "Gallery photo moved between albums",
    area: "gallery",
    entity: "GalleryPost",
    data: z.object({ fromAlbumId: albumId, toAlbumId: albumId }),
    visibility: "gallery-post",
    audit: false,
  },
  "gallery_album.created": {
    label: "Gallery album created",
    area: "gallery",
    entity: "GalleryAlbum",
    data: z.object({}),
    visibility: "gallery-lab",
    audit: false,
  },
  "gallery_album.updated": {
    label: "Gallery album updated",
    area: "gallery",
    entity: "GalleryAlbum",
    data: z.object({ change: z.enum(["renamed", "cover"]) }),
    visibility: "gallery-lab",
    audit: false,
  },
  "gallery_album.deleted": {
    label: "Gallery album deleted",
    area: "gallery",
    entity: "GalleryAlbum",
    data: z.object({}),
    visibility: "gallery-lab",
    audit: false,
  },
  "gallery_comment.created": {
    label: "Gallery comment added",
    area: "gallery",
    entity: "GalleryComment",
    data: z.object({ postId: z.string() }),
    visibility: "gallery-lab",
    audit: false,
  },
  "gallery_comment.deleted": {
    label: "Gallery comment deleted",
    area: "gallery",
    entity: "GalleryComment",
    data: z.object({ postId: z.string() }),
    visibility: "gallery-lab",
    audit: false,
  },
} as const satisfies Record<string, EventDef>;
