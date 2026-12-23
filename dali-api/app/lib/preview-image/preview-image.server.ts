import { renderHtmlToPng } from "~/lib/pdf/render.server";
import { previewImageKey, type PreviewKind } from "~/lib/preview-image/preview-key";
import { getObjectWithMetadata, isS3Configured, putObject } from "~/lib/s3.server";

const CACHE_LIMIT = 200;
const cache = new Map<string, Promise<Buffer | null>>();

export type PreviewImage = {
  kind: PreviewKind;
  id: string;
  /** Changes whenever the picture would. */
  version: string;
  size: { w: number; h: number };
  markup: () => string | Promise<string>;
};

async function readStored(key: string, version: string): Promise<Buffer | null> {
  const stored = await getObjectWithMetadata(key);
  return stored?.metadata.v === version ? stored.body : null;
}

const logStorageError = (step: string) => (err: unknown) => {
  console.error(`preview image: ${step} failed`, err instanceof Error ? err.name : "unknown error");
  return null;
};

async function load(image: PreviewImage): Promise<Buffer | null> {
  const key = previewImageKey(image.kind, image.id);
  const stored = isS3Configured() ? await readStored(key, image.version).catch(logStorageError("read")) : null;
  if (stored) return stored;
  const dataUrl = await renderHtmlToPng(await image.markup(), image.size, { waitUntil: "load" });
  if (!dataUrl) return null;
  const png = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
  if (isS3Configured()) await putObject(key, png, "image/png", { v: image.version }).catch(logStorageError("write"));
  return png;
}

/** The picture for a shared link: from memory, then storage, then a fresh render. Null when it can't be drawn. */
export async function getPreviewImage(image: PreviewImage): Promise<Buffer | null> {
  const key = `${previewImageKey(image.kind, image.id)}@${image.version}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const work = load(image).catch(() => null);
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, work);
  const png = await work;
  if (!png) cache.delete(key);
  return png;
}

/** A picture that was already drawn, without drawing a new one. */
export async function readPreviewImage(kind: PreviewKind, id: string, version: string): Promise<Buffer | null> {
  const key = previewImageKey(kind, id);
  const cached = await cache.get(`${key}@${version}`);
  if (cached) return cached;
  return isS3Configured() ? readStored(key, version).catch(logStorageError("read")) : null;
}

export function previewImageResponse(png: Buffer | null, maxAgeSeconds: number): Response {
  if (!png) return new Response("Image unavailable", { status: 503 });
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png", "Cache-Control": `public, max-age=${maxAgeSeconds}` },
  });
}
