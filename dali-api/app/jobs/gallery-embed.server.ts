import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";
import { getAppEnv } from "~/lib/app-env";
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

const setAside = new Map<string, number>();
let batchCap = MAX_BATCH;

export function resetGalleryEmbedFailures() {
  setAside.clear();
  batchCap = MAX_BATCH;
}

type Row = { id: string; imageKey: string; displayKey: string | null; thumbKey: string | null };

export async function runGalleryEmbed(ctx: JobContext): Promise<JobResult> {
  if (!isImageEmbedConfigured()) return notConfigured("GALLERY_EMBED_IMAGE_URL or GALLERY_EMBED_SECRET is not set", "embedding not configured");
  if (!isS3Configured()) return notConfigured("S3 storage is not configured", "storage not configured");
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
  const failures = jobFailures("gallery-embed");
  let result: Awaited<ReturnType<typeof embedImages>>;
  try {
    result = await embedImages(urls);
  } catch (err) {
    for (const row of rows) setAside.set(row.id, now + BATCH_FAILURE_RETRY_MS);
    batchCap = Math.max(1, Math.floor(rows.length / 2));
    failures.record(`batch of ${rows.length}`, err);
    return { items: 0, ...failures.result(), note: `${rows.length} photos set aside, next batch ${batchCap}` };
  }
  batchCap = MAX_BATCH;
  if (result.model !== model) {
    throw new Error(`service model ${result.model} differs from GALLERY_EMBED_MODEL ${model}`);
  }

  let written = 0;
  let unreadable = 0;
  for (const [i, row] of rows.entries()) {
    const vector = result.vectors[i];
    if (!isEmbedding(vector)) {
      setAside.set(row.id, now + UNREADABLE_RETRY_MS);
      unreadable += 1;
      continue;
    }
    try {
      await prisma.$executeRaw`
        UPDATE "GalleryPost"
        SET "embedding" = ${vectorLiteral(vector)}::vector, "embeddingModel" = ${model}
        WHERE "id" = ${row.id}`;
      written += 1;
    } catch (err) {
      failures.record(`photo ${row.id}`, err);
    }
  }
  return { items: written, ...failures.result(), ...(unreadable ? { note: `${unreadable} unreadable, set aside` } : {}) };
}

function notConfigured(error: string, note: string): JobResult {
  if (getAppEnv() === "prod") throw new Error(error);
  return { items: 0, note };
}
