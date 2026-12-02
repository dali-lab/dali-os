import { Readable } from "node:stream";
import JSZip from "jszip";
import { attachmentDisposition, getObjectStream, headObject } from "~/lib/s3.server";
import { albumZipName, chooseZipSource, dedupeNames, galleryDownloadName } from "~/community/lib/gallery";
import { albumZipPosts } from "./gallery-albums.server";
import type { GalleryViewer } from "./gallery-base.server";

const HEAD_BATCH = 10;

// The S3 request goes out on the first read, not when the entry is added:
// JSZip adds every entry up front and only resumes one at a time.
export function lazyObject(key: string): Readable {
  return Readable.from(
    (async function* () {
      const body = await getObjectStream(key);
      if (body) yield* body;
    })(),
    { objectMode: false },
  );
}

async function totalOriginalBytes(keys: string[]) {
  let total = 0;
  for (let i = 0; i < keys.length; i += HEAD_BATCH) {
    const heads = await Promise.all(keys.slice(i, i + HEAD_BATCH).map((k) => headObject(k)));
    for (const head of heads) total += head?.sizeBytes ?? 0;
  }
  return total;
}

/** A streaming zip of the album's photos the viewer can see, or null when there are none. */
export async function albumZipResponse(viewer: GalleryViewer, albumId: string): Promise<Response | null> {
  const found = await albumZipPosts(viewer, albumId);
  if (!found || found.posts.length === 0) return null;
  const source = chooseZipSource(await totalOriginalBytes(found.posts.map((p) => p.imageKey)));
  const keys = found.posts.map((p) => (source === "originals" ? p.imageKey : (p.displayKey ?? p.imageKey)));
  const names = dedupeNames(found.posts.map((p, i) => galleryDownloadName(p.caption, keys[i])));
  const zip = new JSZip();
  keys.forEach((key, i) => zip.file(names[i], lazyObject(key), { binary: true }));
  const stream = zip.generateNodeStream({ streamFiles: true, compression: "STORE" });
  return new Response(Readable.toWeb(stream as unknown as Readable) as ReadableStream<Uint8Array>, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": attachmentDisposition(albumZipName(found.album.title, source)),
      "Cache-Control": "private, no-store",
    },
  });
}
