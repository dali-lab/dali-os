import type { JobContext, JobResult } from "~/jobs/registry";
import { prisma } from "~/lib/db.server";
import { galleryImageUrl } from "~/community/lib/gallery-base.server";
import {
  currentEmbedModel,
  embedImages,
  isEmbedding,
  isImageEmbedConfigured,
  vectorLiteral,
} from "~/lib/gallery-embed.server";

const MAX_BATCH = 100;
const RETRY_AFTER_MS = 60 * 60_000;

// Photos the service couldn't read are set aside for an hour on this machine,
// so a few unreadable ones don't hold up the batch every tick.
const setAside = new Map<string, number>();

export function resetGalleryEmbedFailures() {
  setAside.clear();
}

type Row = { id: string; imageKey: string; displayKey: string | null; thumbKey: string | null };

export async function runGalleryEmbed(ctx: JobContext): Promise<JobResult> {
  if (!isImageEmbedConfigured()) return { items: 0, note: "embedding not configured" };
  const model = currentEmbedModel();
  const batchSize = Math.min(MAX_BATCH, Math.max(1, Math.floor(ctx.settings.batchSize)));
  const now = ctx.now.getTime();
  for (const [id, at] of setAside) if (now - at >= RETRY_AFTER_MS) setAside.delete(id);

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
  if (!result) return { items: 0, note: "embedding service unavailable, will retry" };
  if (result.model !== model) {
    return { items: 0, note: `service model ${result.model} differs from GALLERY_EMBED_MODEL ${model}` };
  }

  let written = 0;
  for (const [i, row] of rows.entries()) {
    const vector = result.vectors[i];
    if (!isEmbedding(vector)) {
      setAside.set(row.id, now);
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
