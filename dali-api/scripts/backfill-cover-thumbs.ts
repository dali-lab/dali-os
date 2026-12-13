/**
 * Make the small copy cards load for project covers, showcase heroes and story
 * covers uploaded before copies were made, so cards stop loading the full
 * original (up to 10 MB). A cover whose copy already exists is skipped, so a
 * rerun picks up only what failed. Resizes in headless Chrome to at most 640px
 * wide WebP, the size the upload path now makes. Needs Chrome installed, or
 * CHROMIUM_EXECUTABLE_PATH.
 *
 * Dry-run by default. Uses DATABASE_URL, or PROD_DATABASE_URL with --prod.
 * S3 comes from AWS_REGION / AWS_S3_BUCKET / AWS_ACCESS_KEY_ID /
 * AWS_SECRET_ACCESS_KEY, so point those at the bucket the database's keys live in.
 *
 * Usage:
 *   npx tsx --env-file .env scripts/backfill-cover-thumbs.ts --prod
 *   npx tsx --env-file .env scripts/backfill-cover-thumbs.ts --prod --commit
 */
import { chromium, type Page } from "playwright-core";
import { PrismaClient } from "../app/generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { getObjectBytes, headObject, isS3Configured, putObject } from "../app/lib/s3.server";
import { GALLERY_THUMB_WIDTH } from "../app/community/lib/gallery";
import { editorImageKey, editorThumbKey } from "../app/components/doc/upload";
import { projectCoverThumbKey } from "../app/projects/lib/project-cover";

const COMMIT = process.argv.includes("--commit");
const USE_PROD = process.argv.includes("--prod");
const connectionString = USE_PROD ? process.env.PROD_DATABASE_URL : process.env.DATABASE_URL;
if (!connectionString) {
  console.error(USE_PROD ? "PROD_DATABASE_URL is not set." : "DATABASE_URL is not set.");
  process.exit(1);
}
if (!isS3Configured()) {
  console.error("AWS S3 is not configured (AWS_REGION, AWS_S3_BUCKET, credentials).");
  process.exit(1);
}
console.log(`Target: ${USE_PROD ? "PROD_DATABASE_URL" : "DATABASE_URL"} (${new URL(connectionString).hostname})`);
console.log(`Bucket: ${process.env.AWS_S3_BUCKET}\n`);

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

const CHROME = process.env.CHROMIUM_EXECUTABLE_PATH?.trim() || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

async function resize(page: Page, original: Buffer): Promise<Buffer> {
  const base64 = await page.evaluate(
    async ({ data, maxWidth }) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes]));
      const canvas = document.createElement("canvas");
      canvas.width = Math.min(bitmap.width, maxWidth);
      canvas.height = Math.max(1, Math.round((bitmap.height * canvas.width) / bitmap.width));
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.82));
      if (blob?.type !== "image/webp") throw new Error("WebP encode failed");
      const out = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < out.length; i += 0x8000) bin += String.fromCharCode(...out.subarray(i, i + 0x8000));
      return btoa(bin);
    },
    { data: original.toString("base64"), maxWidth: GALLERY_THUMB_WIDTH },
  );
  return Buffer.from(base64, "base64");
}

async function coverPairs(): Promise<{ key: string; thumbKey: string }[]> {
  const [projects, showcases, posts] = await Promise.all([
    prisma.project.findMany({ where: { imageUrl: { startsWith: "uploads/project-images/" } }, select: { imageUrl: true } }),
    prisma.projectShowcase.findMany({
      where: { heroImageUrl: { startsWith: "uploads/project-images/" } },
      select: { heroImageUrl: true },
    }),
    prisma.blogPost.findMany({ select: { customCoverUrl: true, coverImageUrl: true } }),
  ]);
  const pairs = new Map<string, string>();
  for (const key of [...projects.map((p) => p.imageUrl), ...showcases.map((s) => s.heroImageUrl)]) {
    const thumbKey = key ? projectCoverThumbKey(key) : null;
    if (key && thumbKey) pairs.set(key, thumbKey);
  }
  for (const post of posts) {
    const src = post.customCoverUrl ?? post.coverImageUrl;
    const key = src ? editorImageKey(src) : null;
    const thumbKey = key ? editorThumbKey(key) : null;
    if (key && thumbKey) pairs.set(key, thumbKey);
  }
  return [...pairs].map(([key, thumbKey]) => ({ key, thumbKey }));
}

async function main() {
  console.log(COMMIT ? "▶ COMMIT mode: copies WILL be uploaded.\n" : "▶ DRY RUN: pass --commit to write.\n");

  const all = await coverPairs();
  const missing: typeof all = [];
  for (const pair of all) {
    if (!(await headObject(pair.thumbKey))) missing.push(pair);
  }
  console.log(`${all.length} cover(s), ${missing.length} without a small copy.\n`);

  const browser = COMMIT && missing.length ? await chromium.launch({ headless: true, executablePath: CHROME }) : null;
  const page = browser ? await browser.newPage() : null;
  let done = 0;
  let failed = 0;
  for (const { key, thumbKey } of missing) {
    if (!COMMIT) {
      console.log(`  would copy ${key}`);
      continue;
    }
    try {
      const { body } = await getObjectBytes(key);
      const thumb = await resize(page!, body);
      await putObject(thumbKey, thumb, "image/webp");
      done++;
      console.log(`  ✓ ${key}: ${(body.length / 1e6).toFixed(1)} MB to ${(thumb.length / 1e3).toFixed(0)} KB`);
    } catch (err) {
      failed++;
      console.error(`  ✗ ${key}: ${err instanceof Error ? err.message : err}`);
    }
  }

  await browser?.close();
  if (COMMIT) console.log(`\nDone: ${done} copied, ${failed} failed.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
