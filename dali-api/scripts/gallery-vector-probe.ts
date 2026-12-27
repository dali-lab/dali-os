/**
 * Read-only: for a list of queries, prints the top 10 gallery photos by cosine
 * similarity to the query's embedding, with captions, plus p50/p90/max, so
 * GALLERY_VECTOR_MIN_SIM can be set from real numbers.
 *
 * Needs GALLERY_EMBED_TEXT_URL and GALLERY_EMBED_SECRET. Uses DATABASE_URL, or
 * PROD_DATABASE_URL with --prod. Queries come from the arguments, or a default list.
 *
 * Usage:
 *   npx tsx --env-file .env scripts/gallery-vector-probe.ts --prod
 *   npx tsx --env-file .env scripts/gallery-vector-probe.ts --prod "group photo" "pizza"
 */
import { PrismaClient } from "../app/generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { currentEmbedModel, embedText, galleryVectorMinSim, vectorLiteral } from "../app/lib/gallery-embed.server";

const USE_PROD = process.argv.includes("--prod");
const queries = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const QUERIES = queries.length ? queries : ["group photo", "whiteboard", "pizza", "giraffe", "poster", "night"];

const connectionString = USE_PROD ? process.env.PROD_DATABASE_URL : process.env.DATABASE_URL;
if (!connectionString) {
  console.error(USE_PROD ? "PROD_DATABASE_URL is not set." : "DATABASE_URL is not set.");
  process.exit(1);
}
console.log(`Target: ${USE_PROD ? "PROD_DATABASE_URL" : "DATABASE_URL"} (${new URL(connectionString).hostname})`);
console.log(`Model: ${currentEmbedModel()}, current cutoff: ${galleryVectorMinSim()}\n`);

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

const percentile = (sorted: number[], p: number) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : NaN;

async function main() {
  const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT count(*) AS n FROM "GalleryPost" WHERE "embedding" IS NOT NULL AND "embeddingModel" = ${currentEmbedModel()}`;
  console.log(`${n} posts embedded with this model.\n`);
  for (const q of QUERIES) {
    const embedded = await embedText(q, { timeoutMs: 15_000 });
    if (!embedded) {
      console.log(`"${q}": no vector (service unconfigured, slow or failing)\n`);
      continue;
    }
    const literal = vectorLiteral(embedded.vector);
    const rows = await prisma.$queryRaw<{ id: string; caption: string | null; sim: number }[]>`
      SELECT "id", "caption", 1 - ("embedding" <=> ${literal}::vector) AS sim
      FROM "GalleryPost"
      WHERE "embedding" IS NOT NULL AND "embeddingModel" = ${embedded.model}
      ORDER BY "embedding" <=> ${literal}::vector, "id"
      LIMIT 10`;
    const sims = rows.map((r) => Number(r.sim)).sort((a, b) => a - b);
    console.log(`"${q}"  p50 ${percentile(sims, 0.5).toFixed(3)}  p90 ${percentile(sims, 0.9).toFixed(3)}  max ${sims.at(-1)?.toFixed(3)}`);
    for (const r of rows) console.log(`  ${Number(r.sim).toFixed(3)}  ${r.id}  ${(r.caption ?? "(no caption)").slice(0, 70)}`);
    console.log();
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
