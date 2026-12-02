/**
 * Groups hashtag-captioned gallery photos into albums. Idempotent; dry run unless --commit.
 * Clearing hashtag-only captions can't be undone, so the dry run lists every one.
 * Usage: npx tsx --env-file .env scripts/backfill-gallery-albums.ts [--prod] [--commit]
 */
import { PrismaClient } from "../app/generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { applyBackfillPlan, planFromDb } from "../app/community/lib/gallery-backfill.server";

const COMMIT = process.argv.includes("--commit");
const USE_PROD = process.argv.includes("--prod");
const connectionString = USE_PROD ? process.env.PROD_DATABASE_URL : process.env.DATABASE_URL;
if (!connectionString) {
  console.error(USE_PROD ? "PROD_DATABASE_URL is not set." : "DATABASE_URL is not set.");
  process.exit(1);
}
console.log(`Target: ${USE_PROD ? "PROD_DATABASE_URL" : "DATABASE_URL"} (${new URL(connectionString).hostname})\n`);

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

async function main() {
  console.log(COMMIT ? "COMMIT mode: albums WILL be written and captions cleared.\n" : "DRY RUN: pass --commit to write.\n");
  const plan = await planFromDb(prisma);

  for (const album of plan.albums) {
    console.log(`Album "${album.title}" (${album.source}): ${album.postIds.length} photos, creator ${album.creatorId}`);
    for (const c of album.clearCaptions) console.log(`  clears caption of ${c.id}: ${c.caption}`);
  }
  for (const s of plan.skippedArchive) console.log(`Skipped archive group "${s.title}": ${s.count} photos (6 or fewer)`);
  for (const r of plan.untaggedRuns) {
    console.log(`Untagged run, not grouped: ${r.postIds.length} photos by ${r.authorId} on ${r.day}`);
  }
  console.log(`\n${plan.albums.length} album(s) planned.`);
  if (!COMMIT) return;

  await applyBackfillPlan(prisma, plan, (title) => console.log(`Wrote "${title}"`));
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
