/**
 * Renders the email footer block clusters to public/email-blocks/<i>.png.
 *
 * Usage (from dali-api/): npx tsx scripts/email-footer-blocks.ts
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

import {
  FOOTER_BLOCK_SIZE,
  FOOTER_BLOCK_VARIANTS,
  footerBlockPattern,
  footerBlockSvg,
} from "../app/email/lib/footer-blocks";

const OUT_DIR = join(process.cwd(), "public", "email-blocks");

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({
    viewport: { width: FOOTER_BLOCK_SIZE, height: FOOTER_BLOCK_SIZE },
    deviceScaleFactor: 2,
  });
  for (let i = 0; i < FOOTER_BLOCK_VARIANTS; i++) {
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${footerBlockSvg(footerBlockPattern(i))}</body></html>`,
    );
    const png = await page.screenshot({ omitBackground: true, type: "png" });
    writeFileSync(join(OUT_DIR, `${i}.png`), png);
  }
  await browser.close();
  console.log(`Wrote ${FOOTER_BLOCK_VARIANTS} images to ${OUT_DIR}`);
}

main();
