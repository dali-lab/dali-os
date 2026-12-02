import type { JobContext, JobResult } from "~/jobs/registry";
import { prisma } from "~/lib/db.server";
import { isS3Configured } from "~/lib/s3.server";
import { galleryImageUrl } from "~/community/lib/gallery-base.server";
import {
  currentEmbedModel,
  embedImages,
  isEmbedding,
  isImageEmbedConfigured,
  vectorLiteral,
} from "~/lib/gallery-embed.server";

const MAX_BATCH = 100;
export const UNREADABLE_RETRY_MS = 60 * 60_000;
export const BATCH_FAILURE_RETRY_MS = 10 * 60_000;

// Photos the service couldn't read, or a whole batch it failed on, are set
// aside on this machine so they don't hold up the next batch; a failed batch
// also halves the next one, and any success restores the full size.
const setAside = new Map<string, number>();
let batchCap = MAX_BATCH;

export function resetGalleryEmbedFailures() {
  setAside.clear();
  batchCap = MAX_BATCH;
}

type Row = { id: string; imageKey: string; displayKey: string | null; thumbKey: string | null };

export async function runGalleryEmbed(ctx: JobContext): Promise<JobResult> {
  if (!isImageEmbedConfigured()) return { items: 0, note: "embedding not configured" };
  if (!isS3Configured()) return { items: 0, note: "storage not configured" };
  const model = currentEmbedModel();
  const batchSize = Math.min(batchCap, MAX_BATCH, Math.max(1, Math.floor(ctx.settings.batchSize)));
  const now = ctx.now.getTime();
  for (const [id, until] of setAside) if (now >= until) setAside.delete(id);

  const rows = await prisma.$queryRaw<Row[]>`
    SELECT "id", "imageKey", "displayKey", "thumbKey"
    FROM "GalleryPost"
    WHERE ("embedding" IS NULL OR "embeddingModel" IS DISTINCT FROM ${model})
      AND NOT ("id" = ANY(${[...setAside.keys()]}::text[]))
    ORDER BY "createdAt" ASC, "id" ASC
    LIMIT ${batchSize}`;
  if (rows.length === 0) return { items: 0, note: "all photos embedded" };

  const urls = await Promise.all(rows.map((r) => galleryImageUrl(r.thumbKey ?? r.displayKey ?? r.imageKey)));
  const result = await embedImages(urls);
  if (!result) {
    for (const row of rows) setAside.set(row.id, now + BATCH_FAILURE_RETRY_MS);
    batchCap = Math.max(1, Math.floor(rows.length / 2));
    return { items: 0, note: `embedding service unavailable, ${rows.length} photos set aside, next batch ${batchCap}` };
  }
  batchCap = MAX_BATCH;
  if (result.model !== model) {
    return { items: 0, note: `service model ${result.model} differs from GALLERY_EMBED_MODEL ${model}` };
  }

  let written = 0;
  for (const [i, row] of rows.entries()) {
    const vector = result.vectors[i];
    if (!isEmbedding(vector)) {
      setAside.set(row.id, now + UNREADABLE_RETRY_MS);
      continue;
    }
    await prisma.$executeRaw`
      UPDATE "GalleryPost"
      SET "embedding" = ${vectorLiteral(vector)}::vector, "embeddingModel" = ${model}
      WHERE "id" = ${row.id}`;
    written += 1;
  }
  const skipped = rows.length - written;
  return { items: written, ...(skipped ? { note: `${skipped} unreadable, set aside` } : {}) };
}
